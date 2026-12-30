// Columns and what goes inside them, on Cronda, which has every piece.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { publish, sites } from "../../scripts/local-site.mjs";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, publishButton, reloaded, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const inColumn = (n) => settings().getByRole("list", { name: `Inside column ${n}` });
const back = () => settings().getByRole("button", { name: "Back to Columns" });
const tools = () => panel.page.getByRole("group", { name: /^This / });
const border = (n = 1) => panel.page.getByRole("separator", { name: `Width of column ${n}` });
const section = () => canvas().locator("[data-cms-block]", { has: panel.page.locator("[data-cms-column]") });

const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const props = () => draft().pages[0].blocks.find(({ type }) => type === "columns").props;
/** `["heading text", "card"]` */
const inside = () => props().columns.map(({ pieces }) => pieces.map(({ type }) => type).join(" "));
const spans = () => props().columns.map(({ span }) => span);
/** What the page shows, which may be ahead of what is stored. */
const shown = () =>
  section()
    .evaluate((block) => [...block.querySelectorAll("[data-cms-column]")].map(({ children }) => children.length).join())
    // It is being loaded again.
    .catch(() => "");
async function shows(expected, message) {
  for (let i = 0; i < 60 && (await shown()) !== expected; i++) await panel.page.waitForTimeout(25);
  assert.equal(await shown(), expected, message);
}

async function add(column, piece) {
  await settings()
    .getByRole("button", { name: `Add to column ${column}` })
    .click();
  await panel.page.getByRole("menuitem", { name: piece, exact: true }).click();
}

const settled = (change) => reloaded(() => saved(change));

/** Halfway through, `during` looks at it. */
async function drag(from, to, during) {
  const { mouse } = panel.page;
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await mouse.move(to.x, to.y, { steps: 4 });
  await during?.();
  await mouse.up();
}
/** The middle of something, and the edges, in the window. */
async function at(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2, top: y, bottom: y + height, left: x, right: x + width };
}

step("a section of columns is filled from the panel", async () => {
  await enter();
  await panel.page.getByRole("button", { name: "Add section after" }).click();
  await panel.page.getByRole("option", { name: /Columns/ }).click();
  await settings().getByRole("heading", { name: "Columns" }).waitFor();
  await settings().getByText("Add something to a column to be able to publish.").waitFor();
  await looksRight("empty columns");

  await add(1, "Heading");
  assert.ok(await field("Heading").evaluate((input) => input === input.ownerDocument.activeElement));
  await panel.page.keyboard.type("Built from pieces");
  await back().click();
  assert.equal(await settings().getByText("Add something to a column").count(), 0);
  await add(1, "Text");
  await panel.page.keyboard.type("Put together in the panel.");
  await back().click();
  await add(2, "Card");
  await panel.page.keyboard.type("A card");
  await back().click();
  await saved(async () => {
    await add(2, "Button");
    await panel.page.keyboard.type("Start now");
    await field("Link").fill("/pricing");
  });
  assert.deepEqual(inside(), ["heading text", "card button"]);
  assert.deepEqual(spans(), [6, 6]);
  await looksRight("inside a column");
  await back().click();
  assert.equal(await inColumn(1).getByRole("listitem").count(), 2);
  await looksRight("full columns");
});

step("a text is written on the page itself, and its look has a tab of its own", async () => {
  await canvas().getByText("Put together in the panel.").click();
  await settings().getByRole("heading", { name: "Text" }).waitFor();
  const bar = panel.page.getByRole("toolbar", { name: "Format of Text" });
  await bar.waitFor();
  await saved(async () => {
    await panel.page.keyboard.press("End");
    await panel.page.keyboard.type(" Really.");
    await bar.getByRole("button", { name: "Bold" }).click();
  });
  assert.deepEqual(props().columns[0].pieces[1].props.text, {
    runs: [{ text: "Put together in the panel. Really.", bold: true }],
  });
  // Undoing what was written keeps writing there.
  await saved(() => panel.page.keyboard.press("ControlOrMeta+z"));
  assert.equal(props().columns[0].pieces[1].props.text, "Put together in the panel. Really.");
  await bar.waitFor();
  await panel.page.keyboard.press("Escape");

  await settings().getByRole("tab", { name: "Style" }).click();
  await settled(() => settings().getByRole("radio", { name: "LG", exact: true }).click());
  assert.equal(props().columns[0].pieces[1].props.size, "large");
  await settings().getByRole("tab", { name: "Content" }).click();
});

