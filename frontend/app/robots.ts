import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:8080";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/replays", "/evals"],
      disallow: ["/api/", "/runs", "/repos", "/signin"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
