/** The project's registry, at the path the integration is given. */
declare module "virtual:inkrivet/registry" {
  const registry: import("./registry.ts").Registry;
  export default registry;
}
