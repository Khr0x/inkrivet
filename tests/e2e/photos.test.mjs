// How an image is cut, how much it takes and where it leads, and the photo behind a section, on Cronda.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, open, publishButton, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const picker = () => panel.page.getByRole("dialog", { name: "Choose an image" });
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const props = (id) => draft().pages[0].blocks.find((block) => block.id === id).props;
const pieces = () =>
  draft()
    .pages[0].blocks.find(({ type }) => type === "columns")
    .props.columns.flatMap(({ pieces }) => pieces);
const image = () => pieces().find(({ type }) => type === "image").props;
const tab = (name) => settings().getByRole("tab", { name }).click();
const choose = (group, name) =>
  saved(() => settings().getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click());
async function select(label, name) {
  await settings().getByRole("combobox", { name: label }).click();
  await saved(() => panel.page.getByRole("option", { name, exact: true }).click());
}
async function pickImage(label) {
  await settings()
    .getByRole("button", { name: `Choose: ${label}` })
    .click();
  await saved(() => picker().getByRole("list").getByRole("button").first().click());
  await picker().waitFor({ state: "detached" });
}
/** Saving loads the page again, which may happen halfway. */
function style(locator, name) {
  const read = () => locator.evaluate((element, name) => getComputedStyle(element)[name], name);
  return read().catch(read);
}
const figure = () => canvas().locator("[data-cms-piece] figure");
const photo = () => figure().locator("img");
/** How much of its column it takes. */
const share = () => figure().evaluate((f) => Math.round((100 * f.offsetWidth) / f.parentElement.offsetWidth));

step("an image chooses its shape, its focus point and its corners", async () => {
  await enter();
  await panel.page.getByRole("button", { name: "Add section after" }).click();
  await panel.page.getByRole("option", { name: /Columns/ }).click();
  await settings().getByRole("button", { name: "Add to column 1" }).click();
  await panel.page.getByRole("menuitem", { name: "Image", exact: true }).click();
  await settings().getByRole("heading", { name: "Image", exact: true }).waitFor();
  await pickImage("Image");
  await saved(() => field("Alternative text").fill("A run"));
  await tab("Style");
  await select("Shape", "Square");
  assert.equal(await style(photo(), "aspectRatio"), "1 / 1");
  const spots = settings().getByRole("radiogroup", { name: "Focus point" }).getByRole("radio");
  assert.deepEqual(await spots.evaluateAll((all) => all.map((spot) => spot.getAttribute("aria-label"))), [
    ...["Top left", "Top", "Top right"],
    ...["Left", "Center", "Right"],
    ...["Bottom left", "Bottom", "Bottom right"],
  ]);
  assert.equal(await spots.nth(4).getAttribute("aria-checked"), "true");
  await choose("Focus point", "Bottom right");
  assert.equal(await style(photo(), "objectPosition"), "100% 100%");
  await choose("Rounded corners", "LG");
  assert.equal(await style(photo(), "borderTopLeftRadius"), "32px");
  assert.deepEqual([image().shape, image().focus, image().corners], ["square", "bottom-right", "large"]);
  await looksRight("image");
});

step("its width is dragged from the corner", async () => {
  const { page } = panel;
  const handle = page.getByRole("slider", { name: "Width", exact: true });
  await handle.waitFor();
  assert.match(await handle.getAttribute("aria-valuetext"), /^100% \(\d+ px\)$/);
  async function drag(to) {
    await photo().evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(200);
    const [corner, box] = [await handle.boundingBox(), await photo().boundingBox()];
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + corner.width / 2 + to * box.width, corner.y + corner.height / 2, { steps: 6 });
  }
  await drag(-0.5);
  assert.equal(await share(), 50, "it shows before letting go");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await share(), 100);
  await drag(-0.5);
  await saved(() => page.mouse.up());
  assert.equal(image().width, "half");

  // From the middle, it grows on both sides.
  await choose("Alignment", "Center");
  await drag(0.25);
  await saved(() => page.mouse.up());
  assert.equal(image().width, "most");
  await handle.focus();
  await saved(() => page.keyboard.press("ArrowLeft"));
  assert.equal(image().width, "half");
  const gaps = await figure().evaluate((f) => {
    const [own, column] = [f.getBoundingClientRect(), f.parentElement.getBoundingClientRect()];
    return Math.abs(own.left - column.left - (column.right - own.right));
  });
  assert.ok(gaps < 1);
});

step("it can lead somewhere", async () => {
  await tab("Content");
  await saved(() => field("Link").fill("cronda.example/runs"));
  assert.equal(image().href, "https://cronda.example/runs");
  await tab("Style");
  await choose("Its link opens in", "A new tab");
  // On the canvas, pressing it only selects it.
  await tab("Content");
  await photo().evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  await photo().click();
  assert.ok(panel.page.url().startsWith(`${panel.site}/admin`));
  assert.equal(await panel.page.getByText("Link").first().isVisible(), true);
});

step("a section can have a photo behind", async () => {
  await panel.page.goto(`${panel.site}/admin/pg_home/blk_hero`);
  await settings().getByRole("heading", { name: "Hero" }).waitFor();
  await pickImage("Background photo");
  const behind = canvas().locator("[data-cms-block=blk_hero] > .backdrop");
  await behind.locator("img").waitFor();
  const [section, back] = await Promise.all(
    [canvas().locator("[data-cms-block=blk_hero]"), behind].map((element) => element.boundingBox()),
  );
  assert.deepEqual(back, section, "it covers all of it");
  assert.equal(await style(behind.locator("img"), "opacity"), "0.2");
  await looksRight("background photo");
  await tab("Style");
  await choose("Color over the background photo", "Medium");
  assert.equal(await style(behind.locator("img"), "opacity"), "0.45");
  await choose("Focus point of the background photo", "Top");
  assert.equal(await style(behind.locator("img"), "objectPosition"), "50% 0px");
  assert.deepEqual([props("blk_hero").shade, props("blk_hero").photoFocus], ["medium", "top"]);
  // The texts are still over it.
  await canvas().locator("[data-cms-block=blk_hero] [data-cms-field=title]").click();
  await panel.page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
  await panel.page.keyboard.press("Escape");
});

step("visitors get it, also on a phone", async () => {
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByText("Your site already shows it.").waitFor();
  const visitor = await open();
  await visitor.goto(panel.site);
  const link = visitor.getByRole("link", { name: "A run" });
  assert.deepEqual(await link.evaluate(({ href, target, rel }) => [href, target, rel]), [
    "https://cronda.example/runs",
    "_blank",
    "noopener",
  ]);
  for (const width of [1280, 375, 320]) {
    await visitor.setViewportSize({ width, height: 800 });
    assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`);
    await looksRight(`public at ${width}`, visitor);
  }
  await visitor.close();
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
