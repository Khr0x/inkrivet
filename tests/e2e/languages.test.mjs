// The site in another language: written from the panel, and read by visitors. On Cronda.
import assert from "node:assert/strict";

process.env.INKRIVET_TEST_SITE = "cronda";
const panel = await import("./panel.mjs");
const { canvas, confirmButton, enter, errors, field, looksRight, publishButton, reloaded, saved, sql, step } = panel;

const settings = () => panel.page.getByRole("region", { name: "Section settings" });
const draft = () => JSON.parse(sql("SELECT draft_json FROM site_state").draft_json);
const block = (id) =>
  draft()
    .pages.flatMap(({ blocks }) => blocks)
    .find((block) => block.id === id).props;
const on = (id, name) => canvas().locator(`[data-cms-block=${id}] [data-cms-field="${name}"]`);
const press = (key) => panel.page.keyboard.press(key);
const type = (text) => panel.page.keyboard.type(text);
const get = (path) => fetch(panel.site + path, { redirect: "manual" });
const menu = (name) => panel.page.getByRole("button", { name: `Language: ${name}` });
async function write(from, to) {
  await menu(from).click();
  await panel.page.getByRole("menuitemradio", { name: to }).click();
  await menu(to).waitFor();
}
const languages = () => panel.page.getByRole("dialog", { name: "Languages" });
const other = (name) => languages().getByRole("listitem").filter({ hasText: name });
async function setUp(change) {
  await panel.page.getByRole("button", { name: "Languages", exact: true }).click();
  await languages().waitFor();
  await change();
  await saved(() => languages().getByRole("button", { name: "Save" }).click());
  await languages().waitFor({ state: "detached" });
}
const showToVisitors = (name) =>
  setUp(() =>
    languages()
      .getByRole("checkbox", { name: `in ${name}` })
      .click(),
  );
async function add(name) {
  await languages().getByRole("combobox", { name: "Add a language" }).click();
  await panel.page.getByRole("option", { name }).click();
}
async function publish() {
  await publishButton().click();
  const reply = panel.page.waitForResponse((r) => r.request().method() === "POST" && r.ok());
  await Promise.all([reply, confirmButton().click()]);
  // The notice of the previous one may still be there.
  await panel.page.getByRole("dialog").waitFor({ state: "detached" });
}

step("a visitor reads the site in their language", async () => {
  const visitor = await panel.open();
  await visitor.goto(panel.site);
  assert.equal(await visitor.locator("html").getAttribute("lang"), "en");
  await visitor.getByRole("navigation", { name: "Language" }).getByRole("link", { name: "Español" }).click();
  await visitor.waitForURL(`${panel.site}/es`);
  assert.equal(await visitor.locator("html").getAttribute("lang"), "es");
  await visitor.getByRole("heading", { name: "Tareas que llegan a tiempo" }).waitFor();
  await visitor.getByText("Cada minuto").waitFor();
  await looksRight("home page in Spanish", visitor);

  // Its links stay in the language, and so does the way back.
  await visitor.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Precios" }).click();
  await visitor.waitForURL(`${panel.site}/es/pricing`);
  assert.equal(await visitor.title(), "Precios | Cronda");
  await visitor.getByText("al mes").first().waitFor();
  const other = visitor.getByRole("navigation", { name: "Idioma" }).getByRole("link", { name: "English" });
  await other.click();
  await visitor.waitForURL(`${panel.site}/pricing`);
  assert.equal(await visitor.title(), "Pricing | Cronda");
  await visitor.close();
});

step("search engines know which address is for whom", async () => {
  for (const path of ["/pricing", "/es/pricing"]) {
    const html = await (await get(path)).text();
    assert.match(html, new RegExp(`rel="canonical" href="https://cronda.example${path}"`));
    for (const [code, to] of [
      ["en", "/pricing"],
      ["es", "/es/pricing"],
      ["x-default", "/pricing"],
    ]) {
      assert.ok(html.includes(`rel="alternate" hreflang="${code}" href="https://cronda.example${to}"`), code);
    }
  }
});

step("an address that does not exist answers in the language of the visitor", async () => {
  const [spanish, english] = await Promise.all([get("/es/nada"), get("/nothing")]);
  assert.deepEqual([spanish.status, english.status], [404, 404]);
  assert.match(await spanish.text(), /lang="es".*Ir al inicio/s);
  assert.match(await english.text(), /lang="en".*Go to the home page/s);
});

