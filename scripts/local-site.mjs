// Local backend and content of the example sites, for development and tests.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer as createHttpServer, request } from "node:http";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

export const root = resolve(import.meta.dirname, "..");

/** `cronda` is the one to look at. The tests of the panel and the contract are written on `loma-cafe`. */
export const sites = {
  cronda: {
    app: join(root, "apps/landing"),
    manifest: join(root, "apps/landing/src/cms/manifest.json"),
    document: join(root, "apps/landing/src/cms/document.json"),
    images: { img_run: join(root, "apps/landing/src/cms/run.png") },
  },
  "loma-cafe": {
    app: join(root, "apps/playground"),
    manifest: join(root, "contracts/blocks/loma-cafe.manifest.json"),
    document: join(root, "contracts/fixtures/loma-cafe.document.json"),
    images: { img_farm: join(root, "apps/playground/src/cms/farm.jpg") },
  },
};
const loma = sites["loma-cafe"];
const api = join(root, "target/debug/inkrivet-api");

export function freePort() {
  return new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

/**
 * Variables of both processes. `origin` is where the site opens in the browser. The
 * credential is new on every start.
 */
export async function environment(dir, origin, site = loma) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  return {
    ...process.env,
    INKRIVET_DB: join(dir, "site.db"),
    INKRIVET_MEDIA_STORAGE: "local",
    INKRIVET_MEDIA_DIR: join(dir, "media"),
    INKRIVET_MANIFEST: site.manifest,
    INKRIVET_SITE_ORIGIN: origin,
    INKRIVET_SERVICE_TOKEN: randomBytes(32).toString("hex"),
    INKRIVET_LISTEN: `127.0.0.1:${port}`,
    INKRIVET_INTERNAL_URL: url,
    INKRIVET_MEDIA_PUBLIC_URL: "",
  };
}

const run = (env, ...args) => promisify(execFile)(api, args, { env });

/** Imports the seed with its images and publishes it. */
export async function seed(env, site = loma) {
  await run(env, "import", site.document);
  for (const [id, file] of Object.entries(site.images)) await run(env, "add-image", id, file);
  await run(env, "publish");
}

export const publish = (env) => run(env, "publish");

/** Link to create the password of an editor. */
export async function invite(env, email = "admin@example.com", role = "owner") {
  const { stdout } = await run(env, "invite", email, role);
  return stdout.trim();
}

/** Splits the routes like the proxy of a VPS: a single origin for the browser. */
export function startProxy(port, webPort, env) {
  const apiPort = new URL(env.INKRIVET_INTERNAL_URL).port;
  const server = createHttpServer((incoming, outgoing) => {
    if (/^\/+internal(\/|$)/.test(incoming.url)) return outgoing.writeHead(404).end();
    const target = /^\/(_cms\/(api|media)|api\/forms)\//.test(incoming.url) ? apiPort : webPort;
    const { method, url: path, headers } = incoming;
    const forwarded = request({ host: "127.0.0.1", port: target, method, path, headers }, (reply) => {
      outgoing.writeHead(reply.statusCode, reply.headers);
      reply.pipe(outgoing);
    });
    forwarded.on("error", () => outgoing.headersSent || outgoing.writeHead(502).end("no answer"));
    incoming.pipe(forwarded);
  });
  return new Promise((done) => server.listen(port, "localhost", () => done(server)));
}

export const startApi = (env, stdio = "ignore") => start(api, [], { env, stdio }, env.INKRIVET_INTERNAL_URL);

export const startWeb = (env, port, site = loma) =>
  start(
    process.execPath,
    [join(site.app, "dist/server/entry.mjs")],
    { env: { ...env, HOST: "127.0.0.1", PORT: String(port) }, stdio: "ignore" },
    `http://127.0.0.1:${port}`,
  );

const children = new Set();

/** Waits until it answers, with any status. */
async function start(command, args, options, url) {
  const child = spawn(command, args, options);
  children.add(child);
  child.once("exit", () => children.delete(child));
  for (let i = 0; i < 200 && child.exitCode === null; i++) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return child;
    await new Promise((done) => setTimeout(done, 50));
  }
  child.kill();
  throw new Error(`${command} did not start (exit code ${child.exitCode})`);
}

export async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await new Promise((done) => child.once("exit", done));
}

/** Also whatever was left halfway if another process did not start. */
export const stopAll = () => Promise.all([...children].map(stop));
