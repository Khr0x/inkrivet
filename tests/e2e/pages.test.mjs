// Adding, renaming and removing pages, with their link in the menu.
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
  publishButton,
  saved,
  site,
  sql,
  status,
  step,
} from "./panel.mjs";

const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const menu = () => draft().globals.navigation.map(({ label }) => label);
const paths = () => draft().pages.map(({ path }) => path);
const list = (tab = page) => tab.getByRole("list", { name: "Pages" });
const link = (name, tab = page) => list(tab).getByRole("link", { name });
const addPage = (tab = page) => tab.getByRole("button", { name: "Add page", exact: true });
const dialog = (name, tab = page) => tab.getByRole("dialog", { name });
const adding = (tab = page) => dialog("Add page", tab);
const settings = (tab = page) => dialog("Name and address", tab);
const inField = (box, label) => box.getByLabel(label, { exact: true });
const closed = (box) => box.waitFor({ state: "detached" });
const siteMenu = (tab = page) => canvas(tab).getByRole("navigation", { name: "Main" });
async function choose(name, option, tab = page) {
  await list(tab)
    .getByRole("button", { name: `Actions for the page ${name}` })
    .click();
  await tab.getByRole("menuitem", { name: option }).click();
}
const visit = async (path) => {
  const reply = await fetch(site + path, { redirect: "manual" });
  return { status: reply.status, location: reply.headers.get("location"), html: await reply.text() };
};
async function publish() {
  await publishButton().click();
  await confirmButton().click();
  await dialog("Publish changes").waitFor({ state: "detached" });
}

step("a new page starts blank, linked in the menu", async () => {
  await enter();
  await addPage().click();
  await adding().waitFor();
  await looksRight("add page");
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=name]"));
  await page.keyboard.type("Café Tastings");
  assert.equal(await inField(adding(), "Address").inputValue(), "/cafe-tastings");
  await inField(adding(), "Address").fill("Tastings");
  await inField(adding(), "Name").focus();
  assert.equal(await inField(adding(), "Address").inputValue(), "/tastings");
  await saved(() => page.keyboard.press("Enter"));
  await closed(adding());

  assert.deepEqual(
    [paths(), menu()],
    [
      ["/", "/tastings"],
      ["Home", "Café Tastings"],
    ],
  );
  assert.match(new URL(page.url()).pathname, /^\/admin\/pg_[a-z0-9]{12}$/);
  await link("Café Tastings").and(page.locator("[aria-current]")).waitFor();
  await siteMenu().getByRole("link", { name: "Café Tastings" }).waitFor();
  await page.getByText("This page is not published yet.").waitFor();
  assert.equal(await page.getByRole("link", { name: "View the public site" }).count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent.includes("Add the first section"));
  await looksRight("blank page");
  assert.equal((await visit("/tastings")).status, 404, "nothing shows until published");
});

step("a section is added to it, and the summary says what visitors will see", async () => {
  await page.keyboard.press("Enter");
  await saved(() => page.getByRole("option", { name: /Products/ }).click());
  await saved(() => field("Title").fill("Saturday tastings"));
  await canvas().getByText("Saturday tastings").waitFor();
  await publishButton().click();
  const summary = dialog("Publish changes");
  await summary.getByText("Home · Café Tastings").waitFor();
  await summary.getByText("New").first().waitFor();
  await looksRight("summary with a new page");
  assert.doesNotMatch(await summary.innerText(), /pageId|pg_|[{}]/);
  // What it lacks does not hold back the rest: it can wait.
  await saved(() => summary.getByRole("button", { name: "Leave as a draft: Café Tastings" }).click());
  await summary.getByText(/there is nothing new to publish/).waitFor();
  await page.keyboard.press("Escape");
  await closed(summary);
  await status("saved");
  assert.equal(draft().pages[1].hidden, true);
  assert.equal(await page.getByText(", not published").count(), 0);
  await page.getByText("It is a draft: your visitors cannot see it.").waitFor();
  await saved(() => page.getByRole("button", { name: "Show on the site" }).click());
  await page.getByText(", not published").waitFor();
  assert.equal(draft().pages[1].hidden, undefined);
});

step("copying a page copies its sections with another identity", async () => {
  await choose("Home", "Duplicate");
  await inField(adding(), "Name").fill("Summer");
  await adding().getByRole("combobox").getByText("A copy of “Home”").waitFor();
  await adding().getByLabel("Put a link in the menu").uncheck();
  await saved(() => adding().getByRole("button", { name: "Add page" }).click());
  await closed(adding());
  const [home, , summer] = draft().pages;
  assert.deepEqual([summer.path, summer.seo.title, menu()], ["/summer", "Summer", ["Home", "Café Tastings"]]);
  assert.deepEqual(
    summer.blocks.map(({ props }) => props),
    home.blocks.map(({ props }) => props),
  );
  assert.ok(summer.blocks.every(({ id }) => !home.blocks.some((block) => block.id === id)));
  await canvas().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
});

