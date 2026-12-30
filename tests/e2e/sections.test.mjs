// Adding, moving, duplicating, hiding and removing sections.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canvas,
  confirmButton,
  enter,
  errors,
  field,
  looksRight,
  open,
  page,
  publicHtml,
  publishButton,
  saved,
  site,
  sql,
  status,
  step,
} from "./panel.mjs";

const blocks = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json).pages[0].blocks;
const order = () => blocks().map(({ type, visible }) => (visible ? type : `(${type})`));
const list = (tab = page) => tab.getByRole("list", { name: "Sections" });
const links = (tab = page) => list(tab).getByRole("link");
const names = async (tab = page) => (await links(tab).allInnerTexts()).map((text) => text.split("\n")[0]);
const handle = (name) => list().getByRole("button", { name: `Move ${name}` });
const tools = (name) => page.getByRole("group", { name: `Section ${name}` });
const heading = (name, tab = page) => tab.getByRole("heading", { name, level: 1, exact: true });
const focused = (tab = page) =>
  tab.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent.trim());
/** Menu option of a section in the list. */
async function choose(name, option, tab = page) {
  await list(tab)
    .getByRole("button", { name: `Actions for ${name}` })
    .click();
  await tab.getByRole("menuitem", { name: option }).click();
}
const undo = () => saved(() => page.keyboard.press("ControlOrMeta+z"));
/** Waits until the draft shows that many sections. */
const waitShown = (count) =>
  page.waitForFunction((n) => frames[0].document.querySelectorAll("[data-cms-block]").length === n, count);

step("enters and sees the sections", async () => {
  await enter();
  assert.deepEqual(await names(), ["Hero", "Products"]);
  await tools("Hero").getByRole("button", { name: "Remove" }).waitFor();
  await looksRight("section list");
});

step("one is added by searching the library, and writing starts right away", async () => {
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  const library = page.getByRole("dialog", { name: "Add section" });
  await library.getByRole("option").nth(1).waitFor();
  await looksRight("section library");
  await page.keyboard.type("carousel");
  await library.getByText("No section has that name.").waitFor();
  await page.keyboard.press("Escape");
  await library.waitFor({ state: "detached" });
  assert.equal(await focused(), "Add section", "cancelling gives the focus back");
  assert.deepEqual(order(), ["hero", "products"]);
  await list().getByRole("button", { name: "Actions for Hero" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).waitFor();
  // A menu goes outside the page regions.
  await looksRight("section menu", page, ["region"]);
  await page.keyboard.press("Escape");

  // Between the two, from the page.
  await tools("Hero").getByRole("button", { name: "Add section after" }).click();
  await library.waitFor();
  await page.keyboard.type("PRÓDUCT");
  assert.equal(await library.getByRole("option").count(), 1);
  await saved(() => page.keyboard.press("Enter"));
  assert.deepEqual(order(), ["hero", "products", "products"]);
  assert.match(new URL(page.url()).pathname, /^\/admin\/pg_home\/blk_[a-z0-9]{12}$/);
  await library.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=title]"));
  // It says where things go, also on the page, where they can be pressed.
  const added = canvas().locator("[data-cms-block]").nth(2);
  assert.equal(await added.locator("h2").getAttribute("data-cms-hint"), "Title");
  await added.locator("h2").click();
  await canvas().locator("h2[contenteditable]").waitFor();
  await page.keyboard.press("Escape");
  await saved(() => field("Title").fill("Seasonal"));
  await canvas().getByRole("heading", { name: "Seasonal" }).waitFor();
  assert.doesNotMatch(await publicHtml(), /Seasonal/);
});

step("what a new section lacks prevents publishing and is located", async () => {
  await publishButton().click();
  await page
    .getByRole("button", { name: /Products: Products/ })
    .first()
    .waitFor();
  assert.equal(await confirmButton().count(), 0);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  // The focus goes back to the button; undo works from anywhere.
  await undo();
  await undo();
  assert.deepEqual(order(), ["hero", "products"]);
  assert.deepEqual(await names(), ["Hero", "Products"]);
});

step("a menu opened while a panel closes stays open", async () => {
  const { x, y, width, height } = await list().getByRole("button", { name: "Actions for Products" }).boundingBox();
  const at = [x + width / 2, y + height / 2];
  const openers = [publishButton(), page.getByRole("button", { name: "Add section", exact: true })];
  for (const opener of openers) {
    await opener.click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    // As soon as it can be pressed, before the focus comes back.
    await page.waitForFunction(([x, y]) => document.elementFromPoint(x, y)?.closest("button"), at);
    await page.mouse.click(...at);
    await page.waitForTimeout(400);
    assert.ok(await page.getByRole("menuitem", { name: "Duplicate" }).isVisible());
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached" });
  }
});