step("a piece is dragged to another column, and undoing brings it back", async () => {
  const heading = canvas().getByRole("heading", { name: "Built from pieces" });
  const card = canvas().getByRole("heading", { name: "A card" });
  const [from, to] = [await at(heading), await at(card)];
  const line = panel.page.locator("[data-drop]");
  await settled(() => drag(from, { x: to.x, y: to.top - 4 }, () => line.waitFor()));
  assert.deepEqual(inside(), ["text", "heading card button"]);
  await shows("1,3", "right away on the page");
  // Letting go does not start writing.
  await settings().getByRole("heading", { name: "Heading" }).waitFor();
  assert.equal(await panel.page.getByRole("toolbar", { name: /^Format/ }).count(), 0);
  await settled(() => panel.page.keyboard.press("ControlOrMeta+z"));
  assert.deepEqual(inside(), ["heading text", "card button"]);
  await shows("2,2", "undone on the page");
  await settled(() => panel.page.keyboard.press("ControlOrMeta+Shift+z"));
  assert.deepEqual(inside(), ["text", "heading card button"]);
});

step("Escape, or letting go far away, leaves it where it was", async () => {
  await tools().waitFor();
  const grip = await at(tools().getByRole("button", { name: /^Drag/ }));
  const text = await at(canvas().getByText("Put together in the panel."));
  await drag(grip, { x: text.x, y: text.y }, async () => {
    await panel.page.locator("[data-drop]").waitFor();
    await panel.page.keyboard.press("Escape");
  });
  await drag(grip, { x: 700, y: 90 }, async () => assert.equal(await panel.page.locator("[data-drop]").count(), 0));
  await panel.page.waitForTimeout(1000);
  assert.deepEqual(inside(), ["text", "heading card button"]);
});

step("with the handle, and also with the arrows", async () => {
  const grip = tools().getByRole("button", { name: /^Drag/ });
  const text = await at(canvas().getByText("Put together in the panel."));
  await settled(async () => drag(await at(grip), { x: text.x, y: text.bottom + 4 }));
  assert.deepEqual(inside(), ["text heading", "card button"]);
  await grip.focus();
  await settled(() => panel.page.keyboard.press("ArrowDown"));
  assert.deepEqual(inside(), ["text", "heading card button"], "on to the next column");
  await panel.page.getByRole("status").getByText("Heading, column 2, position 1 of 3").waitFor({ state: "attached" });
  assert.ok(await grip.evaluate((button) => button === button.ownerDocument.activeElement), "it keeps the focus");
  await settled(async () => {
    await panel.page.keyboard.press("ArrowUp");
    await panel.page.keyboard.press("ArrowUp");
  });
  assert.deepEqual(inside(), ["heading text", "card button"]);
});

step("a border is dragged, always to a width that fits", async () => {
  const start = await at(border());
  const row = await section().evaluate((block) => {
    const [first, last] = block.querySelectorAll("[data-cms-column]");
    return last.getBoundingClientRect().right - first.getBoundingClientRect().left;
  });
  const scale = await panel.page
    .locator("iframe")
    .evaluate((frame) => frame.getBoundingClientRect().width / frame.offsetWidth);
  const part = (row * scale) / 12;
  await settled(() =>
    drag(start, { x: start.x + part * 2.2, y: start.y }, async () => {
      await panel.page.getByText("67% · 33%").waitFor();
      const widths = await section().evaluate((block) =>
        [...block.querySelectorAll("[data-cms-column]")].map((column) => column.getBoundingClientRect().width),
      );
      assert.ok(widths[0] > widths[1] * 1.9, `it follows the pointer: ${widths}`);
    }),
  );
  assert.deepEqual(spans(), [8, 4]);
  await settled(() => drag({ x: start.x + part * 2, y: start.y }, { x: start.x + part * 8, y: start.y }));
  assert.deepEqual(spans(), [10, 2], "the other one never disappears");
  await border().focus();
  await settled(async () => {
    for (let i = 0; i < 3; i++) await panel.page.keyboard.press("ArrowLeft");
  });
  assert.deepEqual(spans(), [7, 5]);
  assert.equal(await border().getAttribute("aria-valuenow"), "58");
});