step("a new page shows even if it is saved before it finishes loading", async () => {
  let first = true;
  await page.route("**/_cms/preview/**", async (route) => {
    // The first response is from before saving it and arrives later.
    const reply = await route.fetch();
    if (first) await status("saved").then(() => page.waitForTimeout(300));
    first = false;
    await route.fulfill({ response: reply });
  });
  await choose("Home", "Duplicate");
  await inField(adding(), "Name").fill("Slow");
  await adding().getByLabel("Put a link in the menu").uncheck();
  await saved(() => adding().getByRole("button", { name: "Add page" }).click());
  await canvas().getByRole("heading", { name: "From the mountains to your cup." }).waitFor();
  // A response may still be on its way.
  await page.unrouteAll({ behavior: "wait" });
  await saved(() => choose("Slow", "Remove"));
});

step("an address that does not work is explained and not saved", async () => {
  const before = draft();
  await addPage().click();
  await page.keyboard.press("Enter");
  await adding().getByText("Write a name.").waitFor();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=name]"));
  await looksRight("page without a name");
  await inField(adding(), "Name").fill("Summer");
  assert.equal(await inField(adding(), "Address").inputValue(), "/summer-2", "does not clash with the existing one");
  for (const [path, message] of [
    ["/summer", "Another page already uses that address."],
    ["/admin/x", "The system uses that address."],
  ]) {
    await inField(adding(), "Address").fill(path);
    await adding().getByText(message).waitFor();
    await inField(adding(), "Address").press("Enter");
    await adding().waitFor();
  }
  await page.keyboard.press("Escape");
  await closed(adding());
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Add page");
  assert.deepEqual(draft(), before);
});

step("once published, changing its name and address keeps the links", async () => {
  // A button on the home page leads to the page.
  await link("Home").click();
  await saved(() => field("Link").fill("/tastings"));
  await saved(() => choose("Summer", "Remove"));
  await link("Café Tastings").click();
  await field("Title").waitFor();
  // The bare minimum so the section can be published.
  sql(
    `UPDATE site_state SET draft_rev = draft_rev + 1, draft_json = json_set(draft_json, '$.pages[1].blocks', json('[]'))`,
  );
  await page.reload();
  await page.getByText("Add the first section").waitFor();
  await publish();
  assert.equal((await visit("/tastings")).status, 200);
  assert.match((await visit("/")).html, /href="\/tastings"[^>]*>\s*Café Tastings/);
  await page.getByRole("link", { name: "View the public site" }).waitFor();

  await choose("Café Tastings", "Name and address");
  await settings().waitFor();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=label]"));
  await looksRight("page settings");
  await inField(settings(), "Name in the menu").fill("Cuppings");
  assert.equal(await inField(settings(), "Title").inputValue(), "Cuppings", "they had the same name");
  assert.equal(
    await settings()
      .getByText(/will reach the new address/)
      .count(),
    0,
  );
  await inField(settings(), "Address").fill("/events/cuppings");
  await settings().getByLabel("Whoever uses /tastings will reach the new address").waitFor();
  await looksRight("settings with a redirect");
  await saved(() => settings().getByRole("button", { name: "Save" }).click());
  await closed(settings());
  const doc = draft();
  assert.deepEqual(doc.redirects, [{ from: "/tastings", pageId: doc.pages[1].id }]);
  assert.equal(doc.pages[0].blocks[0].props.ctaHref, "/events/cuppings");
  assert.deepEqual([menu(), doc.pages[1].seo.title], [["Home", "Cuppings"], "Cuppings"]);

  // A single step: undoing brings everything back, and redoing puts it in place again.
  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  assert.deepEqual([paths()[1], draft().redirects, menu()[1]], ["/tastings", [], "Café Tastings"]);
  await saved(() => page.keyboard.press("ControlOrMeta+Shift+z"));

  await publishButton().click();
  await dialog("Publish changes").getByText("/tastings leads to /events/cuppings").waitFor();
  await confirmButton().click();
  await closed(dialog("Publish changes"));
  assert.deepEqual(await visit("/tastings").then(({ status, location }) => [status, location]), [
    301,
    "/events/cuppings",
  ]);
  assert.equal((await visit("/events/cuppings")).status, 200);
});

step("an address nobody knew leaves no trace", async () => {
  await addPage().click();
  await inField(adding(), "Name").fill("Trial");
  await saved(() => adding().getByRole("button", { name: "Add page" }).click());
  await closed(adding());
  await choose("Trial", "Name and address");
  await inField(settings(), "Address").fill("/rehearsal");
  assert.equal(
    await settings()
      .getByText(/will reach the new address/)
      .count(),
    0,
  );
  await settings().getByLabel("It has a link in the menu").uncheck();
  await saved(() => settings().getByRole("button", { name: "Save" }).click());
  await closed(settings());
  assert.deepEqual([paths().at(-1), draft().redirects.length, menu()], ["/rehearsal", 1, ["Home", "Cuppings"]]);
  await saved(() => choose("Trial", "Remove"));
});

