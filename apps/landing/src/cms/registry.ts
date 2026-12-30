import { defineRegistry } from "@inkrivet/astro/registry";
import Columns from "../components/Columns.astro";
import Contact from "../components/Contact.astro";
import Features from "../components/Features.astro";
import Hero from "../components/Hero.astro";
import Post from "../components/Post.astro";
import Posts from "../components/Posts.astro";
import Pricing from "../components/Pricing.astro";
import Showcase from "../components/Showcase.astro";
import Default from "../layouts/Default.astro";
import site from "./site.ts";

export default defineRegistry(site, {
  blocks: {
    hero: Hero,
    features: Features,
    showcase: Showcase,
    pricing: Pricing,
    posts: Posts,
    contact: Contact,
    columns: Columns,
    post: Post,
  },
  layouts: { default: Default },
});