step("copies, hides and removes, with a way back", async () => {
  await canvas().getByRole("heading", { name: "A card" }).click();
  await settings().getByRole("heading", { name: "Card" }).waitFor();
  await saved(() => tools().getByRole("button", { name: "Duplicate" }).click());
  assert.deepEqual(inside(), ["heading text", "card card button"]);
  const ids = props().columns[1].pieces.map(({ id }) => id);
  assert.equal(new Set(ids).size, 3);
  assert.ok(panel.page.url().endsWith(ids[1]), "the copy is open");

  await saved(() => tools().getByRole("button", { name: "Hide" }).click());
  await settings().getByText("It is hidden").waitFor();
  await shows("2,2", "hidden on the page");
  await saved(() => settings().getByRole("button", { name: "Show", exact: true }).click());
  await shows("2,3", "back on the page");

  await tools().waitFor();
  await saved(() => tools().getByRole("button", { name: "Remove" }).click());
  assert.deepEqual(inside(), ["heading text", "card button"]);
  // Back in the section, with the focus on its name.
  assert.ok(
    await settings()
      .getByRole("heading", { name: "Columns" })
      .evaluate((h) => h === h.ownerDocument.activeElement),
  );
  const undo = panel.page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" });
  await saved(() => undo.click());
  assert.deepEqual(inside(), ["heading text", "card card button"]);
  assert.ok(panel.page.url().endsWith(ids[1]), "what came back is open");
  await back().click();
  await inColumn(2).getByRole("button", { name: "Actions for Card, A card" }).last().click();
  await saved(() => panel.page.getByRole("menuitem", { name: "Remove" }).click());
  assert.deepEqual(inside(), ["heading text", "card button"]);
});

step("another arrangement loses nothing", async () => {
  const arrange = (name) => saved(() => settings().getByRole("radio", { name }).click());
  await arrange("Four equal");
  assert.deepEqual(
    [spans(), inside()],
    [
      [3, 3, 3, 3],
      ["heading text", "card button", "", ""],
    ],
  );
  assert.equal(await border(3).count(), 1);
  await arrange("One column");
  assert.deepEqual([spans(), inside()], [[12], ["heading text card button"]]);
  assert.equal(await border().count(), 0);
  await saved(() => panel.page.keyboard.press("ControlOrMeta+z"));
  await saved(() => panel.page.keyboard.press("ControlOrMeta+z"));
  assert.deepEqual(
    [spans(), inside()],
    [
      [7, 5],
      ["heading text", "card button"],
    ],
  );
  // On a phone they are one below the other, and there are no widths to change.
  await panel.page.getByRole("radio", { name: "Phone" }).click();
  await border().waitFor({ state: "detached" });
  await panel.page.getByRole("radio", { name: "Desktop" }).click();
  await border().waitFor();
});

step("what is missing is found from the publishing dialog", async () => {
  await saved(() => add(1, "List"));
  await back().click();
  await publishButton().click();
  await panel.page
    .getByRole("dialog")
    .getByRole("button", { name: /Columns: Columns 1, List, Items/ })
    .click();
  await settings().getByRole("heading", { name: "List" }).waitFor();
  await saved(async () => {
    await settings().getByRole("button", { name: /^Add/ }).click();
    await panel.page.keyboard.type("Every piece");
  });
  await tools().waitFor();
  await saved(() => tools().getByRole("button", { name: "Hide" }).click());
});

