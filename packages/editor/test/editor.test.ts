import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { type Document, type Draft, StudioError, type StudioErrorCode } from "@inkrivet/client/studio";
import { type Command, conflictChanges, createEditor } from "../src/index.ts";

const document = (props: Record<string, unknown> = { title: "One", note: "Note" }) =>
  ({
    globals: { navigation: [] },
    redirects: [],
    pages: [
      {
        id: "pg_a",
        seo: {},
        blocks: [
          { id: "blk_a", props },
          { id: "blk_b", props: { title: "Other" } },
        ],
      },
    ],
  }) as unknown as Document;
const at = (field: string, blockId = "blk_a") => ({ pageId: "pg_a", blockId, field });
const typing = { typing: true };

/** Rust returns the keys in alphabetical order. */
const reordered = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );

/** In-memory server with the rules of the real one, and failures on demand. */
function open(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const server: Draft = { revision: 1, document: document() };
  const fails: StudioErrorCode[] = [];
  const control = { saves: 0, gate: undefined as Promise<void> | undefined, loseReply: false };
  const editor = createEditor(
    {
      draft: async () => structuredClone(server),
      async saveDraft(revision, next) {
        control.saves++;
        await control.gate;
        const failure = fails.shift();
        if (failure) throw new StudioError(failure, failure, [{ code: "too_long", field: "title" }]);
        if (revision !== server.revision) throw new StudioError("stale_revision", "");
        server.document = reordered(next);
        server.revision++;
        if (control.loseReply) {
          control.loseReply = false;
          throw new StudioError("network", "");
        }
        return server.revision;
      },
    },
    structuredClone(server),
  );
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const wait = async (ms: number) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  const state = () => editor.store.getState();
  const props = () => state().document.pages[0]!.blocks[0]!.props;
  const saved = () => server.document.pages[0]!.blocks[0]!.props;
  return { editor, server, fails, control, wait, settle, state, props, saved };
}

test("saves once, after a pause, the last thing written", async (t) => {
  const { editor, control, wait, state, saved, server } = open(t);
  editor.edit(at("title"), "Do", typing);
  await wait(500);
  editor.edit(at("title"), "Dos", typing);
  await wait(799);
  assert.deepEqual([state().status, control.saves], ["pending", 0]);
  await wait(1);
  assert.deepEqual([state().status, control.saves, server.revision], ["saved", 1, 2]);
  assert.deepEqual(saved(), { title: "Dos", note: "Note" });
});

test("there are never two writes at once nor is it announced as saved too early", async (t) => {
  const { editor, control, wait, settle, state, saved } = open(t);
  let release = () => {};
  control.gate = new Promise((done) => (release = done));
  editor.edit(at("title"), "Dos");
  await wait(800);
  editor.edit(at("title"), "Three");
  await wait(800);
  assert.deepEqual([state().status, control.saves], ["saving", 1]);
  release();
  await settle();
  assert.equal(state().status, "pending", "the answer was for a previous version");
  await wait(800);
  assert.deepEqual([state().status, control.saves, saved().title], ["saved", 2, "Three"]);
});

test("undo groups continuous typing and can be redone", async (t) => {
  const { editor, wait, props, state } = open(t);
  editor.edit(at("title"), "D", typing);
  editor.edit(at("title"), "Do", typing);
  await wait(1000);
  editor.edit(at("title"), "Dos", typing);
  editor.edit(at("title", "blk_b"), "B", typing);
  editor.edit(at("extra"), "new");
  assert.deepEqual(editor.undo(), at("extra"));
  assert.ok(!("extra" in props()));
  assert.deepEqual(editor.undo(), at("title", "blk_b"));
  editor.undo();
  assert.equal(props().title, "Do");
  editor.undo();
  assert.equal(props().title, "One");
  assert.equal(editor.undo(), undefined);
  editor.redo();
  assert.equal(props().title, "Do");
  editor.edit(at("title"), "Dx", typing);
  assert.equal(state().redo.length, 0);
  editor.undo();
  assert.equal(props().title, "Do", "typing after redoing is another step");
});

test("changes one item of a list without touching the others", async (t) => {
  const { editor, props } = open(t);
  editor.edit(at("items"), [{ name: "a" }, { name: "b" }]);
  const first = (props().items as object[])[0];
  editor.edit(at("items.1.name"), "c");
  assert.deepEqual(props().items, [{ name: "a" }, { name: "c" }]);
  assert.equal((props().items as object[])[0], first);
  editor.undo();
  editor.undo();
  assert.ok(!("items" in props()));
});

test("offline it keeps the changes and retries by itself", async (t) => {
  const { editor, fails, wait, state, saved } = open(t);
  fails.push("network", "unavailable");
  editor.edit(at("title"), "Dos");
  await wait(800);
  assert.equal(state().status, "offline");
  await wait(5000);
  assert.equal(state().status, "offline");
  await wait(5000);
  assert.deepEqual([state().status, saved().title], ["saved", "Dos"]);
});

