import assert from "node:assert/strict";
import { test } from "node:test";
import { type Document, StudioError, createStudio } from "../src/studio.ts";

const document = { pages: [] } as unknown as Document;
const session = (csrfToken: string) => Response.json({ userId: "u", email: "a@x", role: "owner", csrfToken });
const error = (status: number, code: string) => Response.json({ code, message: code }, { status });

function studio(...replies: (Response | Error)[]) {
  const requests: Request[] = [];
  const fetch = async (request: RequestInfo | URL) => {
    requests.push(request as Request);
    const reply = replies.shift();
    if (!reply || reply instanceof Error) throw reply ?? new Error("unexpected request");
    return reply;
  };
  return { requests, studio: createStudio({ url: "http://x", fetch }) };
}

const code = (expected: string) => (e: unknown) => e instanceof StudioError && e.code === expected;

test("saves on top of the revision it read, with the session token", async () => {
  const saved = Response.json({ revision: 13 });
  const draft = Response.json(document, { headers: { etag: 'W/"draft-12"' } });
  const { studio: api, requests } = studio(session("t1"), draft, saved);
  await api.session();
  assert.deepEqual(await api.draft(), { revision: 12, document });
  assert.equal(await api.saveDraft(12, document), 13);
  const put = requests[2]!;
  assert.equal(put.headers.get("if-match"), '"draft-12"');
  assert.equal(put.headers.get("x-csrf-token"), "t1");
  assert.deepEqual(await put.json(), document);
});

test("after signing in in another tab, renews the token and retries once", async () => {
  const ok = Response.json({ revision: 2 });
  const { studio: api, requests } = studio(session("t1"), error(403, "forbidden"), session("t2"), ok);
  await api.session();
  assert.equal(await api.saveDraft(1, document), 2);
  assert.equal(requests[3]!.headers.get("x-csrf-token"), "t2");

  // With the same token, the rejection is about permissions: no insisting.
  const denied = studio(session("t1"), error(403, "forbidden"), session("t1"));
  await denied.studio.session();
  await assert.rejects(denied.studio.saveDraft(1, document), code("forbidden"));
});

test("tells having no answer apart from a rejection", async () => {
  await assert.rejects(studio(new TypeError("red")).studio.draft(), code("network"));
  await assert.rejects(studio(error(412, "stale_revision")).studio.saveDraft(1, document), code("stale_revision"));
  const proxy = new Response("<h1>Bad gateway</h1>", { status: 502 });
  await assert.rejects(studio(proxy).studio.saveDraft(1, document), code("unavailable"));
  await assert.rejects(studio(Response.json(document)).studio.draft(), code("unavailable"));
});

test("uploads the image as a form, without reading or changing it", async () => {
  const asset = { id: "img_1", name: "cup", url: "/m/img_1/20.jpg", width: 20, height: 10 };
  const { studio: api, requests } = studio(session("t1"), Response.json(asset, { status: 201 }));
  await api.session();
  const file = new File([new Uint8Array([0xff, 0xd8, 0])], "cup ñ.jpg", { type: "image/jpeg" });
  assert.deepEqual(await api.uploadAsset(file, new AbortController().signal), asset);
  const post = requests[1]!;
  assert.equal(post.headers.get("x-csrf-token"), "t1");
  assert.match(post.headers.get("content-type")!, /^multipart\/form-data; boundary=/);
  const sent = (await post.formData()).get("file") as File;
  assert.equal(sent.name, "cup ñ.jpg");
  assert.deepEqual(new Uint8Array(await sent.arrayBuffer()), new Uint8Array([0xff, 0xd8, 0]));

  // Unless configured, nginx rejects on its own whatever goes over 1 MB.
  const proxy = studio(new Response("<h1>413</h1>", { status: 413 }));
  await assert.rejects(proxy.studio.uploadAsset(file, new AbortController().signal), code("too_large"));
});

test("walks the library in parts, looks up an image and counts the messages", async () => {
  const image = { id: "img_b", name: "Cup", url: "/b.jpg", width: 2, height: 1 };
  const { studio: api, requests } = studio(
    Response.json({ assets: [image], next: "img_b" }),
    Response.json({ assets: [], next: null }),
    Response.json(image),
    Response.json({ unread: 3 }),
  );
  assert.deepEqual(await api.assets(), { assets: [image], next: "img_b" });
  await api.assets("img_b");
  assert.deepEqual(await api.asset("img_b"), image);
  assert.equal(await api.unread(), 3);
  assert.deepEqual(
    requests.map(({ url }) => url.replace("http://x/_cms/api/v1/", "")),
    ["assets", "assets?before=img_b", "assets/img_b", "submissions/unread"],
  );
});

test("keeps, renames and deletes a section", async () => {
  const block = { id: "blk_a", type: "hero", version: 1, visible: true, props: {} };
  const section = { id: 4, name: "Opening", usable: true, block };
  const done = () => new Response(null, { status: 204 });
  const { studio: api, requests } = studio(
    session("t1"),
    Response.json({ sections: [section] }),
    Response.json(section, { status: 201 }),
    done(),
    done(),
  );
  await api.session();
  assert.deepEqual(await api.sections(), [section]);
  assert.deepEqual(await api.saveSection("Opening", block), section);
  await api.renameSection(4, "Start");
  await api.deleteSection(4);
  assert.deepEqual(
    requests.slice(1).map(({ method, url }) => `${method} ${url.replace("http://x/_cms/api/v1/", "")}`),
    ["GET sections", "POST sections", "PATCH sections/4", "DELETE sections/4"],
  );
  assert.deepEqual(await requests[2]!.json(), { name: "Opening", block });
  assert.ok(requests.slice(2).every(({ headers }) => headers.get("x-csrf-token") === "t1"));
});

test("walks the history and restores a version on top of the expected draft", async () => {
  const list = { releases: [], next: null, limit: null };
  const { studio: api, requests } = studio(
    session("t1"),
    Response.json(list),
    Response.json(list),
    Response.json({ revision: 8 }),
    error(409, "conflict"),
  );
  await api.session();
  assert.deepEqual(await api.releases(), list);
  await api.releases(9);
  assert.equal(await api.restore(3, 7), 8);
  assert.deepEqual(
    requests.slice(1).map(({ method, url }) => `${method} ${url}`),
    [
      "GET http://x/_cms/api/v1/releases",
      "GET http://x/_cms/api/v1/releases?before=9",
      "POST http://x/_cms/api/v1/releases/3/restore",
    ],
  );
  assert.deepEqual(await requests[3]!.json(), { expectedDraftRevision: 7 });
  await assert.rejects(api.restore(3, 7), code("conflict"));
});
