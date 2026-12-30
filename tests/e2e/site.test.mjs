// The whole path: Rust publishes and Astro, already compiled, composes the HTML.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  environment,
  freePort,
  publish,
  root,
  seed,
  startApi,
  startProxy,
  startWeb,
  stop,
  stopAll,
} from "../../scripts/local-site.mjs";

let dir, env, api, proxy, site;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "inkrivet-e2e-"));
  const [port, webPort] = [await freePort(), await freePort()];
  site = `http://localhost:${port}`;
  env = await environment(dir, site);
  await seed(env);
  proxy = await startProxy(port, webPort, env);
  [api] = await Promise.all([startApi(env), startWeb(env, webPort)]);
});

after(async () => {
  proxy?.close();
  await stopAll();
  await rm(dir, { recursive: true, force: true });
});

const visit = async (path) => {
  const reply = await fetch(site + path, { redirect: "manual" });
  return { status: reply.status, headers: reply.headers, html: await reply.text() };
};

/** This tests the public site: the draft is changed without going through the panel. */
function editDraft(change) {
  const db = new DatabaseSync(env.INKRIVET_DB);
  const { draft_json } = db.prepare("SELECT draft_json FROM site_state").get();
  const document = JSON.parse(draft_json);
  change(document);
  db.prepare("UPDATE site_state SET draft_json = ?, draft_rev = draft_rev + 1").run(JSON.stringify(document));
  db.close();
}

test("the home page brings the published content in the initial HTML", async () => {
  const { status, headers, html } = await visit("/");
  assert.equal(status, 200);
  assert.equal(headers.get("cache-control"), "private, no-cache");
  assert.equal(headers.get("set-cookie"), null);

  // The content, in order and without Astro's internal style marks.
  const body = html.replace(/ data-astro-cid-\w+(="[^"]*")?/g, "").replace(/\s+/g, " ");
  const expected = [
    "<title>Loma Café | Specialty coffee from Chiapas</title>",
    '<meta name="description" content="Discover our coffees and how we grow and roast them.">',
    '<link rel="canonical" href="https://loma.example/">',
    '<a href="/" aria-current="page">Home</a>',
    'width="1600" height="1000" alt="Ripe coffee cherries in front of the Chiapas mountains"',
    '<h1 class="title" data-title-size="normal">From the mountains to your cup.</h1>',
    '<a class="action" href="#coffees">Explore coffees</a>',
    '<section id="coffees"',
    '<h2 class="title" data-title-size="normal">Our coffees</h2>',
    '<span class="name">Altura</span>',
    '<span class="price">$195.00</span>',
    "Tuxtla Gutiérrez, Chiapas",
  ];
  let from = 0;
  for (const part of expected) {
    const at = body.indexOf(part, from);
    assert.notEqual(at, -1, `missing, or out of order: ${part}\n${body.slice(from)}`);
    from = at;
  }
});

test("visitors receive neither JavaScript nor internal data", async () => {
  const { html } = await visit("/");
  assert.doesNotMatch(html, /<script|modulepreload/i);
  assert.doesNotMatch(html, /pg_home|blk_|img_farm"|data-cms|manifestId/);
  assert.ok(!html.includes(env.INKRIVET_SERVICE_TOKEN));
});

test("the home page image can be downloaded", async () => {
  const { html } = await visit("/");
  const photo = await fetch(new URL(html.match(/<img[^>]* src="([^"]+)"/)[1], site));
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/jpeg");
});

test("a path that does not exist is a 404 with the project's page", async () => {
  for (const path of ["/missing", "/favicon.ico", "/a/b/c", "//example.com/"]) {
    const { status, html, headers } = await visit(path);
    assert.equal(status, 404, path);
    assert.match(html, /This page does not exist/, path);
    assert.equal(headers.get("location"), null);
  }
});

test("publishing changes the site without rebuilding; saving does not", async () => {
  editDraft((doc) => {
    doc.pages[0].blocks[1].props.items[0].priceMinor = 21500;
    doc.pages[0].blocks[0].props.title = '<script>alert("x")</script>';
    doc.pages.push({
      id: "pg_tastings",
      path: "/tastings",
      layout: "default",
      seo: { title: "Tastings", description: "", index: false },
      blocks: [],
    });
    doc.redirects.push({ from: "/old", pageId: "pg_tastings" });
  });
  assert.match((await visit("/")).html, /\$195\.00/);
  assert.equal((await visit("/tastings")).status, 404);

  await publish(env);
  const { html } = await visit("/");
  assert.match(html, /\$215\.00/);
  assert.ok(!html.includes("<script"), "content is treated as text");
  const tastings = await visit("/tastings");
  assert.equal(tastings.status, 200);
  assert.match(tastings.html, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(tastings.html, /rel="canonical"/);
  for (const [from, to] of [
    ["/old?utm=1", "/tastings?utm=1"],
    ["/tastings/", "/tastings"],
  ]) {
    const { status, headers } = await visit(from);
    assert.deepEqual([status, headers.get("location")], [301, to]);
  }
});

test("web and backend with different manifests do not mix", async () => {
  const manifest = JSON.parse(await readFile(join(root, "contracts/blocks/loma-cafe.manifest.json"), "utf8"));
  const other = join(dir, "other.json");
  await writeFile(other, JSON.stringify({ ...manifest, manifestId: "other" }));
  await stop(api);
  api = await startApi({ ...env, INKRIVET_MANIFEST: other });
  assert.equal((await visit("/")).status, 503);
  await stop(api);
  api = await startApi(env);
  assert.equal((await visit("/")).status, 200);
});

test("without a backend it answers 503, not 404, and recovers by itself", async () => {
  await stop(api);
  for (const path of ["/", "/missing"]) {
    const { status, headers, html } = await visit(path);
    assert.equal(status, 503);
    assert.equal(headers.get("cache-control"), "no-store");
    assert.match(html, /We will be back in a moment/);
  }
  api = await startApi(env);
  assert.equal((await visit("/")).status, 200);
});
