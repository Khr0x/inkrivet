// What is designed on the page itself, on Cronda: header and footer, sizes of texts and spaces.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, looksRight, open, publishButton, reloaded, saved, sql, status, step } =
  panel;

const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const propsOf = (id) => draft().pages[0].blocks.find((block) => block.id === id).props;
const region = (name) => panel.page.getByRole("region", { name });
const slider = (name) => panel.page.getByRole("slider", { name, exact: true }).first();
async function style(locator, name) {
  const read = () => locator.evaluate((element, name) => getComputedStyle(element)[name], name);
  // After saving, the page is loaded again and may leave halfway.
  return read().catch(() => read());
}
const pixels = async (locator, name) => Number.parseFloat(await style(locator, name));
const header = () => canvas().locator("body > header");
const footer = () => canvas().locator("body > footer");
const undo = () => saved(() => panel.page.getByRole("button", { name: "Undo" }).click());

/** Picks up a handle and moves it, without letting it go. */
async function pull(handle, x, y) {
  const { mouse } = panel.page;
  // It follows what it measures a moment later: it is picked up once it stays still.
  let [before, box] = [undefined, await handle.boundingBox()];
  while (box.x !== before?.x || box.y !== before?.y) {
    await panel.page.waitForTimeout(50);
    [before, box] = [box, await handle.boundingBox()];
  }
  const [left, top] = [box.x + box.width / 2, box.y + box.height / 2];
  await mouse.move(left, top);
  await mouse.down();
  await mouse.move(left + x, top + y, { steps: 6 });
}