step("a form is answered in Spanish and stored as the owner wrote it", async () => {
  const visitor = await panel.open();
  await visitor.goto(`${panel.site}/es#start`);
  await visitor.getByLabel("Correo del trabajo").fill("eva@x.example");
  await visitor.getByLabel(/Tareas que ejecutas hoy/).selectOption("Hasta 20");
  await visitor.getByLabel("¿Qué quieres ejecutar?").fill("Un respaldo");
  await visitor.getByRole("button", { name: "Enviar" }).click();
  await visitor.getByText("Recibido. Te escribiremos pronto.").waitFor();
  const { page_path, answers_json } = sql("SELECT * FROM form_submissions");
  assert.equal(page_path, "/es");
  assert.deepEqual(
    JSON.parse(answers_json).map(({ label, value }) => [label, value]),
    [
      ["Work email", "eva@x.example"],
      ["Jobs you run today", "Up to 20"],
      ["What do you want to run?", "Un respaldo"],
    ],
  );
  await visitor.close();
});

step("the panel shows and writes the page in the chosen language", async () => {
  await enter();
  await looksRight("panel in English");
  await menu("English").click();
  await panel.page.getByRole("menuitemradio", { name: "Español Complete" }).waitFor();
  await looksRight("language menu", panel.page, ["region"]);
  await press("Escape");
  await write("English", "Español");
  await canvas().getByRole("heading", { name: "Tareas que llegan a tiempo" }).waitFor();
  await settings().getByText("Español", { exact: true }).waitFor();
  await looksRight("panel in Spanish");

  assert.equal(await settings().getByRole("tab").count(), 0);
  await on("blk_hero", "title").click();
  await panel.page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
  await press("ControlOrMeta+a");
  await saved(() => type("Tareas puntuales"));
  assert.equal(block("blk_hero")["@es"].title, "Tareas puntuales");
  assert.equal(block("blk_hero").title, "Jobs that show up on time");
  assert.equal(await field("Title").inputValue(), "Tareas puntuales");
});

step("the quick actions are the same in every language", async () => {
  const names = () =>
    panel.page
      .locator("[role=toolbar] button, [data-section-tools] button, [role=slider]")
      .evaluateAll((all) => all.map((button) => button.getAttribute("aria-label") ?? button.textContent));
  const open = async () => {
    await on("blk_hero", "title").click();
    await panel.page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
    return names();
  };
  const spanish = await open();
  assert.ok(spanish.includes("Larger") && spanish.includes("Duplicate"), String(spanish));
  // The design changes in all of them, and it is undone without leaving this one.
  const before = block("blk_hero").titleSize;
  await saved(() => panel.page.getByRole("toolbar").getByRole("button", { name: "Smaller" }).click());
  assert.notEqual(block("blk_hero").titleSize, before);
  assert.equal(block("blk_hero")["@es"].titleSize, undefined);
  await saved(() => panel.page.getByRole("button", { name: "Undo", exact: true }).click());
  assert.equal(block("blk_hero").titleSize, before);
  await menu("Español").waitFor();
  await press("Escape");

  await write("Español", "English");
  assert.deepEqual(await open(), spanish);
});

step("a text is translated from its own bar", async () => {
  const translate = () => panel.page.getByRole("toolbar").getByRole("button", { name: "Translate" });
  const choose = (name) => panel.page.getByRole("menuitemradio", { name }).click();
  /** What is being written on the page: the cursor is in it, and it is in sight. */
  const written = async (id, name, text) => {
    await canvas().locator(`[data-cms-block=${id}] [data-cms-field="${name}"][contenteditable]:focus`).waitFor();
    assert.equal(await on(id, name).textContent(), text);
    const [box, area] = [await on(id, name).boundingBox(), await panel.page.locator("[data-canvas]").boundingBox()];
    assert.ok(box.y >= area.y && box.y + box.height <= area.y + area.height, `${name} is out of sight`);
  };
  // The title was left open, in English.
  await translate().click();
  await panel.page.getByRole("menuitemradio", { name: "Español Translated" }).waitFor();
  await looksRight("translate a text", panel.page, ["region"]);
  await choose("Español");
  await menu("Español").waitFor();
  const { title } = block("blk_hero")["@es"];
  await written("blk_hero", "title", title);

  // Also one far below, from one language to the other and back.
  await press("Escape");
  await on("blk_features", "items.3.title").click();
  const { items } = block("blk_features");
  await written("blk_features", "items.3.title", items[3]["@es"].title);
  await translate().click();
  await choose("English");
  await menu("English").waitFor();
  await written("blk_features", "items.3.title", items[3].title);
  await translate().click();
  await choose("Español");
  await written("blk_features", "items.3.title", items[3]["@es"].title);
  await saved(() => type("!"));
  assert.equal(block("blk_features").items[3]["@es"].title, `${items[3]["@es"].title}!`);
  assert.equal(block("blk_features").items[3].title, items[3].title);
  await saved(() => press("Backspace"));

  await press("Escape");
  await on("blk_hero", "title").click();
  await written("blk_hero", "title", title);
});

