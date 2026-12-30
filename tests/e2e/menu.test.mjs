// What every page shares: site name, menu and footer.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canvas,
  confirmButton,
  enter,
  errors,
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

const globals = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json).globals;
const menu = () => globals().navigation.map(({ label }) => label);
const box = (tab = page) => tab.getByRole("dialog", { name: "Name, menu and footer" });
const openBox = (tab = page) => tab.getByRole("button", { name: "Name, menu and footer" }).click();
const label = (name, tab = page) => box(tab).getByLabel(name, { exact: true });
const button = (name, tab = page) => box(tab).getByRole("button", { name, exact: true });
const save = (tab = page) => button("Save", tab).click();
const closed = (dialog) => dialog.waitFor({ state: "detached" });
const focused = (test) => page.waitForFunction(test);
const rows = async (tab = page) => {
  const inputs = await box(tab).getByRole("list", { name: "Menu links" }).getByRole("textbox").all();
  return Promise.all(inputs.map((input) => input.inputValue()));
};
const publishBox = () => page.getByRole("dialog", { name: "Publish changes" });
async function addPage(name, linked = true) {
  await page.getByRole("button", { name: "Add page", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add page" });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  if (!linked) await dialog.getByLabel("Put a link in the menu").uncheck();
  await saved(() => dialog.getByRole("button", { name: "Add page" }).click());
  await closed(dialog);
}

step("the menu is sorted, renamed and completed in a single step", async () => {
  await enter();
  await addPage("Tastings");
  await addPage("Story", false);
  assert.deepEqual(menu(), ["Home", "Tastings"]);
  await openBox();
  await looksRight("name, menu and footer");
  await focused(() => document.activeElement?.closest("[data-field=name]"));
  assert.deepEqual(await rows(), ["Home", "Tastings"]);
  assert.equal(await button("Move Home up").isDisabled(), true);

  await button("Add link").click();
  await page.getByRole("menuitem", { name: /Story/ }).click();
  await focused(() => document.activeElement?.closest("[data-field='navigation.2']"));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Our story");
  await button("Add link").click();
  assert.equal(await page.getByRole("menuitem").count(), 1, "the pages are all there");
  await page.keyboard.press("Escape");

  // The focus follows the link, even though its button is disabled on reaching the top.
  await button("Move Our story up").focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await rows(), ["Home", "Our story", "Tastings"]);
  await focused(() => document.activeElement?.ariaLabel === "Move Our story up");
  await page.keyboard.press("Enter");
  await focused(() => document.activeElement?.ariaLabel === "Move Our story down");
  assert.deepEqual(await rows(), ["Our story", "Home", "Tastings"]);

  await label("Site name").fill("Loma Mountain Café");
  await label("Footer").fill("Tuxtla Gutiérrez\nMonday to Saturday, 8 to 20 h");
  assert.deepEqual(menu(), ["Home", "Tastings"], "nothing changes until saved");
  await saved(() => save());
  await closed(box());
  assert.deepEqual(menu(), ["Our story", "Home", "Tastings"]);
  assert.equal(globals().footer, "Tuxtla Gutiérrez\nMonday to Saturday, 8 to 20 h");
  await canvas().getByRole("link", { name: "Loma Mountain Café" }).waitFor();
  await canvas().getByText("Monday to Saturday").waitFor();
  assert.deepEqual(await canvas().getByRole("navigation", { name: "Main" }).getByRole("link").allInnerTexts(), menu());
  await focused(() => document.activeElement?.ariaLabel === "Name, menu and footer");
});

step("it is undone at once, without leaving the page", async () => {
  const { pathname } = new URL(page.url());
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  assert.deepEqual([menu(), globals().name], [["Home", "Tastings"], "Loma Café"]);
  assert.equal(new URL(page.url()).pathname, pathname);
  await saved(() => page.keyboard.press("ControlOrMeta+Shift+z"));
  assert.deepEqual(menu(), ["Our story", "Home", "Tastings"]);
});

step("removing a link does not remove the page", async () => {
  await openBox();
  await button("Remove Tastings from the menu").click();
  await focused(() => document.activeElement?.closest("[data-field='navigation.1']"));
  await saved(() => save());
  await closed(box());
  assert.deepEqual(menu(), ["Our story", "Home"]);
  assert.equal(JSON.parse(sql("SELECT draft_json FROM site_state").draft_json).pages.length, 3);
});

step("it cannot be saved without names, and cancelling changes nothing", async () => {
  const before = globals();
  await openBox();
  await label("Site name").fill(" ");
  await label("Link 2").fill("");
  await save();
  await box().getByText("Write a name.").waitFor();
  await box().getByText("Write what the menu calls it.").waitFor();
  await focused(() => document.activeElement?.closest("[data-field=name]"));
  await looksRight("without names");
  await label("Site name").fill("Other");
  await save();
  await focused(() => document.activeElement?.closest("[data-field='navigation.1']"));
  await page.keyboard.press("Escape");
  await closed(box());
  assert.deepEqual(globals(), before);
});

step("the summary shows it and publishing changes the whole site", async () => {
  await publishButton().click();
  await publishBox().getByText("Our story · Home").waitFor();
  await publishBox().getByText("Now: Loma Mountain Café", { exact: true }).waitFor();
  await confirmButton().click();
  await closed(publishBox());
  const html = await publicHtml();
  assert.match(html, /Loma Mountain Café/);
  assert.ok(html.indexOf("Our story") < html.indexOf(">Home"));
  assert.match(await (await fetch(`${site}/story`)).text(), /Monday to Saturday, 8 to 20 h/);
});

step("a link can lead outside the site", async () => {
  await openBox();
  await button("Add link").click();
  await page.getByRole("menuitem", { name: /Another site/ }).click();
  await focused(() => document.activeElement?.closest("[data-field='navigation.2']"));
  await page.keyboard.type("Shop");
  await label("Address").fill("/story");
  await save();
  await box()
    .getByText(/It cannot be a page of this site/)
    .waitFor();
  await looksRight("link outside the site");
  await label("Address").fill("shop.example");
  await saved(() => save());
  await closed(box());
  const { href } = globals().navigation[2];
  assert.equal(href, "https://shop.example/");
  await canvas().getByRole("link", { name: "Shop" }).waitFor();
  await publishButton().click();
  await publishBox().getByText("Our story · Home · Shop (https://shop.example/)").waitFor();
  await confirmButton().click();
  await closed(publishBox());
  assert.match(await publicHtml(), /<a href="https:\/\/shop\.example\/"/);
  await openBox();
  await button("Remove Shop from the menu").click();
  await saved(() => save());
  await closed(box());
});

step("what prevents publishing is fixed here", async () => {
  sql(`UPDATE site_state SET draft_rev = draft_rev + 1, draft_json = json_set(draft_json,
       '$.globals.name', '', '$.globals.navigation[1].label', '',
       '$.globals.navigation[2]', json('{"pageId":"pg_lost","label":"Lost"}'))`);
  await page.goto(`${site}/admin`);
  await publishButton().click();
  await publishBox()
    .getByRole("button", { name: /^Menu: link without a name/ })
    .waitFor();
  await looksRight("site problems");
  await publishBox()
    .getByRole("button", { name: /^Menu: Lost/ })
    .click();
  await focused(() => document.activeElement?.closest("[data-field='navigation.2']"));
  await box().getByText("It leads to a page that does not exist. Remove it.").waitFor();
  await button("Remove Lost from the menu").click();
  await label("Link 2").fill("Home");
  await label("Site name").fill("Loma Café");
  await saved(() => save());
  await closed(box());
  await publishButton().click();
  await confirmButton().waitFor();
  await page.keyboard.press("Escape");
  await closed(publishBox());
  assert.deepEqual([menu(), globals().name], [["Our story", "Home"], "Loma Café"]);
});

step("two people change it at once and each change is decided", async () => {
  const other = await open();
  await other.goto(`${site}/admin`);
  await openBox(other);
  await box(other).waitFor();
  await openBox();
  await label("Site name").fill("Loma");
  await saved(() => save());
  await closed(box());

  await label("Site name", other).fill("The Loma");
  await button("Move Home up", other).click();
  await save(other);
  await status("conflict", other);
  const conflict = other.getByRole("dialog", { name: "Someone saved another version" });
  await conflict.getByLabel("You changed the menu order").waitFor();
  await looksRight("menu conflict", other);
  // I keep their name and my order.
  await conflict.getByLabel("Site name").uncheck();
  await saved(() => conflict.getByRole("button", { name: "Continue" }).click(), other);
  assert.deepEqual([globals().name, menu()], ["Loma", ["Home", "Our story"]]);
  await other.close();
});

step("on mobile it is sorted with buttons", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await openBox();
  await box().waitFor();
  await looksRight("menu on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await button("Move Home down").click();
  await saved(() => save());
  await closed(box());
  assert.deepEqual(menu(), ["Our story", "Home"]);
  await focused(() => document.activeElement !== document.body);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
