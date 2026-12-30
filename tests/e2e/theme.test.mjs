// How the whole site looks, chosen in the panel, on Cronda, which has more to choose.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, looksRight, open, publishButton, saved, sql, status, step } = panel;

const settings = (tab = panel.page) => tab.getByRole("region", { name: "Site style" });
const entry = (tab = panel.page) => tab.getByRole("button", { name: "Site style" });
const choose = (label, name, tab) =>
  settings(tab).getByRole("radiogroup", { name: label }).getByRole("radio", { name }).click();
const chosen = (label) => settings().getByRole("radiogroup", { name: label }).getByRole("radio", { checked: true });
async function chooseFont(name) {
  await settings().getByRole("combobox", { name: "Font" }).click();
  await panel.page.getByRole("option", { name }).click();
}
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const look = (root) =>
  root.locator("html").evaluate(({ dataset: { palette, font, buttons } }) => [palette, font, buttons]);
const background = (locator) => locator.evaluate((element) => getComputedStyle(element).backgroundColor);
const FOREST = "rgb(10, 107, 78)";

step("what is chosen shows on the page right away and is saved", async () => {
  await enter();
  await entry().click();
  await settings().getByRole("heading", { name: "Site style" }).waitFor();
  assert.ok(
    await settings()
      .getByRole("heading")
      .evaluate((title) => title === document.activeElement),
  );
  assert.equal(await chosen("Colors").textContent(), "Cobalt");
  assert.equal(await chosen("Buttons").textContent(), "Square");
  await looksRight("site style");

  // Nothing is saved while the server does not answer, and the page already changed.
  const { page } = panel;
  await canvas().locator("header").waitFor();
  let answer;
  const held = new Promise((resolve) => (answer = resolve));
  await page.route("**/draft", async (route) => {
    if (route.request().method() === "PUT") await held;
    await route.continue();
  });
  await choose("Colors", "Forest");
  await page.waitForTimeout(50);
  assert.equal(await background(canvas().locator("header")), FOREST);
  assert.equal(draft().style, undefined);
  answer();
  await status("saved");
  await page.unroute("**/draft");
  assert.deepEqual(draft().style, { palette: "forest" });

  await saved(() => choose("Buttons", "Pill"));
  await saved(() => chooseFont("With serifs"));
  assert.deepEqual(draft().style, { palette: "forest", buttons: "pill", font: "serif" });
  await canvas().locator("header").waitFor();
  assert.deepEqual(await look(canvas()), ["forest", "serif", "pill"]);
  assert.match(
    await canvas()
      .locator("h1")
      .first()
      .evaluate((title) => getComputedStyle(title).fontFamily),
    /^"?Fraunces/,
  );
});

step("it is undone without leaving, and going back to the first option leaves no trace", async () => {
  await saved(() => panel.page.getByRole("button", { name: "Undo" }).click());
  await settings().waitFor();
  assert.deepEqual(draft().style, { palette: "forest", buttons: "pill" });
  await saved(() => choose("Buttons", "Square"));
  await saved(() => choose("Colors", "Cobalt"));
  assert.equal("style" in draft(), false);
  await saved(() => choose("Colors", "Forest"));
});

step("visitors see it once published, also where there is no page", async () => {
  const html = async (path) => (await fetch(panel.site + path)).text();
  assert.match(await html("/"), /<html[^>]* data-palette="cobalt"/);
  await publishButton().click();
  const review = panel.page.getByRole("dialog");
  await review.getByRole("heading", { name: "Whole site" }).waitFor();
  assert.match(await review.textContent(), /Colors.*Cobalt.*Forest/);
  await looksRight("publishing a style");
  await confirmButton().click();
  await review.waitFor({ state: "detached" });
  assert.match(await html("/"), /<html[^>]* data-palette="forest"[^>]* data-font="wide"[^>]* data-buttons="square"/);
  assert.match(await html("/nothing-here"), /<html[^>]* data-palette="forest"/);
});

step("two people choosing colors decide which one stays", async () => {
  const other = await open();
  await other.goto(`${panel.site}/admin`);
  await entry(other).click();
  await saved(() => choose("Colors", "Violet", other), other);
  await choose("Colors", "Ember");
  const dialog = panel.page.getByRole("dialog", { name: "Someone saved another version" });
  await dialog.waitFor();
  assert.match(await dialog.textContent(), /Colors.*Ember.*Violet/);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await status("saved");
  assert.deepEqual(draft().style, { palette: "ember" });
  await other.close();
});

step("an option the site no longer has is found from the publishing panel", async () => {
  sql(`UPDATE site_state SET draft_json = json_set(draft_json, '$.style.palette', 'gone')`);
  await panel.page.goto(`${panel.site}/admin`);
  await panel.page.getByRole("heading", { name: "Hero" }).waitFor();
  await publishButton().click();
  await panel.page.getByRole("button", { name: /Colors.*Choose one of the options/ }).click();
  await settings().getByRole("heading").waitFor();
  await saved(() => choose("Colors", "Violet"));
  await settings().getByRole("button", { name: "Close" }).click();
  await panel.page.getByRole("heading", { name: "Hero" }).waitFor();
});

step("on a phone the page stays in sight", async () => {
  const { page } = panel;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await entry().click();
  await settings().waitFor();
  await saved(() => choose("Colors", "Ember"));
  const [form, sheet] = [await settings().boundingBox(), await page.locator("[data-canvas]").boundingBox()];
  assert.ok(sheet.height > 250 && sheet.y + sheet.height <= form.y + 1, JSON.stringify({ form, sheet }));
  await looksRight("site style on a phone");
  await page.getByRole("button", { name: "Back to the page" }).click();
  await settings().waitFor({ state: "detached" });
  await page.setViewportSize({ width: 1280, height: 860 });
});

test("every combination is easy to read and fits", async () => {
  const tab = await open();
  await tab.goto(panel.site);
  const { palettes, fonts } = await tab.evaluate(() => {
    const css = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]).map(({ cssText }) => cssText);
    const values = (name) => [
      ...new Set(
        css
          .join()
          .matchAll(new RegExp(`data-${name}="?(\\w+)`, "g"))
          .map((m) => m[1]),
      ),
    ];
    return { palettes: ["cobalt", ...values("palette")], fonts: ["wide", ...values("font")] };
  });
  assert.equal(palettes.length, 4);
  assert.equal(fonts.length, 4);
  for (const palette of palettes) {
    for (const ground of ["cobalt", "ink", "pink", "yellow", "mist", "white"]) {
      await tab.evaluate(
        ([palette, ground]) => {
          document.documentElement.dataset.palette = palette;
          for (const { dataset } of document.querySelectorAll(".ground")) dataset.background = ground;
        },
        [palette, ground],
      );
      await looksRight(`${palette} on ${ground}`, tab);
    }
  }
  for (const width of [1280, 768, 360]) {
    await tab.setViewportSize({ width, height: 800 });
    for (const font of fonts) {
      const extra = await tab.evaluate(async (font) => {
        document.documentElement.dataset.font = font;
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        await document.fonts.ready;
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      }, font);
      assert.ok(extra <= 0, `${font} at ${width}: ${extra} px wider`);
    }
  }
  await tab.close();
});

test("there were no errors in the browser", () => assert.deepEqual(errors, []));
