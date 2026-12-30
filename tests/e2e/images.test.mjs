// Uploading photos from the panel and using them in the sections.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PASSWORD,
  canvas,
  confirmButton,
  enter,
  errors,
  looksRight,
  open,
  page,
  photo,
  publicHtml,
  publishButton,
  saved,
  site,
  sql,
  step,
  stored,
} from "./panel.mjs";

const ASSETS = "**/_cms/api/v1/assets";
const label = "Background image";
const trigger = (verb = "Change", tab = page) => tab.getByRole("button", { name: `${verb}: ${label}` });
const picker = (tab = page) => tab.getByRole("dialog", { name: "Choose an image" });
const uploadButton = (tab = page) => picker(tab).getByRole("button", { name: "Upload a photo" });
const library = (tab = page) => picker(tab).getByRole("list", { name: "Library" });
async function names(tab = page) {
  await library(tab).waitFor();
  return library(tab).getByRole("button").allInnerTexts();
}
const alert = () => picker().getByRole("alert");
const assets = () => sql("SELECT count(*) AS n FROM assets").n;
const thumbnail = (tab = page) => tab.locator("[data-field=imageId] img").getAttribute("src");
const closed = (tab = page) => picker(tab).waitFor({ state: "detached" });

/** Like a person: the button opens the file picker. */
async function choose(file, tab = page) {
  const chooser = tab.waitForEvent("filechooser");
  await uploadButton(tab).click();
  await (await chooser).setFiles(file);
}

/** Drops files on a point of the window, outside the dialog. */
const drop = (...files) =>
  page.evaluate(
    (files) => {
      const dataTransfer = new DataTransfer();
      for (const { name, type, base64 } of files) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        dataTransfer.items.add(new File([bytes], name, { type }));
      }
      const target = document.elementFromPoint(4, 4);
      const send = (type) =>
        target.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
      return { over: !send("dragover"), dropped: !send("drop") };
    },
    files.map(({ name, mimeType, buffer }) => ({ name, type: mimeType, base64: buffer.toString("base64") })),
  );

step("enters and opens the library", async () => {
  await enter();
  await trigger().click();
  await uploadButton().waitFor();
  await looksRight("library with upload");
  assert.deepEqual(await names(), ["farm"]);
});

step("a photo is uploaded and set in the section", async () => {
  const before = await thumbnail();
  await saved(async () => choose(await photo("Clay cup.jpg", "#a33")));
  await closed();
  const { imageId } = stored().hero;
  assert.match(imageId, /^img_[0-9a-f]{20}$/);
  const url = await thumbnail();
  assert.notEqual(url, before);
  assert.equal(url, `/_cms/media/${imageId}/512.jpg`);
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("Change"));
  // And it shows on the page, at its size and without being published.
  await canvas().locator(`img[src*="${imageId}/1600.jpg"]`).first().waitFor();
  assert.ok(!(await publicHtml()).includes(imageId));

  await trigger().click();
  assert.deepEqual(await names(), ["Clay cup", "farm"]);
  const [first, second] = await picker().getByRole("list").getByRole("button").all();
  assert.equal(await first.getAttribute("aria-pressed"), "true");
  assert.equal(await second.getAttribute("aria-pressed"), "false");
  await looksRight("library with two photos");
  await page.keyboard.press("Escape");
  await closed();
});

step("from its menu it is changed, seen in full and removed", async () => {
  const menu = page.getByRole("button", { name: `Actions for ${label}` });
  const option = (name) => page.getByRole("menuitem", { name });
  const focused = (name) => page.waitForFunction((name) => document.activeElement?.ariaLabel === name, name);
  const { width, height } = await trigger().boundingBox();
  assert.ok(width > 270 && Math.abs(width / height - 16 / 9) < 0.02, `${width} x ${height}`);

  await menu.click();
  await looksRight("menu of the image", page, ["region"]);
  const { imageId } = stored().hero;
  assert.match(await option("View full size").getAttribute("href"), new RegExp(`/${imageId}/`));
  assert.notEqual(await option("View full size").getAttribute("href"), await thumbnail());
  await option("Change").click();
  await uploadButton().waitFor();
  await page.keyboard.press("Escape");
  await closed();
  await focused(`Change: ${label}`);

  await menu.click();
  await saved(() => option("Remove").click());
  assert.equal(stored().hero.imageId, "");
  await focused(`Choose: ${label}`);
  assert.equal(await menu.count(), 0);
  await page.locator("[data-field=imageId]").getByText("Fill it in to be able to publish.").waitFor();
  await looksRight("without an image");
  await saved(() => page.getByRole("button", { name: "Undo", exact: true }).click());
  assert.equal(stored().hero.imageId, imageId);
  await trigger().waitFor();
});