step("the header opens from the page, and what is chosen shows right away", async () => {
  await enter();
  const { page } = panel;
  await header().click({ position: { x: 300, y: 8 } });
  await region("Header").getByRole("heading", { name: "Header" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Header" }).getAttribute("aria-current"), "true");
  await looksRight("header");

  await saved(() => region("Header").getByRole("radio", { name: "Centered" }).click());
  assert.equal(await style(header(), "flexDirection"), "column");
  await region("Header").getByRole("combobox", { name: "Background" }).click();
  await saved(() => page.getByRole("option", { name: "Bright" }).click());
  assert.equal(await style(header(), "backgroundColor"), "rgb(255, 217, 46)");
  await saved(() => region("Header").getByRole("radio", { name: "Sticky" }).click());
  assert.equal(await style(header(), "position"), "sticky");
  assert.deepEqual(draft().style, { headerLayout: "center", headerBackground: "yellow", headerScroll: "stays" });
});

step("its name and its menu are one press away", async () => {
  await region("Header").getByRole("button", { name: "Edit the name and the menu" }).click();
  const dialog = panel.page.getByRole("dialog", { name: "Name, menu and footer" });
  assert.ok(await dialog.getByLabel("Site name").evaluate((input) => input === document.activeElement));
  await panel.page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
});

step("the footer opens from the list, and its space is dragged", async () => {
  await panel.page.getByRole("link", { name: "Footer" }).click();
  await region("Footer").getByRole("heading", { name: "Footer" }).waitFor();
  await saved(() => region("Footer").getByRole("radio", { name: "Shown" }).click());
  await footer().getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Pricing" }).waitFor();
  const before = await pixels(footer(), "paddingTop");
  await pull(slider("Padding top"), 0, 22);
  assert.ok((await pixels(footer(), "paddingTop")) > before);
  assert.equal(draft().style.footerAbove, undefined);
  await saved(() => panel.page.mouse.up());
  assert.equal(draft().style.footerAbove, "large");
  await looksRight("footer");
  await undo();
  await region("Footer").waitFor();
  assert.equal(draft().style.footerAbove, undefined);
});

step("a text is made larger from its corner, without leaving it", async () => {
  const { page } = panel;
  await page.getByRole("link", { name: /^Hero/ }).click();
  const title = canvas().locator("h1");
  await title.click();
  const usual = await pixels(title, "fontSize");
  await pull(slider("Title size"), -110, -40);
  assert.ok((await pixels(title, "fontSize")) < usual);
  await page.keyboard.press("Escape");
  assert.equal(await pixels(title, "fontSize"), usual);
  await page.mouse.up();
  assert.equal(propsOf("blk_hero").titleSize, undefined);

  await pull(slider("Title size"), 45, 10);
  await saved(() => page.mouse.up());
  assert.equal(propsOf("blk_hero").titleSize, "large");
  assert.ok((await pixels(title, "fontSize")) > usual);
  // The cursor stays in the text.
  assert.equal(await title.evaluate((element) => element === document.activeElement), true);

  const larger = page.getByRole("button", { name: "Larger" });
  await saved(() => larger.click());
  assert.equal(propsOf("blk_hero").titleSize, "huge");
  assert.equal(await larger.getAttribute("aria-disabled"), "true");
  await saved(() => page.getByRole("button", { name: "Smaller" }).click());
  await saved(() => page.keyboard.type("!"));
  assert.match(JSON.stringify(propsOf("blk_hero").title), /!/);
  await looksRight("a text with its size");
  // It is not loaded again until the text is left.
  await reloaded(() => page.keyboard.press("Escape"));
});

step("the space of a section is dragged, moved with the arrows, or chosen in its form", async () => {
  const { page } = panel;
  const hero = canvas().locator("[data-cms-block=blk_hero]");
  const usual = await pixels(hero, "paddingTop");
  await pull(slider("Padding top"), 0, 60);
  await page.getByText(/^Padding top: XL \(\d+ px\)$/).waitFor();
  await saved(() => page.mouse.up());
  assert.equal(propsOf("blk_hero").above, "huge");
  assert.ok((await pixels(hero, "paddingTop")) > usual * 2);

  await slider("Padding top").focus();
  await saved(() => page.keyboard.press("ArrowDown"));
  assert.equal(propsOf("blk_hero").above, "large");
  assert.match(await slider("Padding top").getAttribute("aria-valuetext"), /^LG \(\d+ px\)$/);
  // The page was loaded again meanwhile, and the focus is still there.
  await page.waitForTimeout(400);
  await saved(() => page.keyboard.press("ArrowDown"));
  assert.equal(propsOf("blk_hero").above, "normal");

  await page.getByRole("tab", { name: "Style" }).click();
  const sides = region("Section settings").getByRole("radiogroup", { name: "Padding left and right" });
  await saved(() => sides.getByRole("radio", { name: "LG" }).click());
  assert.equal(propsOf("blk_hero").sides, "large");
  await looksRight("spaces of a section");
});

step("a handle keeps the focus, and the page its place, however long it takes to load again", async () => {
  const { page } = panel;
  let release;
  const released = new Promise((resolve) => (release = resolve));
  // Its styles and images, and not the page itself, which has already replaced the previous one.
  const slow = async (route) => {
    const request = route.request();
    if (request.frame() !== page.mainFrame() && !request.isNavigationRequest()) await released;
    // By then it may have been loaded once more, without waiting for this one.
    await route.continue().catch(() => {});
  };
  await page.route("**/*", slow);
  const handle = slider("Padding top");
  await handle.focus();
  const place = await page.evaluate(() => document.querySelector("iframe").contentWindow.scrollY);
  assert.ok(place > 0);
  await saved(() => page.keyboard.press("ArrowUp"));
  await page.waitForFunction(() => document.querySelector("iframe").contentDocument.readyState !== "complete");
  await saved(() => page.keyboard.press("ArrowUp"));
  assert.equal(propsOf("blk_hero").above, "huge");
  assert.ok(await handle.evaluate((element) => element === document.activeElement));
  release();
  await page.waitForFunction((place) => {
    const { contentDocument, contentWindow } = document.querySelector("iframe");
    return contentDocument.readyState === "complete" && contentWindow.scrollY === place;
  }, place);
  await page.unroute("**/*", slow);
  assert.ok(await handle.evaluate((element) => element === document.activeElement));
});

step("something inside a column has its own space and size", async () => {
  const { page } = panel;
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await page.getByRole("option", { name: /^Columns/ }).click();
  await region("Section settings").getByRole("button", { name: "Add to column 1" }).click();
  await saved(() => page.getByRole("menuitem", { name: "Card" }).click());
  const text = () => canvas().locator("[data-cms-piece] article");
  await text().waitFor();
  const inner = slider("Padding");
  await inner.waitFor();
  await inner.focus();
  await saved(() => page.keyboard.press("ArrowUp"));
  const block = draft().pages[0].blocks.at(-1);
  assert.equal(block.props.columns[0].pieces[0].props.inner, "large");
  // Dragging what belongs to the section does not touch what is inside.
  await slider("Padding top").focus();
  await saved(() => page.keyboard.press("ArrowUp"));
  assert.equal(draft().pages[0].blocks.at(-1).props.above, "large");
  await looksRight("space inside a card");
  await saved(() =>
    page.getByRole("group", { name: "Section Columns" }).getByRole("button", { name: "Remove" }).click(),
  );
});

step("visitors see it once published", async () => {
  await publishButton().click();
  const review = panel.page.getByRole("dialog");
  await review.getByRole("heading", { name: "Whole site" }).waitFor();
  assert.match(await review.textContent(), /Header, background.*Main.*Bright/);
  await confirmButton().click();
  await review.waitFor({ state: "detached" });
  const html = await panel.publicHtml();
  const [top] = html.match(/<header[^>]*>/);
  assert.match(top, / data-layout="center"/);
  assert.match(top, / data-background="yellow"/);
  assert.match(html, /<footer[^>]* data-menu="shown"/);
  assert.doesNotMatch(html, /data-header|data-cms/);
});

step("on a phone the header stays in sight above its options", async () => {
  const { page } = panel;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Back to the page" }).click();
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await page.getByRole("link", { name: "Header" }).click();
  await region("Header").waitFor();
  await saved(() => region("Header").getByRole("radio", { name: "Apart" }).click());
  assert.equal(await page.getByRole("slider").count(), 0);
  await looksRight("header on a phone");
  await page.setViewportSize({ width: 1280, height: 860 });
});

test("every size fits, on a phone too", async () => {
  const tab = await open();
  await tab.goto(panel.site);
  const values = await tab.evaluate(() => {
    const css = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .map(({ cssText }) => cssText)
      .join();
    const found = {};
    for (const [, name, value] of css.matchAll(/\[data-([\w-]+)="?([\w-]+)"?\]/g)) {
      found[name] ??= new Set();
      found[name].add(value);
    }
    return Object.fromEntries(Object.entries(found).map(([name, all]) => [name, [...all]]));
  });
  for (const width of [1440, 768, 360]) {
    await tab.setViewportSize({ width, height: 800 });
    for (const name of ["title-size", "description-size", "size", "sides", "space", "layout", "menu", "name"]) {
      assert.ok(values[name]?.length, name);
      for (const value of values[name]) {
        const extra = await tab.evaluate(
          ([attribute, value]) => {
            const all = [...document.querySelectorAll(`[${attribute}]`)];
            const before = all.map((element) => element.getAttribute(attribute));
            for (const element of all) element.setAttribute(attribute, value);
            const { scrollWidth, clientWidth } = document.documentElement;
            for (const [i, element] of all.entries()) element.setAttribute(attribute, before[i]);
            return scrollWidth - clientWidth;
          },
          [`data-${name}`, value],
        );
        assert.ok(extra <= 0, `${name} ${value} at ${width}: ${extra} px wider`);
      }
    }
  }
  await tab.setViewportSize({ width: 1280, height: 860 });
  for (const menu of ["filled", "bold"]) {
    for (const ground of ["cobalt", "ink", "pink", "yellow", "mist", "white"]) {
      await tab.evaluate(
        ([menu, ground]) => {
          Object.assign(document.querySelector("header").dataset, { menu, background: ground });
        },
        [menu, ground],
      );
      await looksRight(`${menu} menu on ${ground}`, tab);
    }
  }
  await tab.close();
});

test("there were no errors in the browser", async () => {
  await status("saved");
  assert.deepEqual(errors, []);
});
