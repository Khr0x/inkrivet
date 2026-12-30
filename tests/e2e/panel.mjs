// The panel in a real browser: compiled Astro, Rust and a proxy like the one on a VPS. Each
// test file runs in its own process and has its own site.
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
  seed,
  sites,
  startApi,
  startProxy,
  startWeb,
  stopAll,
} from "../../scripts/local-site.mjs";

export const PASSWORD = "ripe cherries";
export const EMAIL = "admin@example.com";
const axe = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/** Loma Café, unless the file asks for another one before importing this. */
const example = sites[process.env.INKRIVET_TEST_SITE ?? "loma-cafe"];
let dir, proxy;
export let env, api, site, browser, context, page;
export const errors = [];

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "inkrivet-studio-"));
  const [port, webPort] = [await freePort(), await freePort()];
  site = `http://localhost:${port}`;
  env = await environment(dir, site, example);
  await seed(env, example);
  proxy = await startProxy(port, webPort, env);
  [api] = await Promise.all([startApi(env), startWeb(env, webPort, example)]);
  // The installed Chrome, with an empty profile: no other browser is downloaded.
  browser = await chromium.launch({ channel: process.env.INKRIVET_TEST_BROWSER ?? "chrome" });
  context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  context.setDefaultTimeout(5000);
  page = await open();
});

after(async () => {
  await browser?.close();
  proxy?.close();
  await stopAll();
  await rm(dir, { recursive: true, force: true });
});

export async function open() {
  const tab = await context.newPage();
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => {
    if (/Content Security Policy/.test(message.text())) errors.push(message.text());
  });
  return tab;
}

export function sql(query) {
  const db = new DatabaseSync(env.INKRIVET_DB);
  try {
    return query.startsWith("SELECT") ? db.prepare(query).get() : db.exec(query);
  } finally {
    db.close();
  }
}
export const stored = () => {
  const { draft_rev, draft_json } = sql("SELECT draft_rev, draft_json FROM site_state");
  const [hero, products] = JSON.parse(draft_json).pages[0].blocks;
  return { revision: draft_rev, hero: hero.props, items: products.props.items };
};
export const publicHtml = async () => (await fetch(site)).text();
export const status = (value, tab = page) => tab.locator(`[data-status=${value}]`).waitFor();
export const field = (label, tab = page) => tab.getByLabel(label, { exact: true });
/** The draft document, inside the panel. */
export const canvas = (tab = page) => tab.frameLocator('iframe[title^="Preview"]');
export const publishButton = (tab = page) => tab.getByRole("button", { name: "Publish", exact: true });
export const confirmButton = (tab = page) => tab.getByRole("button", { name: "Publish now" });

/** Waits until what was just changed has been saved. */
export async function saved(change, tab = page) {
  // If it fails, what happened to the request: that is the first thing to know.
  const seen = [];
  const note = (r) => r.method() === "PUT" && seen.push(r.failure()?.errorText ?? "sent");
  const answered = async (r) =>
    r.request().method() === "PUT" && seen.push(`${r.status()} ${r.ok() ? "" : await r.text()}`);
  tab.on("request", note).on("requestfailed", note).on("response", answered);
  try {
    const reply = tab.waitForResponse((r) => r.request().method() === "PUT" && r.ok());
    await Promise.all([reply, change()]);
    await status("saved", tab);
  } catch (error) {
    const shown = await tab.locator("[data-status]").first().getAttribute("data-status");
    throw new Error(`status "${shown}", requests: ${seen.join(", ") || "none"}.`, { cause: error });
  } finally {
    tab.off("request", note).off("requestfailed", note).off("response", answered);
  }
}

/** Also waits until the page has been loaded again, so that nothing moves afterwards. */
export async function reloaded(change, tab = page) {
  const loaded = () => {
    const { contentDocument } = document.querySelector("iframe");
    return !contentDocument.body?.dataset.old && contentDocument.readyState === "complete";
  };
  await tab.evaluate(() => {
    document.querySelector("iframe").contentDocument.body.dataset.old = "yes";
  });
  await change();
  await tab.waitForFunction(loaded);
}

/** No detectable accessibility problems or broken images, and in the panel nothing sticks out of the window. */
export async function looksRight(name, tab = page, except = []) {
  const broken = () => [...document.images].filter((img) => img.complete && !img.naturalWidth).map((img) => img.src);
  assert.deepEqual(await tab.evaluate(broken), [], name);
  if (new URL(tab.url()).pathname.startsWith("/admin")) {
    const spare = () => document.documentElement.scrollHeight - document.documentElement.clientHeight;
    assert.equal(await tab.evaluate(spare), 0, `${name}: the whole panel scrolls`);
  }
  // Halfway through an animation the colors are not the final ones.
  const still = () =>
    tab.evaluate(() => {
      const finite = document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity);
      return Promise.allSettled(finite.map((animation) => animation.finished)).then(() => finite.length);
    });
  await still();
  // Outside the page: the security policy prevents inserting scripts.
  await tab.evaluate(axe);
  const check = async () => {
    const { violations } = await tab.evaluate(() => globalThis.axe.run());
    return violations
      .filter(({ id }) => !except.includes(id))
      .map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join(" | ")}`);
  };
  let found = await check();
  // One may have started meanwhile, such as a notice going away.
  if (found.length && (await still())) found = await check();
  assert.deepEqual(found, [], name);
}

let broken = false;
/** A test that starts where the previous one ended: if that one failed, it is not tried. */
export const step = (name, run) =>
  test(name, async (t) => {
    if (broken) return t.skip("a previous one failed");
    broken = true;
    await run(t);
    broken = false;
  });

/** A real photo, encoded by the browser. */
export async function photo(name, color, type = "image/jpeg") {
  const base64 = await page.evaluate(
    ([color, type]) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 1800, height: 1200 });
      const pen = canvas.getContext("2d");
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1800, 1200);
      return canvas.toDataURL(type).split(",")[1];
    },
    [color, type],
  );
  return { name, mimeType: type, buffer: Buffer.from(base64, "base64") };
}

/** Creates the password of a new account and enters the panel. */
export async function enter(tab = page, email = EMAIL, role = "owner") {
  await tab.goto(await invite(env, email, role));
  await field("Password", tab).fill(PASSWORD);
  await field("Repeat the password", tab).fill(PASSWORD);
  await tab.getByRole("button", { name: "Save and sign in" }).click();
  await tab.getByRole("heading", { name: "Hero" }).waitFor();
}