step("publishing shows which photo changes, and it reaches the site", async () => {
  const { imageId } = stored().hero;
  await publishButton().click();
  const summary = page.getByRole("dialog", { name: "Publish changes" });
  await summary.getByText("Clay cup").waitFor();
  await summary.getByText("farm", { exact: true }).waitFor();
  assert.equal(await summary.locator("dd img").count(), 2);
  await looksRight("summary with photos");
  await confirmButton().click();
  await page.getByText("Your site already shows it.").first().waitFor();
  const [, src] = (await publicHtml()).match(new RegExp(`src="([^"]*${imageId}[^"]*)"`)) ?? [];
  const reply = await fetch(new URL(src, site));
  assert.equal(reply.headers.get("content-type"), "image/jpeg");
});

step("a new hero gets its photo by dropping it on the window", async () => {
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await saved(() => page.getByRole("option", { name: /Hero/ }).click());
  await trigger("Choose").click();
  await uploadButton().waitFor();
  const file = await photo("logo.png", "#0a0", "image/png");
  await saved(async () => assert.deepEqual(await drop(file), { over: true, dropped: true }));
  await closed();
  await trigger().waitFor();
  const blocks = JSON.parse(sql("SELECT draft_json FROM site_state").draft_json).pages[0].blocks;
  const added = blocks.find(({ type, props }) => type === "hero" && props.title !== blocks[0].props.title);
  assert.equal(sql(`SELECT name FROM assets WHERE id = '${added.props.imageId}'`).name, "logo");
  // Undoing removes the photo from the section; it stays in the library.
  const count = assets();
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  await trigger("Choose").waitFor();
  assert.equal(assets(), count);
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
});

