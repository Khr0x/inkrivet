// What a section says and how it looks are edited in separate tabs.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canvas,
  confirmButton,
  enter,
  errors,
  field,
  looksRight,
  page,
  publicHtml,
  publishButton,
  saved,
  site,
  status,
  step,
  stored,
} from "./panel.mjs";

const tab = (name) => page.getByRole("tab", { name });
const option = (name) => page.getByRole("radio", { name, exact: true });
const heading = (name) => page.getByRole("heading", { name, level: 1 });
const products = () => canvas().locator("[data-cms-block=blk_menu]");
const color = () => products().evaluate((element) => getComputedStyle(element).backgroundColor);
const chosen = async (name) => (await option(name).getAttribute("aria-checked")) === "true";
const open = (name) => tab(name).getAttribute("aria-selected");

step("each tab has its fields", async () => {
  await enter();
  assert.equal(await open("Content"), "true");
  assert.equal(await field("Alignment").count(), 0);
  await tab("Style").click();
  assert.equal(await field("Title").count(), 0);
  assert.equal(await chosen("Left"), true);
  await looksRight("style of the hero");
});

step("a choice shows on the page, and there is always one", async () => {
  await saved(() => option("Center").click());
  assert.equal(stored().hero.align, "center");
  await canvas().locator("[data-cms-block=blk_intro][data-align=center]").waitFor();
  const { revision } = stored();
  await option("Center").click();
  assert.equal(await chosen("Center"), true);
  assert.equal(stored().revision, revision);
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Left");
  await saved(() => page.keyboard.press("Space"));
  assert.equal(stored().hero.align, "left");
});

step("the tab stays when going to another section, which never had those options", async () => {
  await page.getByRole("link", { name: /Products/ }).click();
  await heading("Products").waitFor();
  assert.equal(await open("Style"), "true");
  assert.equal(await chosen("Paper"), true);
  // Not as they are declared, with the usual one first.
  const padding = page.getByRole("radiogroup", { name: "Padding" });
  const size = (name) => padding.getByRole("radio", { name, exact: true });
  assert.equal(await size("MD").getAttribute("aria-checked"), "true");
  assert.deepEqual(await padding.getByRole("radio").allTextContents(), ["None", "SM", "MD", "LG"]);
  const height = () => products().evaluate((element) => element.offsetHeight);
  const before = await height();
  await saved(() => option("White").click());
  await saved(() => size("SM").click());
  await canvas().locator("[data-cms-block=blk_menu][data-spacing=compact]").waitFor();
  assert.equal(await color(), "rgb(255, 255, 255)");
  assert.ok((await height()) < before);
  await looksRight("style of the products");
});

step("undo works from the other tab too", async () => {
  await tab("Content").click();
  await saved(() => page.getByRole("button", { name: "Undo", exact: true }).click());
  await canvas().locator("[data-cms-block=blk_menu][data-background=white][data-spacing=normal]").waitFor();
});

step("it is published with the names of the panel", async () => {
  assert.doesNotMatch(await publicHtml(), /data-background="white"/);
  await publishButton().click();
  const dialog = page.getByRole("dialog", { name: "Publish changes" });
  await dialog.getByText("Background").waitFor();
  assert.match(await dialog.innerText(), /Background\s+Before:\s*Paper\s+Now:\s*White/);
  await confirmButton().click();
  await dialog.waitFor({ state: "detached" });
  assert.match(await publicHtml(), /<section id="coffees" data-background="white"/);
});

step("going to a field opens its tab", async () => {
  await tab("Style").click();
  await canvas().locator("[data-cms-block=blk_intro] [data-cms-field=title]").click();
  await page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
  assert.equal(await open("Style"), "true", "the text is written on the page");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=title]"));
  assert.equal(await open("Content"), "true");

  await saved(() => field("Main button").fill(""));
  await tab("Style").click();
  await publishButton().click();
  await page.getByRole("button", { name: /Hero: Main button/ }).click();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=ctaLabel]"));
  await saved(() => field("Main button").fill("Explore coffees"));
});

step("what is wrong in the other tab is pointed out", async () => {
  await field("Link").fill("tastings and more");
  await status("invalid");
  await tab("Style").click();
  await tab("Content (something to fix)").waitFor();
  await looksRight("something to fix in the other tab");
  await tab("Content").click();
  await saved(() => field("Link").fill("#coffees"));
  assert.equal(await page.getByText("something to fix").count(), 0);
});

step("on mobile it is the same", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin/pg_home/blk_menu`);
  await tab("Style").click();
  const padding = page.getByRole("radiogroup", { name: "Padding" });
  await saved(() => padding.getByRole("radio", { name: "SM" }).click());
  await looksRight("style on mobile");
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
