// Links that leave the site, lines, colors and every text of the page, on Cronda.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, open, publishButton, reloaded, saved, sql, step } =
  panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const bar = (name) => panel.page.getByRole("toolbar", { name: `Format of ${name}` });
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const props = (id) => draft().pages[0].blocks.find((block) => block.id === id)?.props;
const pieceProps = (type) =>
  draft()
    .pages[0].blocks.find(({ type }) => type === "columns")
    .props.columns.flatMap(({ pieces }) => pieces)
    .find((piece) => piece.type === type)?.props;
const on = (block, name) => canvas().locator(`[data-cms-block=${block}] [data-cms-field="${name}"]`);
const inPiece = (name) => canvas().locator(`[data-cms-piece] [data-cms-field$=".${name}"]`);
const press = (key) => panel.page.keyboard.press(key);
/** The End key does not move the cursor on every system. */
async function toEnd() {
  await press("ControlOrMeta+a");
  await press("ArrowRight");
}
const type = (text) => panel.page.keyboard.type(text);
/** Saving loads the page again, which may happen halfway. */
function style(locator, name) {
  const read = () => locator.evaluate((element, name) => getComputedStyle(element)[name], name);
  return read().catch(read);
}

/** In the middle of the page: at the bottom, the bar of the open piece would be over it. */
async function touch(locator) {
  const center = () => locator.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  // Saving loads the page again, which may happen halfway.
  await center().catch(center);
  await locator.click();
}
async function add(name) {
  await settings().getByRole("button", { name: "Add to column 1" }).click();
  await panel.page.getByRole("menuitem", { name, exact: true }).click();
  await settings().getByRole("heading", { name, exact: true }).waitFor();
}
const back = () => settings().getByRole("button", { name: "Back to Columns" }).click();
const choose = (group, name) =>
  saved(() => settings().getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click());

step("Enter starts a line in a text, and ends a heading", async () => {
  await enter();
  await touch(on("blk_hero", "description"));
  await bar("Description").waitFor();
  await press("ControlOrMeta+a");
  await saved(async () => {
    await type("One");
    await press("Enter");
    await type("Two");
    await press("Shift+Enter");
    await press("Enter");
    await type("Three");
  });
  assert.equal(props("blk_hero").description, "One\nTwo\n\nThree");
  assert.equal(await field("Description").inputValue(), "One\nTwo\n\nThree");
  // The last line shows before writing in it.
  const height = () => on("blk_hero", "description").evaluate((element) => element.offsetHeight);
  const before = await height();
  await press("Enter");
  assert.ok((await height()) > before);
  await press("Backspace");
  assert.equal(await height(), before);
  await reloaded(() => press("Escape"));
  await bar("Description").waitFor({ state: "detached" });
  assert.equal(await height(), before, "it looks the same once it is not being written");

  await touch(on("blk_hero", "title"));
  await press("ControlOrMeta+a");
  await saved(async () => {
    await type("Jobs");
    await press("Shift+Enter");
    await type("on time");
  });
  assert.equal(props("blk_hero").title, "Jobs\non time");
  await press("Enter");
  await bar("Title").waitFor({ state: "detached" });
  assert.equal(await field("Title").inputValue(), "Jobs\non time");
});

step("some words can have a color, underline and strikethrough", async () => {
  await touch(on("blk_hero", "title"));
  await press("ControlOrMeta+a");
  await bar("Title").getByRole("button", { name: "Text color" }).click();
  await saved(() => panel.page.getByRole("menuitemradio", { name: "Highlighted" }).click());
  const tone = on("blk_hero", "title").locator("[data-tone=highlight]");
  assert.equal(await style(tone, "backgroundColor"), "rgb(255, 217, 46)");
  await saved(() => press("ControlOrMeta+u"));
  await bar("Title").getByRole("button", { name: "More options" }).click();
  // Menus float outside the regions of the page.
  await looksRight("text options", panel.page, ["region"]);
  assert.equal(
    await panel.page.getByRole("menuitemcheckbox", { name: "Underline" }).getAttribute("aria-checked"),
    "true",
  );
  await saved(() => panel.page.getByRole("menuitemcheckbox", { name: "Strikethrough" }).click());
  assert.deepEqual(props("blk_hero").title, {
    runs: [{ text: "Jobs\non time", underline: true, strike: true, color: "highlight" }],
  });
  await bar("Title").getByRole("button", { name: "More options" }).click();
  await saved(() => panel.page.getByRole("menuitem", { name: "Remove formatting" }).click());
  assert.equal(props("blk_hero").title, "Jobs\non time");
});

step("a text is aligned from its bar", async () => {
  await bar("Title").getByRole("button", { name: "Alignment" }).click();
  await saved(() => panel.page.getByRole("menuitemradio", { name: "Center" }).click());
  assert.equal(props("blk_hero").align, "center");
  assert.equal(await style(on("blk_hero", "title"), "textAlign"), "center");
  const { x, width } = await bar("Title").boundingBox();
  const canvasBox = await panel.page.locator("[data-canvas]").boundingBox();
  assert.ok(x >= canvasBox.x && x + width <= canvasBox.x + canvasBox.width, "the bar fits");
});

