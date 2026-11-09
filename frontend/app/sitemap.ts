import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:8080";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/replays", "/evals"].map((path) => ({ url: `${SITE_URL}${path}`, changeFrequency: "weekly" }));
}