step("removing a page warns about the links that led to it", async () => {
  await link("Cuppings").click();
  await saved(() => choose("Cuppings", "Remove"));
  await page.getByText("One button or link leads to it.").waitFor({ timeout: 1500 });
  assert.deepEqual([paths(), menu(), draft().redirects], [["/"], ["Home"], []]);
  assert.equal(new URL(page.url()).pathname, "/admin");
  await page.waitForFunction(() => document.activeElement !== document.body);
  await publishButton().click();
  const problem = dialog("Publish changes").getByRole("button", { name: /Hero: Link/ });
  await problem.getByText("It leads to a page or section that does not exist or is hidden.").waitFor();
  await looksRight("broken link");
  await problem.click();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=ctaHref]"));

  await saved(() => page.keyboard.press("ControlOrMeta+z"));
  assert.deepEqual(
    [paths(), menu()],
    [
      ["/", "/events/cuppings"],
      ["Home", "Cuppings"],
    ],
  );
  await link("Cuppings").and(page.locator("[aria-current]")).waitFor();
});

step("the home page cannot be removed nor change its address", async () => {
  await list().getByRole("button", { name: "Actions for the page Home" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).waitFor();
  assert.equal(await page.getByRole("menuitem", { name: "Remove" }).count(), 0);
  await page.getByRole("menuitem", { name: "Name and address" }).click();
  assert.equal(await inField(settings(), "Address").getAttribute("readonly"), "");
  await looksRight("home page settings");
  await page.keyboard.press("Escape");
  await closed(settings());
});

step("what a page lacks is fixed from the summary", async () => {
  const id = draft().pages[1].id;
  sql(
    `UPDATE site_state SET draft_rev = draft_rev + 1, draft_json = json_set(draft_json, '$.pages[1].seo.title', '', '$.pages[1].path', '/')`,
  );
  await page.goto(`${site}/admin`);
  await publishButton().click();
  const summary = dialog("Publish changes");
  await summary.getByRole("button", { name: /Cuppings: Address/ }).waitFor();
  await summary.getByRole("button", { name: /Cuppings: Title/ }).click();
  await settings().waitFor();
  await page.waitForFunction(() => document.activeElement?.closest("[data-field=title]"));
  await page.keyboard.press("Escape");
  await closed(settings());
  sql(
    `UPDATE site_state SET draft_rev = draft_rev + 1, draft_json = json_set(draft_json, '$.pages[1].seo.title', 'Cuppings', '$.pages[1].path', '/events/cuppings')`,
  );
  await page.goto(`${site}/admin/${id}`);
  await page.getByText("Add the first section").waitFor();
});

step("two people create pages at once and both are kept", async () => {
  const other = await open();
  await other.goto(`${site}/admin`);
  await addPage(other).waitFor();
  const create = async (tab, name) => {
    await addPage(tab).click();
    await inField(adding(tab), "Name").fill(name);
    await adding(tab).getByRole("button", { name: "Add page" }).click();
    await closed(adding(tab));
  };
  await saved(() => create(page, "Story"));
  await create(other, "Contact");
  await status("conflict", other);
  const conflict = dialog("Someone saved another version", other);
  await conflict.getByLabel("You added the page “Contact”").waitFor();
  await conflict.getByLabel("Menu link to “Contact”").waitFor();
  await looksRight("page conflict", other);
  await saved(() => conflict.getByRole("button", { name: "Continue" }).click(), other);
  assert.deepEqual(menu(), ["Home", "Cuppings", "Story", "Contact"]);
  assert.deepEqual(paths(), ["/", "/events/cuppings", "/story", "/contact"]);
  await other.close();
});

step("on mobile they are created the same way", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${site}/admin`);
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await looksRight("pages on mobile");
  await addPage().click();
  await inField(adding(), "Name").fill("A page with a name that is rather long for a phone");
  await looksRight("add page on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await saved(() => adding().getByRole("button", { name: "Add page" }).click());
  await closed(adding());
  await page.getByText("Add the first section").waitFor();
  await looksRight("blank page on mobile");
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await list()
    .getByRole("button", { name: /Actions for the page A page/ })
    .click();
  await page.getByRole("menuitem", { name: "Name and address" }).click();
  await settings().waitFor();
  await looksRight("settings on mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
  await page.keyboard.press("Escape");
  await closed(settings());
  await page.waitForFunction(() => document.activeElement !== document.body);

  // Also on a page with sections, where the form is hidden.
  await page.goto(`${site}/admin`);
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await choose("Home", "Name and address");
  await settings().waitFor();
  await page.keyboard.press("Escape");
  await closed(settings());
  await page.waitForFunction(() => document.activeElement?.matches("[data-sidebar=trigger]"));
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await link(/A page/).click();
  await page.locator("[data-mobile=true]").waitFor({ state: "detached" });

  const before = paths();
  await page.getByRole("button", { name: "Pages and sections" }).click();
  await saved(() => choose("A page", "Remove"));
  assert.equal(paths().length, before.length - 1);
  await page.waitForFunction(() => document.activeElement?.matches("[data-sidebar=trigger]"));
  await saved(() => page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click());
  assert.deepEqual(paths(), before);
});

test("nothing failed silently", () => assert.deepEqual(errors, []));
