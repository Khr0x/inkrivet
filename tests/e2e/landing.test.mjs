// Cronda, the example site to look at: that everything it offers in the panel looks right.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import {
  environment,
  freePort,
  invite,
  publish,
  seed,
  sites,
  startApi,
  startProxy,
  startWeb,
  stopAll,
} from "../../scripts/local-site.mjs";

const axe = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const { blocks } = JSON.parse(await readFile(sites.cronda.manifest, "utf8"));
const { options } = blocks[0].fields.background.rule;
let dir, env, proxy, site, browser, page;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "inkrivet-landing-"));
  const [port, webPort] = [await freePort(), await freePort()];
  site = `http://localhost:${port}`;
  env = await environment(dir, site, sites.cronda);
  await seed(env, sites.cronda);
  proxy = await startProxy(port, webPort, env);
  await Promise.all([startApi(env), startWeb(env, webPort, sites.cronda)]);
  browser = await chromium.launch({ channel: process.env.INKRIVET_TEST_BROWSER ?? "chrome" });
  page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: "reduce" });
});

after(async () => {
  await browser?.close();
  proxy?.close();
  await stopAll();
  await rm(dir, { recursive: true, force: true });
});

/** Publishes the content with another look. */
async function publishWith(change) {
  const db = new DatabaseSync(env.INKRIVET_DB);
  const document = JSON.parse(db.prepare("SELECT draft_json FROM site_state").get().draft_json);
  for (const { blocks } of document.pages) for (const { props } of blocks) change(props);
  db.prepare("UPDATE site_state SET draft_json = ?, draft_rev = draft_rev + 1").run(JSON.stringify(document));
  db.close();
  await publish(env);
}

async function looksRight(name) {
  await page.evaluate(axe);
  const { violations } = await page.evaluate(() => globalThis.axe.run());
  assert.deepEqual(
    violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" | ")}`),
    [],
    name,
  );
  const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(content <= width, `${name} overflows: ${content} in ${width}`);
}

test("both pages look right on any screen", async () => {
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 860 });
    for (const path of ["/", "/pricing"]) {
      assert.equal((await page.goto(site + path)).status(), 200);
      await looksRight(`${path} at ${width}`);
    }
  }
});

test("the image arrives, and the board stops for whoever asks for less motion", async () => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(site);
  const image = page.getByRole("img", { name: /Charge renewals/ });
  await image.scrollIntoViewIfNeeded();
  assert.equal(await image.evaluate((img) => img.decode().then(() => img.naturalWidth)), 1600);
  const states = () => document.getAnimations().map(({ playState }) => playState);
  assert.deepEqual([...new Set(await page.evaluate(states))], ["paused"]);
});

test("the canvas follows the section on a long page, also after adding and removing one", async () => {
  // The site scrolls smoothly for whoever did not ask for less motion.
  const panel = await browser.newPage({ viewport: { width: 1087, height: 1011 }, reducedMotion: "no-preference" });
  panel.setDefaultTimeout(5000);
  await panel.goto(await invite(env));
  await panel.getByLabel("Password", { exact: true }).fill("ripe cherries");
  await panel.getByLabel("Repeat the password").fill("ripe cherries");
  await panel.getByRole("button", { name: "Save and sign in" }).click();
  await panel.frameLocator("iframe").getByRole("heading", { level: 1 }).waitFor();
  const link = (name) => panel.getByRole("list", { name: "Sections" }).getByRole("link", { name });

  /** The page fills its sheet, and the section can be seen in it. */
  async function follows(index, message) {
    let now;
    for (let i = 0; i < 40; i++) {
      now = await panel.evaluate((index) => {
        const frame = document.querySelector("iframe");
        const block = frame.contentDocument.querySelectorAll("[data-cms-block]")[index]?.getBoundingClientRect();
        const moved = [];
        for (let box = frame.parentElement; box; box = box.parentElement)
          if (box.scrollTop || box.scrollLeft) moved.push(box.className);
        return { moved, seen: !!block && block.bottom >= 80 && block.top <= frame.clientHeight - 80 };
      }, index);
      if (now.seen && !now.moved.length) return;
      await panel.waitForTimeout(50);
    }
    assert.fail(`${message}: ${JSON.stringify(now)}`);
  }

  await link("Contact form").click();
  await follows(3, "the last one");
  await link("Hero").click();
  await follows(0, "back to the first one");

  await link("Contact form").click();
  await panel.getByRole("button", { name: "Add section", exact: true }).click();
  await panel.getByRole("option", { name: /Features/ }).click();
  await follows(4, "just added");
  const tools = panel.getByRole("group", { name: "Section Features" });
  await tools.getByRole("button", { name: "Remove" }).click();
  await panel.waitForFunction(() => frames[0].document.querySelectorAll("[data-cms-block]").length === 4);
  await follows(3, "removed");
  await link("Hero").click();
  await follows(0, "the first one, after removing");
  await panel.close();
});

for (const { value, label } of options) {
  test(`every section can be read over ${label}`, async () => {
    await publishWith((props) => {
      props.background = value;
    });
    for (const path of ["/", "/pricing"]) {
      await page.goto(site + path);
      await looksRight(`${path} over ${value}`);
    }
  });
}

test("the other looks also fit", async () => {
  await publishWith((props) => {
    if (props.side) props.side = "left";
    if (props.tiles) props.tiles = "plain";
    if (props.motion) props.motion = "still";
  });
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(site);
    await looksRight(`other looks at ${width}`);
  }
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
});
