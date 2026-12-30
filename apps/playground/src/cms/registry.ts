import { defineRegistry } from "@inkrivet/astro/registry";
import Columns from "../components/Columns.astro";
import Contact from "../components/Contact.astro";
import Hero from "../components/Hero.astro";
import Products from "../components/Products.astro";
import Default from "../layouts/Default.astro";
import site from "./site.ts";

export default defineRegistry(site, {
  blocks: { hero: Hero, products: Products, contact: Contact, columns: Columns },
  layouts: { default: Default },
});