step("it is dragged with the mouse", async () => {
  const from = await handle("Products").boundingBox();
  const to = await handle("Hero").boundingBox();
  await saved(async () => {
    await page.mouse.move(from.x + 8, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 8, from.y - 10, { steps: 4 });
    await page.mouse.move(to.x + 8, to.y + 5, { steps: 6 });
    await page.mouse.up();
  });
  assert.deepEqual(order(), ["products", "hero"]);
  assert.deepEqual(await names(), ["Products", "Hero"]);
  await page.waitForFunction(
    () => frames[0].document.querySelector("[data-cms-block]")?.dataset.cmsBlock === "blk_menu",
  );
  await undo();
  assert.deepEqual(order(), ["hero", "products"]);
});

step("it is moved with the keyboard, and announced", async () => {
  await handle("Products").focus();
  await page.keyboard.press("Space");
  await page.getByText("Products over position 2 of 2").waitFor({ state: "attached" });
  // The library measures the positions after it is picked up.
  await page.waitForTimeout(100);
  await page.keyboard.press("ArrowUp");
  await page.getByText("Products over position 1 of 2").waitFor({ state: "attached" });
  await saved(() => page.keyboard.press("Space"));
  await page.getByText("Products, position 1 of 2").waitFor({ state: "attached" });
  assert.deepEqual(order(), ["products", "hero"]);
  assert.match(await focused(), /^Move Products/);

  await saved(() => choose("Products", "Move down"));
  assert.deepEqual(order(), ["hero", "products"]);
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute("aria-label")?.startsWith("Actions for Products"),
  );
});

step("over the page, the controls follow the section", async () => {
  await links().first().click();
  const bar = tools("Hero");
  await saved(() => bar.getByRole("button", { name: "Move down" }).click());
  assert.deepEqual(order(), ["products", "hero"]);
  assert.equal(await bar.getByRole("button", { name: "Move down" }).getAttribute("aria-disabled"), "true");
  // Also once the page has loaded again with the new order, which measures everything anew.
  await canvas().locator("[data-cms-block]:first-of-type[data-cms-block=blk_menu]").waitFor();
  await page.waitForTimeout(200);
  assert.equal(await focused(), "Move down", "the focus is not lost at the end");
  // The hero ended up below: the page follows it and so do the controls.
  const aligned = () =>
    page.waitForFunction(() => {
      const button = document.querySelector("[data-section-tools] [aria-label=Remove]");
      const frame = document.querySelector("iframe");
      const block = frame.contentDocument.querySelector("[data-cms-block=blk_intro]");
      if (!button || !block) return false;
      const area = frame.getBoundingClientRect();
      const { top, bottom } = block.getBoundingClientRect();
      const scale = area.width / frame.clientWidth;
      const y = button.getBoundingClientRect().top - area.top;
      return y > Math.max(top * scale, 0) && y < Math.min(bottom * scale, Math.max(top * scale, 0) + 60);
    });
  await aligned();
  await page.frames()[1].evaluate(() => scrollTo(0, 150));
  await aligned();
  await page.getByRole("radio", { name: "Phone" }).click();
  await aligned();
  await looksRight("controls in phone view");
  await page.getByRole("radio", { name: "Desktop" }).click();
  await saved(() => bar.getByRole("button", { name: "Move up" }).click());
  assert.deepEqual(order(), ["hero", "products"]);
});

step("the copy is another section, with its own anchor", async () => {
  await saved(() => choose("Products", "Duplicate"));
  const [, original, copy] = blocks();
  assert.notEqual(copy.id, original.id);
  assert.deepEqual(copy.props, { ...original.props, anchor: "coffees-2" });
  assert.equal(new URL(page.url()).pathname, `/admin/pg_home/${copy.id}`);
  assert.equal(await field("Anchor").inputValue(), "coffees-2");
  await page.getByText("You are editing the copy.").waitFor();
  await saved(() => field("Title").fill("Seasonal coffees"));
  await page.getByText("You are editing the copy.").waitFor({ state: "detached", timeout: 1500 });
  assert.equal(blocks()[1].props.title, "Our coffees", "the original does not change");
  await waitShown(3);

  // Moved up two places it falls out of sight: the page goes with it.
  await page.getByRole("radio", { name: "Phone" }).click();
  await page.waitForFunction(() => frames[0].innerWidth === 390);
  await page.frames()[1].evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await saved(() => choose("Products, Seasonal coffees", "Move up"));
  await saved(() => choose("Products, Seasonal coffees", "Move up"));
  assert.deepEqual(order(), ["products", "hero", "products"]);
  await page.waitForFunction(() => {
    const first = frames[0].document.querySelector("[data-cms-block]");
    return first?.id === "coffees-2" && first.getBoundingClientRect().bottom > 100;
  });
  await undo();
  await undo();
  await page.getByRole("radio", { name: "Desktop" }).click();
});

step("hiding removes it from the page, not from the draft", async () => {
  const bar = tools("Products");
  await saved(() => bar.getByRole("button", { name: "Hide" }).click());
  assert.deepEqual(order(), ["hero", "products", "(products)"]);
  await waitShown(2);
  await bar.waitFor({ state: "detached" });
  assert.equal(await focused(), "Products", "the focus moves to the form");
  await page.getByText("It is hidden: it does not show on the site.").waitFor();
  await links().nth(2).getByLabel("Hidden").waitFor();
  await looksRight("hidden section");
  await saved(() => page.getByRole("button", { name: "Show" }).click());
  assert.deepEqual(order(), ["hero", "products", "products"]);
  await waitShown(3);
});