step("what does not work is explained, without sending it if already known", async () => {
  let posts = 0;
  const count = (request) => request.method() === "POST" && request.url().endsWith("/assets") && posts++;
  page.on("request", count);
  const before = assets();
  await trigger().click();
  const small = await photo("a.jpg", "#00f");
  await choose({ name: "IMG_1.heic", mimeType: "image/heic", buffer: Buffer.from("x") });
  await alert().getByText("save it as JPEG first").waitFor();
  await choose({ name: "huge.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await alert().getByText("The photo is over 10 MB.").waitFor();
  await drop(small, small);
  await alert().getByText("Upload the photos one at a time.").waitFor();
  assert.equal(posts, 0);

  await choose({ name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<svg onload='x'/>") });
  await alert().getByText("Only JPEG, PNG and WebP are supported.").waitFor();
  await choose({ ...small, buffer: small.buffer.subarray(0, 300) });
  await alert().getByText("The image is damaged or incomplete.").waitFor();
  assert.equal(posts, 2);
  await looksRight("rejected photo");
  assert.equal(await picker().getByRole("button", { name: "Try again" }).count(), 0, "repeating would not help");
  assert.equal(assets(), before);
  page.off("request", count);
});

step("offline it is retried with the same photo", async () => {
  const cut = (route) => (route.request().method() === "POST" ? route.abort() : route.continue());
  await page.route(ASSETS, cut);
  await choose(await photo("Mill.jpg", "#333"));
  await alert().getByText("There is no connection to the server.").waitFor();
  await page.unroute(ASSETS, cut);
  await saved(() => picker().getByRole("button", { name: "Try again" }).click());
  await closed();
  await trigger().click();
  assert.equal((await names())[0], "Mill");
});

step("cancelling leaves the section as it was", async () => {
  const { imageId } = stored().hero;
  const revision = stored().revision;
  let release;
  const held = new Promise((done) => (release = done));
  const hold = async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await held;
    await route.continue().catch(() => {});
  };
  await page.route(ASSETS, hold);
  const file = await photo("Slow.jpg", "#777");
  await choose(file);
  await picker().getByRole("status").getByText("Uploading Slow.jpg…").waitFor();
  await looksRight("uploading");
  await picker().getByRole("button", { name: "Cancel" }).click();
  await uploadButton().waitFor();
  assert.equal(await alert().count(), 0, "cancelling is not an error");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Upload a photo");

  // Closing the dialog halfway also cancels.
  await choose(file);
  await picker().getByRole("button", { name: "Cancel" }).waitFor();
  await page.keyboard.press("Escape");
  await closed();
  release();
  await page.unroute(ASSETS, hold);
  await page.waitForTimeout(300);
  assert.equal(stored().revision, revision);
  assert.equal(stored().hero.imageId, imageId);
});

step("if the session expired, sign in and retry", async () => {
  await trigger().click();
  const file = await photo("After signing in.jpg", "#0aa");
  sql("UPDATE sessions SET revoked_at = unixepoch()");
  await choose(file);
  const login = page.getByRole("dialog", { name: "Your session expired" });
  await login.getByLabel("Password").fill(PASSWORD);
  await login.getByRole("button", { name: "Sign in" }).click();
  await login.waitFor({ state: "detached" });
  await saved(() => picker().getByRole("button", { name: "Try again" }).click());
  await closed();
  assert.equal(sql(`SELECT name FROM assets WHERE id = '${stored().hero.imageId}'`).name, "After signing in");
});

step("another tab knows the new photos without reloading", async () => {
  const other = await open();
  await other.goto(`${site}/admin/pg_home/blk_intro`);
  await trigger("Change", other).waitFor();
  await trigger().click();
  await saved(async () => choose(await photo("From the other tab.jpg", "#fa0")));
  await closed();
  await trigger("Change", other).click();
  await picker(other).getByText("From the other tab").waitFor();
  await other.close();
});

step("on mobile it is uploaded the same way", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin/pg_home/blk_intro`);
  await trigger().click();
  await picker().getByRole("list").waitFor();
  await looksRight("library on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  // The iPhone converts its photos to JPEG only if that type is asked for.
  assert.match(await picker().locator("input[type=file]").getAttribute("accept"), /^image\/jpeg,/);
  await saved(async () =>
    choose(await photo("Photo from the phone with a very long name that does not fit.jpg", "#909")),
  );
  await closed();
  await trigger().click();
  await looksRight("long name on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
});

step("a large library arrives in parts, and a failure can be retried", async () => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const { imageId } = stored().hero;
  const before = assets();
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
       INSERT INTO assets (id, name, original_key, mime, bytes, public_file, width, height, created_by)
       SELECT 'img_many' || i, 'Many ' || i, 'x' || i, mime, bytes, public_file, width, height, 'x'
       FROM n, (SELECT * FROM assets WHERE id = 'img_farm')`);
  // The copies have no file: the original's is served.
  const file = sql("SELECT public_file AS f FROM assets WHERE id = 'img_farm'").f;
  await page.route("**/_cms/media/img_many*/**", async (route) =>
    route.fulfill({ response: await route.fetch({ url: `${site}/_cms/media/img_farm/${file}` }) }),
  );
  const listed = [];
  page.on("request", (r) => r.url().includes("/api/v1/assets") && listed.push(r.url().split("/v1/")[1]));

  // On opening only the visible image is requested, even if it is deep in the library.
  await page.goto(`${site}/admin/pg_home/blk_intro`);
  await page.waitForFunction(() => document.querySelector("[data-field=imageId] img"));
  assert.ok((await thumbnail()).includes(imageId));
  assert.deepEqual([...new Set(listed)], [`assets/${imageId}`]);

  await page.route(ASSETS, (route) => route.abort());
  await trigger().click();
  await alert().getByText("There is no connection to the server.").waitFor();
  await looksRight("library offline");
  await page.unroute(ASSETS);
  await picker().getByRole("button", { name: "Try again" }).click();
  assert.equal((await names()).length, 60);
  assert.equal((await names())[0], "Many 100");

  const more = picker().getByRole("button", { name: "Show older" });
  await page.route(`${ASSETS}?before=*`, (route) => route.abort());
  await more.click();
  await alert().waitFor();
  assert.equal((await names()).length, 60, "a failure does not lose what was already shown");
  await page.unroute(`${ASSETS}?before=*`);
  await more.focus();
  while (await more.count()) {
    const shown = (await names()).length;
    await page.keyboard.press("Enter");
    await library().getByRole("button").nth(shown).waitFor();
  }
  const all = await names();
  assert.equal(all.length, before + 100);
  assert.equal(all.at(-1), "farm");
  // The button is gone: it goes on from the first image that arrived.
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    all[60 * Math.floor((all.length - 1) / 60)],
  );
  await looksRight("complete library");
  await saved(() => library().getByRole("button", { name: "farm" }).click());
  await closed();
  assert.equal(stored().hero.imageId, "img_farm");
  // The page is requested again after saving: without waiting, the next test would end its session.
  await canvas().locator('img[src*="img_farm/"]').first().waitFor();
  await page.unrouteAll({ behavior: "wait" });
});

step("if the session expired when opening the library, sign in and retry", async () => {
  sql("UPDATE sessions SET revoked_at = unixepoch()");
  await trigger().click();
  const login = page.getByRole("dialog", { name: "Your session expired" });
  await login.getByLabel("Password").fill(PASSWORD);
  await login.getByRole("button", { name: "Sign in" }).click();
  await login.waitFor({ state: "detached" });
  await picker().getByRole("button", { name: "Try again" }).click();
  assert.equal((await names()).length, 60);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