test("a save whose answer was lost does not look like a conflict", async (t) => {
  const { editor, control, server, wait, state } = open(t);
  control.loseReply = true;
  editor.edit(at("title"), "Dos");
  await wait(800);
  assert.deepEqual([state().status, server.revision], ["offline", 2]);
  await wait(5000);
  assert.deepEqual([state().status, server.revision], ["saved", 2]);
  editor.edit(at("title"), "Three");
  await wait(800);
  assert.deepEqual([state().status, server.revision], ["saved", 3]);
});

test("if someone else saved before, it neither overwrites their work nor loses mine", async (t) => {
  const { editor, server, control, wait, state, saved } = open(t);
  server.document = document({ note: "Theirs", title: "Theirs" });
  server.revision = 2;
  editor.edit(at("title"), "Mine");
  editor.edit(at("title", "blk_b"), "Mine too");
  await wait(800);
  assert.equal(state().status, "conflict");
  assert.deepEqual(
    state().changes.map(({ command, theirs, kind }) =>
      command.op === "field.set" ? [command.blockId, command.field, command.value, theirs, kind] : command,
    ),
    [
      ["blk_a", "title", "Mine", "Theirs", "both"],
      ["blk_b", "title", "Mine too", "Other", "mine"],
    ],
  );
  await editor.flush();
  await wait(60_000);
  assert.equal(control.saves, 1, "waits for the person to decide");

  editor.resolve(state().changes.slice(1));
  await wait(800);
  assert.equal(state().status, "saved");
  assert.deepEqual(saved(), { note: "Theirs", title: "Theirs" });
  assert.equal(server.document.pages[0]!.blocks[1]!.props.title, "Mine too");
});

test("a section that no longer exists is not recreated", async (t) => {
  const { editor, server, wait, state } = open(t);
  server.document.pages[0]!.blocks.shift();
  server.revision = 2;
  editor.edit(at("title"), "Mine");
  await wait(800);
  assert.equal(state().changes[0]?.kind, "gone");
  editor.resolve(state().changes);
  assert.equal(state().status, "saved");
  assert.equal(state().document.pages[0]!.blocks.length, 1);
});

test("when the session expires it waits for signing in again", async (t) => {
  const { editor, fails, control, wait, state, saved } = open(t);
  fails.push("unauthenticated");
  editor.edit(at("title"), "Dos");
  await wait(800);
  editor.edit(at("title"), "Three");
  await wait(10_000);
  assert.deepEqual([state().status, control.saves], ["signedOut", 1]);
  await editor.resume();
  assert.deepEqual([state().status, saved().title], ["saved", "Three"]);
});

test("a rejection points at the fields and is retried when they are fixed", async (t) => {
  const { editor, fails, control, wait, state } = open(t);
  fails.push("validation_failed");
  editor.edit(at("title"), "Too long");
  await wait(20_000);
  assert.deepEqual([state().status, control.saves, state().issues.length], ["invalid", 1, 1]);
  editor.edit(at("title"), "Fine");
  await wait(800);
  assert.deepEqual([state().status, state().issues], ["saved", []]);
});

test("fetches what someone else saved only if there are no changes of mine", async (t) => {
  const { editor, server, state, props, wait } = open(t);
  Object.assign(server, { revision: 2, document: document({ title: "Theirs" }) });
  editor.edit(at("title"), "Mine", typing);
  await editor.pull();
  assert.deepEqual([props().title, state().revision], ["Mine", 1], "does not overwrite what is still to be sent");
  await wait(800);
  assert.equal(state().status, "conflict");
  editor.resolve([]);
  assert.deepEqual([props().title, state().revision], ["Theirs", 2]);

  Object.assign(server, { revision: 3, document: document({ title: "Theirs again" }) });
  await editor.pull();
  assert.deepEqual([props().title, state().revision, state().status], ["Theirs again", 3, "saved"]);
  editor.edit(at("title"), "On top");
  await wait(800);
  assert.deepEqual([server.revision, state().revision, state().status], [4, 4, "saved"]);
});

test("if another part finds out that the session expired, it waits without losing anything", async (t) => {
  const { editor, server, state, saved, wait } = open(t);
  editor.edit(at("title"), "Dos", typing);
  editor.expire();
  await wait(6000);
  assert.deepEqual([state().status, server.revision], ["signedOut", 1]);
  await editor.resume();
  assert.deepEqual([state().status, saved().title], ["saved", "Dos"]);
});

const block = (id: string, props = {}, visible = true) => ({ id, type: "hero", version: 1, visible, props });
const pageOf = (...blocks: ReturnType<typeof block>[]) =>
  ({ globals: { navigation: [] }, redirects: [], pages: [{ id: "pg_a", seo: {}, blocks }] }) as unknown as Document;