step("published, it reads well on any screen and without what is hidden", async () => {
  await publishButton().click();
  await confirmButton().click();
  await panel.page.getByText("Published", { exact: true }).first().waitFor();
  const html = await panel.publicHtml();
  assert.ok(html.includes("Built from pieces") && !html.includes("Every piece") && !html.includes("data-cms"));
  const tab = await panel.open();
  const tops = () =>
    tab.evaluate(() => [...document.querySelectorAll(".column")].map((column) => column.getBoundingClientRect().top));
  for (const [width, together] of [
    [1280, true],
    [768, true],
    [320, false],
  ]) {
    await tab.setViewportSize({ width, height: 800 });
    await tab.goto(panel.site);
    const [first, second] = await tops();
    assert.equal(first === second, together, `${width}`);
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} overflows`);
    await looksRight(`public at ${width}`, tab);
  }
  await tab.close();
});

step("on a phone the panel also edits them", async () => {
  await panel.page.setViewportSize({ width: 390, height: 800 });
  await settings().getByRole("button", { name: "Back to Columns" }).click();
  await inColumn(1)
    .getByRole("button", { name: /^Heading/ })
    .click();
  await saved(() => field("Heading").fill("From a phone"));
  assert.equal(props().columns[0].pieces[0].props.text, "From a phone");
  await looksRight("a piece on a phone");
  assert.ok(await panel.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await panel.page.setViewportSize({ width: 1280, height: 860 });
  assert.deepEqual(errors, []);
});

test("every look of every piece can be read over every background", async () => {
  const { blocks } = JSON.parse(await readFile(sites.cronda.manifest, "utf8"));
  const { fields } = blocks.find(({ type }) => type === "columns");
  const samples = {
    heading: { text: "A heading" },
    text: { text: { runs: [{ text: "Some words, " }, { text: "and a link", link: "/pricing" }] } },
    image: { imageId: "img_run", alt: "A run", caption: "A caption" },
    button: { label: "Go", href: "/pricing" },
    list: { items: [{ text: "One" }, { text: "Two" }] },
    card: { title: "A card", text: "Its words", label: "More", href: "/pricing" },
    video: { url: "https://vimeo.com/76979871", title: "The video", imageId: "img_run", caption: "A caption" },
    gallery: { images: ["One", "Two", "Three"].map((alt) => ({ imageId: "img_run", alt })) },
    faq: {
      items: [
        {
          question: "Is this the first question?",
          answer: { runs: [{ text: "Yes, " }, { text: "see", link: "/pricing" }] },
        },
        { question: "And this one?", answer: "It is the second." },
      ],
    },
    testimonial: { quote: "It just works.", name: "Ana Ruiz", role: "Operations", imageId: "img_run" },
    separator: {},
  };
  let n = 0;
  // One of each kind per option, so that every option appears.
  const pieces = fields.columns.rule.pieces.flatMap(({ type, fields }) => {
    const looks = Object.entries(fields).filter(([, { rule }]) => rule.style);
    const most = Math.max(...looks.map(([, { rule }]) => rule.options.length));
    return Array.from({ length: most }, (_, i) => ({
      id: `pc_${++n}`,
      type,
      visible: true,
      props: {
        ...samples[type],
        ...Object.fromEntries(looks.map(([name, { rule }]) => [name, rule.options[i % rule.options.length].value])),
      },
    }));
  });
  const columns = [0, 1, 2, 3].map((i) => ({
    id: `col_${i}`,
    span: [2, 3, 3, 4][i],
    pieces: pieces.filter((_, j) => j % 4 === i),
  }));
  const looks = Object.entries(fields).filter(([, { rule }]) => rule.style);
  const next = draft();
  next.pages[0].blocks = fields.background.rule.options.map((_, i) => ({
    id: `blk_${i}`,
    type: "columns",
    version: 1,
    visible: true,
    props: {
      anchor: "",
      columns,
      ...Object.fromEntries(looks.map(([name, { rule }]) => [name, rule.options[i % rule.options.length].value])),
    },
  }));
  sql(`UPDATE site_state SET draft_rev = draft_rev + 1, draft_json = '${JSON.stringify(next).replaceAll("'", "''")}'`);
  await publish(panel.env);
  const tab = await panel.open();
  for (const width of [1280, 700, 320]) {
    await tab.setViewportSize({ width, height: 800 });
    await tab.goto(panel.site);
    await tab.evaluate(async () => {
      for (const image of document.images) image.loading = "eager";
      await Promise.all([...document.images].map((image) => image.decode()));
    });
    // Without a hero there is no <h1>, and the pieces are not in the order of a real page.
    await looksRight(`all the looks at ${width}`, tab, ["page-has-heading-one", "heading-order"]);
    const wide = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `${width} overflows by ${wide}`);
  }
  await tab.close();
});