step("short texts are written on the page too, in a single line", async () => {
  await touch(on("blk_hero", "ctaLabel"));
  await bar("Main button").waitFor();
  assert.equal(await bar("Main button").getByRole("button", { name: "Bold" }).count(), 0);
  await press("ControlOrMeta+a");
  await press("ControlOrMeta+b");
  await saved(() => type("Talk to us"));
  assert.equal(props("blk_hero").ctaLabel, "Talk to us");
  await on("blk_hero", "ctaLabel").evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", " now \n or later ");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await panel.status("saved");
  assert.equal(await field("Main button").inputValue(), "Talk to usnow or later");
  await looksRight("short text");
  await press("ControlOrMeta+a");
  await saved(() => type("Talk to us"));
  await press("Enter");
  assert.ok(await field("Main button").evaluate((input) => input === document.activeElement));
  assert.equal(props("blk_hero").ctaLabel, "Talk to us");

  // Inside a list.
  await touch(on("blk_features", "items.1.title"));
  await bar("Title").waitFor();
  await press("ControlOrMeta+a");
  await saved(() => type("In order"));
  assert.equal(props("blk_features").items[1].title, "In order");
  await press("Escape");
  // One line for each thing: that is not a single text.
  await panel.page.goto(`${panel.site}/admin/pg_home/blk_start`);
  await touch(canvas().locator("[data-cms-block=blk_start] button"));
  await panel.page.waitForFunction(() => document.activeElement?.closest("[data-field=submitLabel]"));
  assert.equal(await panel.page.getByRole("toolbar").count(), 0, "a button of a form is edited in the panel");
});

step("a link can be a web address, a phone or an email", async () => {
  await panel.page.goto(`${panel.site}/admin/pg_home/blk_hero`);
  const link = field("Main button link");
  await saved(() => link.fill("wa.me/525512345678"));
  assert.equal(props("blk_hero").ctaHref, "https://wa.me/525512345678");
  assert.equal(await link.inputValue(), "wa.me/525512345678", "nothing moves while writing");
  await field("Second button").focus();
  assert.equal(await link.inputValue(), "https://wa.me/525512345678");
  const second = field("Second button link");
  await saved(() => second.fill("+52 (55) 1234-5678"));
  assert.equal(props("blk_hero").moreHref, "tel:+525512345678");
  await saved(() => second.fill("hello@cronda.example"));
  assert.equal(props("blk_hero").moreHref, "mailto:hello@cronda.example");
  await second.fill("javascript:alert(1)");
  await settings().getByText("a web address, an email or a phone.").waitFor();
  await looksRight("wrong link");
  await saved(() => second.fill("/pricing"));
});

step("a button chooses its size, color, icon and where it opens", async () => {
  await panel.page.getByRole("button", { name: "Add section after" }).click();
  await panel.page.getByRole("option", { name: /Columns/ }).click();
  await add("Button");
  await saved(async () => {
    await field("Text").fill("Write to us");
    await field("Link").fill("https://wa.me/525512345678");
  });
  await settings().getByRole("tab", { name: "Style" }).click();
  await choose("Size", "XL");
  const button = canvas().locator("[data-cms-piece] a");
  assert.equal(await style(button, "fontSize"), "24px");
  await settings().getByRole("combobox", { name: "Color of a solid one" }).click();
  await saved(() => panel.page.getByRole("option", { name: "Accent" }).click());
  assert.equal(await style(button, "backgroundColor"), "rgb(255, 154, 213)");
  await choose("Width", "The whole column");
  await settings().getByRole("combobox", { name: "Icon" }).click();
  await saved(() => panel.page.getByRole("option", { name: "Chat" }).click());
  await choose("It opens in", "A new tab");
  await canvas().locator("[data-cms-piece] a svg").waitFor();
  await looksRight("button");

  // Its text, without losing the icon.
  await touch(inPiece("label"));
  await bar("Text").waitFor();
  await saved(() => bar("Text").getByRole("button", { name: "Smaller" }).click());
  assert.equal(pieceProps("button").size, "large");
  await toEnd();
  await saved(() => type(" now"));
  assert.equal(pieceProps("button").label, "Write to us now");
  assert.equal(await canvas().locator("[data-cms-piece] a svg").count(), 1);
  await press("Escape");
  await settings().getByRole("tab", { name: "Content" }).click();
  await back();
});

step("a list and the questions are written on the page, spaces included", async () => {
  await add("List");
  await saved(async () => {
    await settings().getByRole("button", { name: "Add", exact: true }).click();
    await field("Text").fill("First");
  });
  await back();
  await add("Questions and answers");
  await saved(async () => {
    await settings().getByRole("button", { name: "Add", exact: true }).click();
    await field("Question").fill("Why");
    await field("Answer").fill("Because.");
  });
  await inPiece("items.0.text").getByText("First").waitFor();
  await inPiece("items.0.question").getByText("Why").waitFor();
  for (const [name, label] of [
    ["items.0.text", "Items 1, Text"],
    ["items.0.question", "Questions 1, Question"],
  ]) {
    // The bar of the piece that is open would be over the next one.
    await back();
    await touch(inPiece(name));
    await panel.page.getByRole("toolbar").waitFor();
    await toEnd();
    await saved(() => type(" one two"));
    assert.equal(await panel.page.getByRole("toolbar").count(), 1, label);
    await reloaded(() => press("Escape"));
  }
  assert.equal(pieceProps("list").items[0].text, "First one two");
  assert.equal(pieceProps("faq").items[0].question, "Why one two");
});

step("visitors get it", async () => {
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByText("Your site already shows it.").waitFor();
  const tab = await open();
  await tab.goto(panel.site);
  const button = tab.getByRole("link", { name: "Write to us now (opens in a new tab)" });
  assert.deepEqual(await button.evaluate((link) => [link.href, link.target, link.rel]), [
    "https://wa.me/525512345678",
    "_blank",
    "noopener",
  ]);
  assert.equal(
    await tab.getByText("Three").evaluate((text) => getComputedStyle(text).whiteSpaceCollapse),
    "preserve-breaks",
  );
  for (const width of [1280, 375]) {
    await tab.setViewportSize({ width, height: 800 });
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`);
    await looksRight(`public at ${width}`, tab);
  }
  await tab.close();
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
