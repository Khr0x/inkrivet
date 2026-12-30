// The questions of a form are prepared in the panel.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  browser,
  canvas,
  confirmButton,
  enter,
  errors,
  looksRight,
  page,
  publishButton,
  saved,
  site,
  sql,
  step,
} from "./panel.mjs";

const cards = () => page.locator("[data-field=questions] [data-item]");
const question = (n) => cards().nth(n).getByLabel("Question", { exact: true });
const labels = () =>
  cards()
    .getByLabel("Question", { exact: true })
    .evaluateAll((all) => all.map(({ value }) => value));
const add = () => page.getByRole("button", { name: "Add question" }).click();
const within = (n, name) => cards().nth(n).getByRole("button", { name });
const closed = (dialog) => dialog.waitFor({ state: "detached" });
const draft = () =>
  JSON.parse(sql("SELECT draft_json FROM site_state").draft_json).pages[0].blocks.at(-1).props.questions;
async function answerWith(n, kind) {
  await cards().nth(n).getByRole("combobox", { name: "Type of answer" }).click();
  await page.getByRole("option", { name: kind }).click();
}
async function publish() {
  await publishButton().click();
  await confirmButton().click();
  await closed(page.getByRole("dialog", { name: "Publish changes" }));
}
async function visitor() {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 } });
  context.setDefaultTimeout(5000);
  const tab = await context.newPage();
  tab.on("pageerror", (error) => errors.push(String(error)));
  await tab.goto(site);
  return tab;
}

step("a new section brings questions to start with", async () => {
  await enter();
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await saved(() => page.getByRole("option", { name: /Contact form/ }).click());
  await saved(() => page.getByLabel("Title", { exact: true }).fill("Book your tasting"));
  assert.deepEqual(await labels(), ["Name", "Email", "Phone", "Message"]);
  await publish();
});

let early;
step("one with options is added", async () => {
  // Someone already had the page open.
  early = await visitor();
  await add();
  await page.waitForFunction(() => document.activeElement?.closest("[data-item]")?.ariaLabel === "5 of 5");
  await saved(() => page.keyboard.type("Which day will you come?"));
  await saved(() => answerWith(4, "One of several options"));
  await cards().nth(4).getByText("Write at least one").waitFor();
  await looksRight("question without options");

  await publishButton().click();
  const dialog = page.getByRole("dialog", { name: "Publish changes" });
  await dialog.getByText("Questions 5, Options").waitFor();
  await page.keyboard.press("Escape");
  await closed(dialog);

  await cards().nth(4).getByLabel("Options").click();
  await saved(() => page.keyboard.type("Saturday\n\nSunday  late\nSaturday"));
  assert.equal(
    await cards().nth(4).getByLabel("Options").inputValue(),
    "Saturday\n\nSunday  late\nSaturday",
    "is not rewritten while typing",
  );
  await saved(() => cards().nth(4).getByLabel("Required").click());
  const { id, ...rest } = draft()[4];
  assert.match(id, /^q_/);
  assert.deepEqual(rest, {
    kind: "choice",
    label: "Which day will you come?",
    required: true,
    options: ["Saturday", "Sunday  late"],
  });
  await canvas().getByLabel("Which day will you come?").locator("option").nth(2).waitFor({ state: "attached" });
});

step("they are sorted and removed, and it can be undone", async () => {
  await saved(() => within(4, "Move up").click());
  await page.waitForFunction(() => document.activeElement?.closest("[data-item]")?.ariaLabel === "4 of 5");
  await saved(() => within(2, "Remove").click());
  assert.deepEqual(await labels(), ["Name", "Email", "Which day will you come?", "Message"]);
  await saved(() => page.getByRole("button", { name: "Undo", exact: true }).click());
  assert.deepEqual(await labels(), ["Name", "Email", "Phone", "Which day will you come?", "Message"]);
  await saved(() => page.getByRole("button", { name: "Redo", exact: true }).click());
  await saved(() => question(1).fill("Your email"));
  await looksRight("questions");
});

step("warns if there will be no way to reply", async () => {
  const warning = page.getByText("Without an email or a phone number you will not be able to reply.");
  assert.equal(await warning.count(), 0);
  await saved(() => answerWith(1, "Short text"));
  await warning.waitFor();
  await saved(() => answerWith(1, "Email"));
  await closed(warning);
});

step("publishing shows what changes, and the site asks the new questions", async () => {
  await publishButton().click();
  await page
    .getByText(/Now: .*Your email \(Email; required\) · Which day will you come\? \(Saturday, Sunday/)
    .waitFor();
  await confirmButton().click();
  await closed(page.getByRole("dialog", { name: "Publish changes" }));

  const tab = await visitor();
  assert.equal(await tab.getByLabel("Phone").count(), 0);
  await tab.getByLabel("Name").fill("Eva Luna");
  await tab.getByLabel("Your email").fill("eva@x.example");
  await tab.getByLabel("Which day will you come?").selectOption({ index: 2 });
  await tab.getByLabel("Message").fill("There are two of us");
  await looksRight("form with options", tab);
  await tab.getByRole("button", { name: "Send" }).click();
  await tab.getByText("Thank you. We received your message.").waitFor();
  await tab.context().close();
  const { answers_json } = sql("SELECT answers_json FROM form_submissions");
  assert.deepEqual(
    JSON.parse(answers_json).map(({ label, value }) => [label, value]),
    [
      ["Name", "Eva Luna"],
      ["Your email", "eva@x.example"],
      ["Which day will you come?", "Sunday  late"],
      ["Message", "There are two of us"],
    ],
  );
});

step("whoever had the page open finds out that the form changed", async () => {
  const fill = async () => {
    await early.getByLabel("Name").fill("Mario");
    await early.getByLabel("Email").fill("mario@x.example");
    await early.getByLabel("Message").fill("Any seats left?");
    await early.getByRole("button", { name: "Send" }).click();
    await early.getByRole("alert").getByText("The form has changed.").waitFor();
    assert.equal(await early.getByLabel("Message").inputValue(), "Any seats left?");
  };
  await fill();
  // Now the only difference is one more required question.
  await early.reload();
  await add();
  await saved(() => question(4).fill("How many people?"));
  await saved(() => cards().nth(4).getByLabel("Required").click());
  await publish();
  await early.getByLabel("Your email").waitFor();
  await early.getByLabel("Which day will you come?").selectOption("Saturday");
  await fill();
  assert.equal(sql("SELECT count(*) AS n FROM form_submissions").n, 1);
  await early.context().close();
});

step("on mobile they are edited too", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  // Touching the form on the page leads to its questions.
  await canvas().getByText("Which day will you come?").scrollIntoViewIfNeeded();
  await canvas().getByText("Which day will you come?").click({ force: true });
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=questions]"));
  await looksRight("questions on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
});

step("a form older than the questions shows and can be completed", async () => {
  await page.setViewportSize({ width: 1280, height: 860 });
  sql(`UPDATE site_state SET draft_rev = draft_rev + 1,
       draft_json = json_remove(draft_json, '$.pages[0].blocks[#-1].props.questions')`);
  assert.equal(draft(), undefined);
  await page.goto(`${site}/admin`);
  await canvas().getByRole("heading", { name: "Book your tasting" }).click();
  assert.equal(await cards().count(), 0);
  await add();
  await saved(() => question(0).fill("What is your name?"));
  await canvas().getByText("What is your name?").waitFor();
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
