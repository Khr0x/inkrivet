// `pnpm dev`: an example site and its panel, with the data in `.inkrivet/`. The site is Cronda, or
// the one given: `pnpm dev loma-cafe`.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { environment, invite, root, seed, sites, startApi, stop } from "./local-site.mjs";

const name = process.argv[2] ?? "cronda";
const site = sites[name];
if (!site) throw new Error(`there is no site ${name}: choose ${Object.keys(sites).join(" or ")}`);

const isFree = (port) =>
  new Promise((done) => {
    const server = createServer().once("error", () => done(false));
    server.listen(port, "localhost", () => server.close(() => done(true)));
  });

// The API only accepts changes from the exact origin, so the port must be known.
let port = Number(process.env.PORT) || 4321;
while (!(await isFree(port))) port++;

// Loma Café was the first one, and its data stays where it was.
const dir = join(root, ".inkrivet", name === "loma-cafe" ? "" : name);
await mkdir(dir, { recursive: true });
const env = await environment(dir, `http://localhost:${port}`, site);
if (!existsSync(env.INKRIVET_DB)) await seed(env, site);
const api = await startApi(env, "inherit");
console.log(`\nTo enter the panel, create or change your password here:\n${await invite(env)}\n`);

// Without `pnpm exec` in between, which does not forward the closing signal.
const astro = join(site.app, "node_modules/astro/bin/astro.mjs");
// `--ignore-lock` keeps it from moving to the background when an agent starts it: when it
// ends, the API is closed too.
const args = [astro, "dev", "--ignore-lock", "--port", String(port)];
const web = spawn(process.execPath, args, { cwd: site.app, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => web.kill(signal));
web.on("exit", async () => {
  await stop(api);
  process.exit();
});