const ids = (document: Document) => document.pages[0]!.blocks.map(({ id }) => id.replace("blk_", "")).join("");

test("sections are added, sorted, hidden and removed, and all of it can be undone", async (t) => {
  const { editor, server, control, wait, state } = open(t);
  const pageId = "pg_a";
  const steps: [Command, string, string][] = [
    [{ op: "block.insert", pageId, block: block("blk_c"), after: ["blk_a"] }, "blk_c", "acb"],
    [{ op: "block.insert", pageId, block: block("blk_d"), after: [] }, "blk_d", "dacb"],
    [{ op: "block.order", pageId, order: ["blk_b", "blk_d", "blk_a", "blk_c"] }, "blk_b", "bdac"],
    [{ op: "block.show", pageId, blockId: "blk_d", visible: false }, "blk_d", "bdac"],
    [{ op: "block.remove", pageId, blockId: "blk_a" }, "blk_a", "bdc"],
  ];
  for (const [command, blockId, expected] of steps) {
    editor.change({ pageId, blockId }, command);
    await wait(0);
    assert.equal(ids(server.document), expected, "saved without waiting for the typing pause");
  }
  assert.equal(control.saves, steps.length);
  assert.equal(server.document.pages[0]!.blocks[1]!.visible, false);

  assert.deepEqual(editor.undo(), { pageId, blockId: "blk_a" });
  assert.deepEqual(state().document.pages[0]!.blocks[2]!.props, { title: "One", note: "Note" });
  for (let i = 1; i < steps.length; i++) editor.undo();
  await wait(800);
  assert.equal(ids(server.document), "ab");
  for (const _ of steps) editor.redo();
  assert.equal(ids(state().document), "bdc");
});

test("a conflict brings together the section changes of both people", () => {
  const base = pageOf(block("blk_a", { t: 1 }), block("blk_b"), block("blk_c"), block("blk_d", { t: 1 }));
  // Me: I add x and y after c, move c up, hide b and remove d.
  const local = pageOf(
    block("blk_c"),
    block("blk_x"),
    block("blk_y"),
    block("blk_a", { t: 1 }),
    block("blk_b", {}, false),
  );
  // The other person: adds z after a and changes d.
  const remote = pageOf(
    block("blk_a", { t: 1 }),
    block("blk_z"),
    block("blk_b"),
    block("blk_c"),
    block("blk_d", { t: 2 }),
  );
  const changes = conflictChanges(base, local, remote);
  assert.deepEqual(
    changes.map(({ command, kind }) => [command.op, "blockId" in command ? command.blockId : "", kind]),
    [
      ["block.insert", "", "mine"],
      ["block.insert", "", "mine"],
      ["block.show", "blk_b", "mine"],
      ["block.remove", "blk_d", "both"],
      ["block.order", "", "mine"],
    ],
  );
  const resolved = (keep: typeof changes) => {
    const api = {
      draft: async () => ({ revision: 2, document: remote }),
      saveDraft: () => Promise.reject(new StudioError("stale_revision", "")),
    };
    const editor = createEditor(api, { revision: 1, document: base });
    editor.change({ pageId: "pg_a" }, { op: "block.remove", pageId: "pg_a", blockId: "blk_d" });
    return editor.flush().then(() => {
      editor.resolve(keep);
      editor.dispose();
      return ids(editor.store.getState().document);
    });
  };
  return Promise.all([resolved(changes), resolved([]), resolved(changes.slice(1, 2)), resolved(changes.slice(4))]).then(
    (all) => assert.deepEqual(all, ["cxyazb", "azbcd", "azbcyd", "cdazb"]),
  );
});

test("in a conflict, what no longer has a place is told apart", () => {
  const base = pageOf(block("blk_a"), block("blk_b"));
  const kinds = (local: Document, remote: Document) =>
    conflictChanges(base, local, remote).map(({ command, kind }) => `${command.op} ${kind}`);
  const hidden = pageOf(block("blk_a", {}, false), block("blk_b"));
  assert.deepEqual(kinds(hidden, pageOf(block("blk_b"))), ["block.show gone"]);
  assert.deepEqual(kinds(hidden, hidden), [], "both people did the same");
  assert.deepEqual(kinds(pageOf(block("blk_b")), pageOf(block("blk_b"))), []);
  const swapped = pageOf(block("blk_b"), block("blk_a"));
  assert.deepEqual(kinds(swapped, swapped), []);
  assert.deepEqual(kinds(swapped, pageOf(block("blk_b"))), [], "without the other one there is no order to keep");
  const added = pageOf(block("blk_a"), block("blk_x", { t: 1 }), block("blk_b"));
  assert.deepEqual(kinds(added, { ...base, pages: [] }), ["block.insert gone"]);
  // It was added in a save that got no answer.
  assert.deepEqual(kinds(added, pageOf(block("blk_a"), block("blk_x"), block("blk_b"))), ["field.set mine"]);
});
