// The Worker probe in Cloudflare's local environment: `pnpm test:worker`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

const root = resolve(import.meta.dirname, "../..");
const deploy = join(root, "deploy/cloudflare/cms");
const json = async (path) => JSON.parse(await readFile(join(root, path), "utf8"));
const config = await json("deploy/cloudflare/cms/wrangler.json");
const manifest = await json("contracts/blocks/loma-cafe.manifest.json");

let base, dir, wrangler;
let log = "";

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "inkrivet-worker-"));
  const write = async (name, content) => {
    const path = join(dir, `${name}.json`);
    await writeFile(path, JSON.stringify(content));
    return path;
  };
  // The real deployment configuration; only the name and the manifest change.
  const cms = (name, value) =>
    write(name, {
      ...config,
      name,
      main: resolve(deploy, config.main),
      vars: { INKRIVET_MANIFEST: value },
    });
  const configs = [
    await write("web", {
      name: "web",
      main: join(import.meta.dirname, "web.mjs"),
      compatibility_date: config.compatibility_date,
      services: [
        { binding: "CMS", service: "cms" },
        { binding: "CMS_BROKEN", service: "cms-broken" },
      ],
    }),
    await cms("cms", JSON.stringify(manifest)),
    await cms("cms-broken", '{"secret":'),
  ];

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const args = ["exec", "wrangler", "dev", "--ip=127.0.0.1", `--port=${port}`];
  wrangler = spawn("pnpm", [...args, "--inspector-port=0", ...configs.map((c) => `--config=${c}`)], {
    cwd: root,
    detached: true, // Its own group, to close its children too.
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
  });
  for (const stream of [wrangler.stdout, wrangler.stderr]) {
    stream.on("data", (chunk) => (log += chunk));
  }
  for (let i = 0; i < 300; i++) {
    if (wrangler.exitCode !== null) break;
    // The first Worker answers before the bound ones: wait for all three.
    const replies = ["", "CMS/x", "CMS_BROKEN/x"].map((path) =>
      fetch(`${base}/${path}`).then(
        (r) => r.status,
        () => 0,
      ),
    );
    if ((await Promise.all(replies)).join() === "200,404,404") return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`wrangler did not start:\n${log}`);
});

after(async () => {
  if (wrangler?.exitCode === null) {
    process.kill(-wrangler.pid, "SIGTERM");
    await new Promise((done) => wrangler.once("exit", done));
  }
  await rm(dir, { recursive: true, force: true });
});

function freePort() {
  return new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

test("answers through the private binding with the same contract as the native server", async () => {
  const reply = await fetch(`${base}/CMS/internal/v1/ready`);
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get("content-type"), "application/json");
  assert.equal(reply.headers.get("cache-control"), "no-store");
  const expected = await json("contracts/fixtures/readiness.json");
  assert.deepEqual(await reply.json(), { ...expected, manifestId: manifest.manifestId });
});

test("other routes and methods return a contract error", async () => {
  for (const [method, path] of [
    ["GET", "internal/v1/other"],
    ["GET", ""],
    ["POST", "internal/v1/ready"],
  ]) {
    const reply = await fetch(`${base}/CMS/${path}`, { method });
    assert.equal(reply.status, 404, `${method} ${path}`);
    assert.deepEqual(await reply.json(), { code: "not_found", message: "it does not exist" });
  }
});

test("an invalid manifest leaves the service unavailable, without giving details", async () => {
  const reply = await fetch(`${base}/CMS_BROKEN/internal/v1/ready`);
  assert.equal(reply.status, 503);
  assert.deepEqual(await reply.json(), {
    code: "unavailable",
    message: "the service is not available",
  });
});

test("the deployment gives the CMS no public URL", () => {
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.ok(!("route" in config) && !("routes" in config));
});
