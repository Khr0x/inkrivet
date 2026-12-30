// A visitor fills in the form on the site and it is read in the panel.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  browser,
  canvas,
  confirmButton,
  enter,
  errors,
  field,
  looksRight,
  open,
  page,
  publishButton,
  saved,
  site,
  sql,
  step,
} from "./panel.mjs";

const inbox = (tab = page) => tab.getByRole("dialog", { name: "Messages" });
const inboxButton = (tab = page) => tab.getByRole("button", { name: /^Messages/ });
const rows = () => inbox().locator("[data-message]");
const stored = () => sql("SELECT count(*) AS n FROM form_submissions").n;
const focused = (test, tab = page) => tab.waitForFunction(test);
const closed = (dialog) => dialog.waitFor({ state: "detached" });

/** Someone without a session, in their own browser. */
async function visitor(options) {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, ...options });
  context.setDefaultTimeout(5000);
  const tab = await context.newPage();
  tab.on("pageerror", (error) => errors.push(String(error)));
  await tab.goto(site);
  return tab;
}
async function fill(tab, { name = "Eva Luna", email = "eva@x.example", message = "I want two seats" } = {}) {
  await tab.getByLabel("Name").fill(name);
  await tab.getByLabel("Email").fill(email);
  await tab.getByLabel("Message").fill(message);
}
const send = (tab) => tab.getByRole("button", { name: "Send" }).click();
const thanks = (tab) => tab.getByText("See you at the tasting!").waitFor();

step("it is added like any section, and cannot be sent from the panel", async () => {
  await enter();
  await page.getByRole("button", { name: "Add section", exact: true }).click();
  await saved(() => page.getByRole("option", { name: /Contact form/ }).click());
  // The focus arrives once the library has closed: writing before would end up there.
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=title]"));
  await saved(() => field("Title").fill("Write to us"));
  await saved(() => field("Message once received").fill("See you at the tasting!"));
  await saved(() => field("Privacy notice").fill("We only use your details to reply to you."));
  await canvas().getByText("We only use your details").waitFor();
  const form = canvas().locator("form");
  assert.equal(await form.getAttribute("action"), null);
  assert.equal(await form.locator(":is(input, textarea, select):not([inert] *)").count(), 0);
  assert.equal(await form.locator("button").getAttribute("type"), "button");
  await looksRight("form in the panel");
  await publishButton().click();
  await confirmButton().click();
  await closed(page.getByRole("dialog", { name: "Publish changes" }));
});

step("a visitor sends it without leaving the page", async () => {
  const tab = await visitor();
  await looksRight("form on the site", tab);
  await fill(tab, { name: "" });
  await send(tab);
  await focused(() => document.activeElement?.autocomplete === "name", tab);
  assert.equal(stored(), 0, "the browser asks for what is missing");
  await fill(tab);
  await send(tab);
  await thanks(tab);
  await focused(() => document.activeElement?.hasAttribute("data-form-sent"), tab);
  assert.equal(await tab.locator("form").isVisible(), false);
  assert.equal(new URL(tab.url()).search, "");
  await looksRight("sent", tab);
  assert.equal(stored(), 1);
  await tab.context().close();
});

step("what only the server knows is pointed out in its field", async () => {
  const tab = await visitor();
  await fill(tab);
  await tab.getByLabel("Phone").fill("I have none");
  await send(tab);
  const message = () => document.querySelector("[type=tel]").validationMessage;
  await tab.waitForFunction(() => document.querySelector("[type=tel]").validationMessage);
  assert.match(await tab.evaluate(message), /7 to 15 digits/);
  await tab.getByLabel("Phone").fill("961 123 4567");
  await send(tab);
  await thanks(tab);
  assert.equal(stored(), 2);
  await tab.context().close();
});

