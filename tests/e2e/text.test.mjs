// Texts are written on the page itself, with a format bar over them.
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
  step,
  stored,
} from "./panel.mjs";

const TITLE = "From the mountains to your cup.";
const bar = (name = "Title") => page.getByRole("toolbar", { name: `Format of ${name}` });
const button = (name) => bar().getByRole("button", { name });
const title = () => canvas().locator("[data-cms-block=blk_intro] [data-cms-field=title]");
const markup = () => title().evaluate((element) => element.innerHTML);
const pressed = (name) => button(name).getAttribute("aria-pressed");
const heading = (name) => page.getByRole("heading", { name, level: 1 });
/** Selects that part of the title, like dragging over it. */
const choose = (words) =>
  title().evaluate((element, words) => {
    const view = element.ownerDocument;
    const texts = view.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const at = texts.currentNode.data.indexOf(words);
      if (at < 0) continue;
      view.getSelection().setBaseAndExtent(texts.currentNode, at, texts.currentNode, at + words.length);
      return;
    }
    throw new Error(`"${words}" is not in a single stretch`);
  }, words);
const selected = () => page.evaluate(() => String(frames[0].getSelection()));
/** Whether what is typed goes to the title on the page. */
const writing = () =>
  page.evaluate(
    () =>
      document.activeElement === document.querySelector("iframe") && frames[0].document.activeElement.isContentEditable,
  );
async function shown(html) {
  let now;
  for (let i = 0; i < 40; i++) {
    now = await markup();
    if (now === html) return;
    await page.waitForTimeout(25);
  }
  assert.equal(now, html);
}

step("touching a text shows its bar over it", async () => {
  await enter();
  assert.equal(await page.getByRole("toolbar").count(), 0);
  await title().click();
  await bar().waitFor();
  assert.ok(await writing());
  const [over, text] = [await bar().boundingBox(), await title().boundingBox()];
  assert.ok(over.y + over.height < text.y, "it does not cover the text");
  assert.ok(Math.abs(over.x - text.x) < 12);
  await looksRight("format bar");
});

step("it is written on the page, and the panel follows", async () => {
  await choose("cup.");
  await page.keyboard.press("ArrowRight");
  await saved(() => page.keyboard.type(" Always & <b>fresh</b>"));
  assert.equal(stored().hero.title, `${TITLE} Always & <b>fresh</b>`);
  assert.equal(await field("Title").inputValue(), `${TITLE} Always & <b>fresh</b>`);
  assert.equal(await markup(), `${TITLE} Always &amp; &lt;b&gt;fresh&lt;/b&gt;`);
  assert.ok(await writing(), "saving does not interrupt");
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  await shown(TITLE);
  assert.equal(stored().hero.title, TITLE);
  assert.ok(await writing(), "neither does undoing");
});

step("bold and italics go to what is selected", async () => {
  await choose("mountains");
  await saved(() => button("Bold").click());
  assert.equal(await markup(), "From the <strong>mountains</strong> to your cup.");
  assert.equal(await selected(), "mountains", "it stays selected");
  assert.ok(await writing());
  assert.equal(await pressed("Bold"), "true");
  await saved(() => page.keyboard.press("ControlOrMeta+i"));
  assert.equal(await markup(), "From the <strong><em>mountains</em></strong> to your cup.");
  await saved(() => page.keyboard.press("ControlOrMeta+b"));
  assert.deepEqual(stored().hero.title, {
    runs: [{ text: "From the " }, { text: "mountains", italic: true }, { text: " to your cup." }],
  });
  await saved(() => page.keyboard.type("hills"));
  assert.equal(await markup(), "From the <em>hills</em> to your cup.");
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  await looksRight("with format");
});

step("without a selection, the whole text", async () => {
  await title().click();
  await saved(() => button("Bold").click());
  assert.equal(
    await markup(),
    "<strong>From the </strong><strong><em>mountains</em></strong><strong> to your cup.</strong>",
  );
  await saved(() => button("Bold").click());
  assert.equal(await markup(), "From the <em>mountains</em> to your cup.");
});

step("the panel keeps the format of what is not rewritten", async () => {
  await saved(() => field("Title").fill("From the high mountains to your cup."));
  await bar().waitFor({ state: "detached" });
  assert.deepEqual(stored().hero.title.runs[1], { text: "mountains", italic: true });
  // The page is requested again as soon as nobody writes on it.
  await title().getByText("From the high").waitFor();
  await saved(() => field("Title").fill("From the mountains to your cup."));
});