step("removing can be undone from the notice", async () => {
  await links().nth(1).click();
  await saved(() => choose("Products, Our coffees", "Remove"));
  assert.deepEqual(order(), ["hero", "products"]);
  assert.match(await focused(), /^Products/, "the focus stays in the list");
  await heading("Products").waitFor();
  assert.equal(await field("Title").inputValue(), "Seasonal coffees", "its neighbor opens");
  await saved(() => page.getByRole("button", { name: "Undo" }).last().click());
  assert.equal(blocks()[1].props.title, "Our coffees");
  assert.deepEqual(order(), ["hero", "products", "products"]);

  // After another change the notice would be of no use: it is removed.
  await saved(() => choose("Products, Our coffees", "Remove"));
  const notice = page.getByText("Removed “Products”");
  await notice.first().waitFor();
  await saved(() => field("Title").fill("Something else"));
  // Before the four seconds after which it would go away by itself.
  await notice.first().waitFor({ state: "detached", timeout: 1500 });
  await undo();
  await undo();
});

step("publishing summarizes the sections and visitors see them in order", async () => {
  await saved(() => choose("Hero", "Move down"));
  await publishButton().click();
  const summary = page.getByRole("dialog", { name: "Publish changes" });
  await confirmButton().waitFor();
  const text = await summary.innerText();
  assert.match(text, /The order of the sections changes/);
  assert.match(text, /Products\s+New\s+Seasonal coffees/);
  await looksRight("section summary");
  await confirmButton().click();
  await page.getByText("Your site already shows it.").waitFor();
  const html = await publicHtml();
  const at = ["Our coffees", "From the mountains to your cup.", "Seasonal coffees"].map((title) =>
    html.indexOf(`>${title}<`),
  );
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], String(at));
  assert.match(html, /id="coffees-2"/);
  assert.doesNotMatch(html, /data-cms-|<script/);
});

step("two people change the sections and neither loses their part", async () => {
  const other = await open();
  await other.goto(`${site}/admin`);
  await heading("Products", other).waitFor();
  await saved(() => choose("Hero", "Move up"));
  await list(other).getByRole("button", { name: "Actions for Products, Seasonal coffees" }).click();
  await other.getByRole("menuitem", { name: "Remove" }).click();
  await status("conflict", other);
  const dialog = other.getByRole("dialog", { name: "Someone saved another version" });
  await dialog.getByLabel("You removed: Products").waitFor();
  await looksRight("section conflict", other);
  await saved(() => dialog.getByRole("button", { name: "Continue" }).click(), other);
  assert.deepEqual(order(), ["hero", "products"], "the order of one and the removal of the other");
  await other.close();
});

step("a page can be left without sections and start again", async () => {
  await page.goto(`${site}/admin`);
  await saved(() => choose("Hero", "Remove"));
  await saved(() => choose("Products", "Remove"));
  assert.deepEqual(order(), []);
  await page.getByText("This page has no sections yet.").waitFor();
  assert.equal(await focused(), "Add section");
  assert.equal(new URL(page.url()).pathname, "/admin/pg_home");
  await waitShown(0);
  await looksRight("page without sections");
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: /Hero/ }).click();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=eyebrow]"));
  await status("saved");
  assert.deepEqual(order(), ["hero"]);
  await undo();
  await undo();
  await undo();
  assert.deepEqual(order(), ["hero", "products"]);
});

step("on mobile everything is done without dragging or hovering", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await canvas().getByRole("heading", { level: 1 }).waitFor();
  const sections = page.getByRole("button", { name: "Pages and sections" });
  assert.equal(await page.locator("[data-section-tools]").count(), 0);
  await sections.click();
  await saved(() => choose("Products", "Move up"));
  assert.deepEqual(order(), ["products", "hero"]);
  await looksRight("list on mobile");
  await saved(() => choose("Products", "Move down"));

  await saved(() => choose("Products", "Remove"));
  await page.waitForFunction(() => document.activeElement?.matches("[data-sidebar=trigger]"));
  await saved(() => page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click());
  assert.deepEqual(order(), ["hero", "products"]);
  await heading("Products").waitFor();

  await page.goto(`${site}/admin`);
  await sections.click();
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await page.getByRole("option", { name: /Products/ }).click();
  await heading("Products").waitFor();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=anchor]"));
  await status("saved");
  assert.deepEqual(order(), ["hero", "products", "products"]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await page.getByRole("button", { name: "Section actions" }).click();
  await looksRight("menu on mobile", page, ["region"]);
  await saved(() => page.getByRole("menuitem", { name: "Remove" }).click());
  await canvas().getByRole("heading", { level: 1 }).waitFor();
  assert.deepEqual(order(), ["hero", "products"]);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