step("if the answer is lost, retrying does not store it twice", async () => {
  const tab = await visitor();
  let lost = 0;
  await tab.route("**/api/forms/*", async (route) => {
    if (lost++) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await fill(tab, { name: "Mario", message: "Do you open on Mondays?" });
  await send(tab);
  await tab.getByRole("alert").getByText("You are offline").waitFor();
  assert.equal(await tab.getByLabel("Message").inputValue(), "Do you open on Mondays?");
  await looksRight("offline", tab);
  await send(tab);
  await thanks(tab);
  assert.equal(stored(), 3);
  await tab.context().close();
});

step("it works without JavaScript", async () => {
  const tab = await visitor({ javaScriptEnabled: false });
  await fill(tab, { name: "Rosa", message: "Hello\nI am Rosa" });
  await send(tab);
  await thanks(tab);
  assert.match(tab.url(), /\?sent=blk_/);
  assert.equal(await tab.locator("form").isVisible(), false);
  assert.equal(stored(), 4);
  await tab.context().close();
});

step("messages are read in the panel, with a notice of the new ones", async () => {
  const asked = [];
  const note = (r) => r.url().includes("/submissions") && asked.push(r.url().split("/v1/")[1]);
  page.on("request", note);
  await page.reload();
  await inboxButton().getByText("4").waitFor();
  page.off("request", note);
  assert.deepEqual([...new Set(asked)], ["submissions/unread"], "the notice does not fetch the messages");
  await inboxButton().click();
  await rows().first().waitFor();
  assert.equal(await rows().count(), 4);
  await looksRight("messages");
  await rows().first().click();
  await inbox().getByText("I am Rosa").waitFor();
  assert.equal(await rows().first().getAttribute("aria-expanded"), "true");
  const reply = await inbox().getByRole("link", { name: "Reply" }).getAttribute("href");
  assert.equal(decodeURIComponent(reply), "mailto:eva@x.example");
  await looksRight("an open message");
  await inbox().getByRole("button", { name: "Mark as unread" }).click();
  await inbox().getByRole("button", { name: "Mark as read" }).click();
  await inbox().getByRole("button", { name: "Mark as unread" }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-message] [data-slot=badge]").length === 3);
});

step("deleting asks for confirmation and really deletes", async () => {
  const confirm = page.getByRole("alertdialog");
  await inbox().getByRole("button", { name: "Delete" }).click();
  await looksRight("confirm deletion");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await closed(confirm);
  assert.equal(stored(), 4);
  await inbox().getByRole("button", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await closed(confirm);
  await page.waitForFunction(() => document.querySelectorAll("[data-message]").length === 3);
  await focused(() => document.activeElement?.hasAttribute("data-message"));
  assert.equal(stored(), 3);
  await page.keyboard.press("Escape");
  await closed(inbox());
  await focused(() => /^\s*Messages/.test(document.activeElement?.textContent));
  await inboxButton().getByText("3").waitFor();
});

step("the retention period only deletes what is past it, and warns first", async () => {
  sql("UPDATE form_submissions SET created_at = datetime('now', '-40 days') WHERE id IN (1, 2)");
  await inboxButton().click();
  const period = inbox().getByRole("combobox", { name: "Keep messages" });
  const choose = async (name) => {
    await period.click();
    await page.getByRole("option", { name, exact: true }).click();
  };
  const days = () => sql("SELECT retention_days AS days FROM form_settings")?.days;
  await period.getByText("Forever").waitFor();
  // None is three months old: there is nothing to confirm.
  await choose("3 months");
  await inbox().getByText("After that time they are deleted automatically").waitFor();
  assert.deepEqual([days(), stored()], [90, 3]);

  const confirm = page.getByRole("alertdialog", { name: "Delete 2 messages now?" });
  await choose("30 days");
  await confirm.waitFor();
  await looksRight("confirm the period");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await closed(confirm);
  await focused(() => document.activeElement?.id === "retention");
  await period.getByText("3 months").waitFor();
  assert.deepEqual([days(), stored()], [90, 3], "cancelling changes nothing");

  await choose("30 days");
  await confirm.getByRole("button", { name: "Delete and save" }).click();
  await closed(confirm);
  await period.getByText("30 days").waitFor();
  await page.waitForFunction(() => document.querySelectorAll("[data-message]").length === 1);
  assert.deepEqual([days(), stored()], [30, 1]);
  await looksRight("messages with a retention period");

  await choose("Forever");
  await inbox().getByText("They are only deleted if someone does it.").waitFor();
  assert.equal(days(), null);
  await page.keyboard.press("Escape");
  await closed(inbox());
  await inboxButton().getByText("1").waitFor();
});

step("on mobile they are read too", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await inboxButton().click();
  await rows().first().click();
  await inbox().getByRole("link", { name: "Reply" }).waitFor();
  await looksRight("messages on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
});

step("if the session expires while reading them, it asks to sign in", async () => {
  sql("UPDATE sessions SET expires_at = 1");
  await inbox().getByRole("button", { name: "Mark as unread" }).click();
  await page.getByRole("dialog", { name: "Your session expired" }).waitFor();
  await closed(inbox());
});

step("a publisher sees the period without being able to change it", async () => {
  await page.context().clearCookies();
  const tab = await open();
  await tab.setViewportSize({ width: 1280, height: 860 });
  await enter(tab, "sol@loma.example", "publisher");
  await inboxButton(tab).click();
  await inbox(tab).getByText("Messages are kept until someone deletes them.").waitFor();
  assert.equal(await inbox(tab).getByRole("combobox").count(), 0);
  await tab.close();
});

step("an editor does not see the messages", async () => {
  await page.context().clearCookies();
  const tab = await open();
  await tab.setViewportSize({ width: 1280, height: 860 });
  await enter(tab, "leo@loma.example", "editor");
  await tab.getByRole("button", { name: "Name, menu and footer" }).waitFor();
  assert.equal(await inboxButton(tab).count(), 0);
  await tab.close();
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