step("without its translation, a text shows in the main language", async () => {
  await press("ControlOrMeta+a");
  await saved(() => press("Backspace"));
  assert.equal("title" in block("blk_hero")["@es"], false);
  assert.equal(await on("blk_hero", "title").textContent(), "", "it stays empty while writing");
  assert.equal(await on("blk_hero", "title").getAttribute("aria-placeholder"), "Jobs that show up on time");
  await reloaded(() => press("Escape"));
  await canvas().getByRole("heading", { name: "Jobs that show up on time" }).waitFor();
  // In the panel too, only inside the empty field.
  assert.equal(await field("Title").getAttribute("placeholder"), "Jobs that show up on time");
  assert.equal(
    await settings()
      .getByText(/English|to translate/)
      .count(),
    0,
  );
  assert.equal(await panel.page.getByRole("link", { name: /to translate/ }).count(), 0);
  await looksRight("a missing text");

  await saved(() => field("Title").fill("Tareas a su hora"));
  await canvas().getByRole("heading", { name: "Tareas a su hora" }).waitFor();
});

step("texts are translated on the page one after another, over what they say in English", async () => {
  const writingOn = async (id, name) => {
    await canvas().locator(`[data-cms-block=${id}] [data-cms-field="${name}"][contenteditable]`).waitFor();
    assert.equal(await canvas().locator("[contenteditable]").count(), 1);
  };
  const bar = (name) => panel.page.getByRole("toolbar", { name: `Format of ${name}` });
  await saved(() => field("Title").fill(""));
  await saved(() => field("Description").fill(""));
  await panel.page.getByRole("link", { name: /^Features/ }).click();
  await saved(() => field("Features 2, Title").fill(""));
  await canvas().locator('[data-cms-missing][data-cms-field="items.1.title"]').waitFor();
  await panel.page.getByRole("link", { name: /^Hero/ }).click();

  // Looking at one and leaving changes nothing.
  const { hero, title } = { hero: block("blk_hero"), title: on("blk_hero", "title") };
  await title.click();
  await writingOn("blk_hero", "title");
  assert.equal(await title.textContent(), "");
  await bar("Title").waitFor();
  assert.equal(await settings().locator("[data-writing]").getByLabel("Title", { exact: true }).count(), 1);
  await looksRight("translating over the original");
  await press("Escape");
  assert.equal(await title.textContent(), "Jobs that show up on time");
  assert.deepEqual(block("blk_hero"), hero);

  await title.click();
  await type("Tareas a su hora");
  await press("Enter");
  await writingOn("blk_hero", "description");
  await type("Sin sorpresas.");
  // Here Enter alone is a line break.
  await saved(() => press("ControlOrMeta+Enter"));
  await writingOn("blk_features", "items.1.title");
  await settings().getByRole("heading", { name: "Features" }).waitFor();
  await settings().locator("[data-writing]").getByLabel("Features 2, Title", { exact: true }).waitFor();
  await looksRight("translating the last one");
  await saved(() => type("Nunca dos a la vez"));
  assert.equal(block("blk_hero")["@es"].title, "Tareas a su hora");
  assert.equal(block("blk_hero")["@es"].description, "Sin sorpresas.");
  assert.equal(block("blk_features").items[1]["@es"].title, "Nunca dos a la vez");
  // With nothing left, it goes on in the panel.
  await press("Enter");
  assert.ok(await field("Features 2, Title").evaluate((element) => element === document.activeElement));
  assert.equal(await canvas().locator("[data-cms-missing]").count(), 0);
  await panel.page.getByRole("link", { name: /^Hero/ }).click();
});

