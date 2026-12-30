// Plays the web Worker: calls the CMS through a private binding, as Astro will.
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const [, binding, ...path] = pathname.split("/");
    if (!(binding in env)) return new Response("ready");
    return env[binding].fetch(`https://cms/${path.join("/")}`, { method: request.method });
  },
};