step("links are written in the bar, and checked", async () => {
  await title().click();
  await choose("your cup");
  await button("Link").click();
  const address = bar().getByRole("combobox", { name: "Link address" });
  await address.fill("javascript:alert(1)");
  await page.keyboard.press("Enter");
  await bar().getByRole("alert").waitFor();
  await looksRight("wrong link");
  await address.fill("loma.example/cup");
  await saved(() => page.keyboard.press("Enter"));
  await shown('From the <em>mountains</em> to <a href="https://loma.example/cup">your cup</a>.');
  assert.ok(await writing());
  assert.equal(await selected(), "your cup");

  // With the cursor inside, the whole link.
  await canvas().getByRole("link", { name: "your cup" }).click();
  assert.equal(new URL(page.url()).pathname, "/admin/pg_home/blk_intro", "it is not followed");
  await button("Link").click();
  assert.equal(await address.inputValue(), "https://loma.example/cup");
  await address.fill("#coffees");
  await saved(() => bar().getByRole("button", { name: "Apply link" }).click());
  await shown('From the <em>mountains</em> to <a href="#coffees">your cup</a>.');
});

step("the heading level changes the tag", async () => {
  await button("H1, heading level").click();
  await page.getByRole("menuitemradio").nth(2).waitFor();
  assert.deepEqual(await page.getByRole("menuitemradio").allInnerTexts(), ["Heading 1", "Heading 2", "Heading 3"]);
  await saved(() => page.getByRole("menuitemradio", { name: "Heading 2" }).click());
  await button("H2, heading level").waitFor();
  assert.equal(await title().evaluate((element) => element.localName), "h2");
  assert.equal(stored().hero.title.level, 2);
  await page.waitForFunction(() => frames[0].document.activeElement?.localName === "h2");
});

step("publishing explains the format, and visitors get it", async () => {
  await publishButton().click();
  await confirmButton().waitFor();
  const summary = await page.getByRole("dialog", { name: "Publish changes" }).innerText();
  assert.match(summary, /\(heading 2; “mountains” in italic; “your cup” as a link to #coffees\)/);
  await confirmButton().click();
  await page.getByText("Your site already shows it.").waitFor();
  const html = await publicHtml();
  assert.match(html, /<h2 [^>]*>From the <em>mountains<\/em> to <a href="#coffees">your cup<\/a>\.<\/h2>/);
  assert.doesNotMatch(html, /contenteditable|data-cms-/);
});

step("a text with a link that leads nowhere is not published", async () => {
  await page.getByRole("link", { name: /Products/ }).click();
  await heading("Products").waitFor();
  await saved(() => field("Anchor").fill("beans"));
  await publishButton().click();
  await page.getByRole("button", { name: /Hero: Title/ }).waitFor();
  // The main button of the section leads there too.
  await page.getByText("It leads to a page or section that does not exist or is hidden.").first().waitFor();
  assert.equal(await confirmButton().count(), 0);
  await page.getByRole("button", { name: /Hero: Title/ }).click();
  await heading("Hero").waitFor();
});

step("all the format is removed at once", async () => {
  await title().click();
  await page.keyboard.press("ControlOrMeta+a");
  await button("More options").click();
  await saved(() => page.getByRole("menuitem", { name: "Remove formatting" }).click());
  assert.deepEqual(stored().hero.title, { level: 2, runs: [{ text: TITLE }] });
  await button("H2, heading level").click();
  await saved(() => page.getByRole("menuitemradio", { name: "Heading 1" }).click());
  assert.equal(stored().hero.title, TITLE, "stored like it always was");
});

step("only words are pasted, and the keyboard leads back to the panel", async () => {
  await title().evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/html", "<b>Pasted</b>");
    data.setData("text/plain", "Pasted");
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  assert.doesNotMatch(await markup(), /<b>/);
  await page.keyboard.press("Enter");
  await bar().waitFor({ state: "detached" });
  assert.equal(await field("Title").evaluate((input) => input === document.activeElement), true);
  assert.equal(await title().getAttribute("contenteditable"), null);
});

step("another text takes over, and one without levels does not offer them", async () => {
  await canvas().locator("[data-cms-field=description]").first().click();
  await bar("Description").waitFor();
  assert.equal(await bar("Description").getByRole("button", { name: "heading level" }).count(), 0);
  await title().click();
  await bar().waitFor();
  assert.equal(await canvas().locator("[contenteditable]").count(), 1);
  // Zooming goes on writing; pressing the background does not.
  await page.getByRole("button", { name: "Zoom in" }).click();
  assert.ok(await bar().isVisible());
  await page.getByRole("button", { name: "Fit to the canvas" }).click();
  await looksRight("fitted again");
  const { x, y } = await page.locator("[data-canvas]").boundingBox();
  await page.mouse.click(x + 8, y + 300);
  await bar().waitFor({ state: "detached" });
});

step("on mobile it is edited in the panel", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await title().click();
  await field("Title").waitFor();
  assert.equal(await page.getByRole("toolbar").count(), 0);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