step("what is inside a list, and the options of a question, are translated in the panel", async () => {
  await saved(() => field("Jobs on the board 1, Name").fill("Sincronizar almacén"));
  const [job] = block("blk_hero").jobs;
  assert.deepEqual([job.name, job["@es"].name], ["Sync inventory", "Sincronizar almacén"]);

  await panel.page.getByRole("link", { name: /^Contact form/ }).click();
  const option = settings().getByLabel(/: Up to 20$/);
  assert.equal(await option.inputValue(), "Hasta 20");
  await saved(() => option.fill("Unas 20"));
  assert.equal(block("blk_start").questions[1]["@es"].options["Up to 20"], "Unas 20");
  assert.deepEqual(block("blk_start").questions[1].options[1], "Up to 20");
  await looksRight("questions in Spanish");
});

step("undoing goes back to the language where it was written", async () => {
  await write("Español", "English");
  await saved(() => press("ControlOrMeta+z"));
  await menu("Español").waitFor();
  assert.equal(block("blk_start").questions[1]["@es"].options["Up to 20"], "Hasta 20");
  await saved(() => press("ControlOrMeta+Shift+z"));
});

step("the menu, the footer and what search engines show are translated too", async () => {
  await panel.page.getByRole("button", { name: "Name, menu and footer" }).click();
  const dialog = panel.page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Menu and footer in Español" }).waitFor();
  assert.equal(await dialog.getByLabel("Link 2").inputValue(), "Precios");
  await looksRight("menu in Spanish");
  await dialog.getByLabel("Link 2").fill("Planes");
  await dialog.getByLabel("Footer").fill("");
  await saved(() => dialog.getByRole("button", { name: "Save" }).click());
  assert.deepEqual(draft().globals.navigation[1], {
    pageId: "pg_pricing",
    label: "Pricing",
    translations: { es: "Planes" },
  });
  assert.equal("translations" in draft().globals, false);

  await panel.page.getByRole("button", { name: "Actions for the page Pricing" }).click();
  await panel.page.getByRole("menuitem", { name: "Name and address" }).click();
  await dialog.getByLabel("Title").fill("Planes | Cronda");
  await saved(() => dialog.getByRole("button", { name: "Save" }).click());
  assert.equal(draft().pages[1].translations.es.title, "Planes | Cronda");
  assert.equal(draft().pages[1].seo.title, "Pricing | Cronda");
});

step("before publishing it says what is missing, and visitors get it all at once", async () => {
  await publishButton().click();
  const sheet = panel.page.getByRole("dialog");
  await sheet.getByText("Español: 1 text to translate. Until then, they show in English.").waitFor();
  await sheet.getByText("Title (Español)").first().waitFor();
  await sheet.getByText("Footer (Español)").waitFor();
  await looksRight("languages before publishing");
  assert.match(await (await get("/es")).text(), /Tareas que llegan a tiempo/);
  await confirmButton().click();
  await panel.page.getByText("Your site already shows it.").waitFor();
  const html = await (await get("/es")).text();
  assert.match(html, /Tareas a su hora/);
  assert.match(html, /Planes/);
  assert.match(html, /Scheduled jobs, on time\./);
  assert.match(await (await get("/")).text(), /Jobs that show up on time/);
});

step("a language can be hidden from visitors without losing its texts", async () => {
  await write("Español", "English");
  await showToVisitors("Español");
  assert.deepEqual(draft().languages, [
    { code: "en", label: "English" },
    { code: "es", label: "Español" },
  ]);
  await publish();
  assert.equal((await get("/es")).status, 404);
  const html = await (await get("/")).text();
  assert.doesNotMatch(html, /hreflang|Español/);
  assert.equal(block("blk_hero")["@es"].title, "Tareas a su hora");
  await showToVisitors("Español");
  await publish();
  assert.equal((await get("/es")).status, 200);
});

step("the languages of the site are chosen in the panel, and only those can be translated into", async () => {
  await menu("English").click();
  assert.deepEqual(
    await panel.page
      .getByRole("menuitemradio")
      .allTextContents()
      .then((all) => all.length),
    2,
  );
  await panel.page.getByRole("menuitem", { name: "Languages of the site" }).click();
  await other("Español").getByText("1 text to translate").waitFor();
  await add("French (Français)");
  await languages().getByRole("checkbox", { name: "in Français" }).click();
  await looksRight("languages of the site");
  await saved(() => languages().getByRole("button", { name: "Save" }).click());
  assert.deepEqual(draft().languages[2], { code: "fr", label: "Français", visible: true });

  await write("English", "Français");
  await panel.page.getByRole("link", { name: /^Hero/ }).click();
  await settings().getByRole("heading", { name: "Hero" }).waitFor();
  await saved(() => field("Title").fill("Des tâches à l’heure"));
  assert.equal(block("blk_hero")["@fr"].title, "Des tâches à l’heure");
  await publish();
  const html = await (await get("/fr")).text();
  assert.match(html, /lang="fr".*Des tâches à l’heure/s);
  assert.match(html, /hreflang="fr" href="https:\/\/cronda\.example\/fr"/);

  // Without it, the panel goes back to the main one, and what it says is kept.
  await setUp(async () => {
    await languages().getByRole("button", { name: "Remove Français" }).click();
    await languages().getByText("What was written in Français is kept").waitFor();
  });
  await menu("English").waitFor();
  assert.equal(draft().languages.length, 2);
  assert.equal(block("blk_hero")["@fr"].title, "Des tâches à l’heure");
  await publish();
  assert.equal((await get("/fr")).status, 404);
  assert.doesNotMatch(await (await get("/")).text(), /Français/);
});

step("a site can be written in another language, and without others there is nothing to translate", async () => {
  await setUp(async () => {
    await languages().getByRole("button", { name: "Remove Español" }).click();
    await languages().getByRole("combobox", { name: "Your texts are written in" }).click();
    await panel.page.getByRole("option", { name: "German (Deutsch)" }).click();
  });
  assert.deepEqual(draft().languages, [{ code: "de", label: "Deutsch" }]);
  assert.equal(await panel.page.getByRole("button", { name: /^Language: / }).count(), 0);
  await on("blk_hero", "title").click();
  await panel.page.getByRole("toolbar", { name: "Format of Title" }).waitFor();
  assert.equal(await panel.page.getByRole("button", { name: "Translate" }).count(), 0);
  await press("Escape");
  await publishButton().click();
  await panel.page.getByText("English · Español").waitFor();
  await panel.page.getByText("Now: Deutsch").waitFor();
  await looksRight("languages in the summary");
  await press("Escape");
  await saved(() => panel.page.getByRole("button", { name: "Undo", exact: true }).click());
  await menu("English").waitFor();
});

step("a translation is pointed out when its original changes", async () => {
  await panel.page.getByRole("link", { name: /^Hero/ }).click();
  await saved(() => field("Main button").fill("Start now"));
  await menu("English").click();
  await panel.page.getByRole("menuitemradio", { name: /Español.*1 text to check/ }).click();
  await settings().getByText("The text in English changed. Check this one.").waitFor();
  await publishButton().click();
  await panel.page.getByText(/1 text to check: they changed in English/).waitFor();
  await press("Escape");
  await saved(() => field("Main button").fill("Empieza ya"));
  assert.equal(await settings().getByText("The text in English changed.").count(), 0);
  await write("Español", "English");
});

step("a page cannot take the address of a language", async () => {
  await panel.page.getByRole("button", { name: "Add page" }).click();
  const dialog = panel.page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Spain");
  await dialog.getByLabel("Address", { exact: true }).fill("/es");
  await panel.page.getByText("The system uses that address. Choose another one.").waitFor();
  await press("Escape");
});

step("the panel follows the links of the page to the other language", async () => {
  await panel.page.getByRole("button", { name: "Preview", exact: true }).click();
  await canvas().getByRole("link", { name: "Español" }).click();
  await menu("Español").waitFor();
  await canvas().getByRole("link", { name: "Planes" }).first().click();
  await canvas().getByRole("heading", { name: "Paga por tareas, no por servidores" }).waitFor();
  await canvas().getByRole("link", { name: "English" }).click();
  await menu("English").waitFor();
  await canvas().getByRole("heading", { name: "Pay for jobs, not for servers" }).waitFor();
});

step("on a phone a section is translated in its form", async () => {
  await panel.page.getByRole("button", { name: "Preview", exact: true }).click();
  await panel.page.setViewportSize({ width: 375, height: 740 });
  await panel.page.goto(`${panel.site}/admin/pg_home/blk_hero`);
  await write("English", "Español");
  await saved(() => field("Title").fill("Desde el teléfono"));
  assert.equal(block("blk_hero")["@es"].title, "Desde el teléfono");
  await looksRight("translating on a phone");
  assert.ok(await panel.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "does not overflow");
});

step("nothing failed along the way", () => assert.deepEqual(errors, []));
