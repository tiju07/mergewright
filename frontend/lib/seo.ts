import { IS_STATIC, SITE_URL } from "@/lib/site";

/**
 * robots.txt and sitemap.xml for both builds. They are served by route handlers
 * (app/robots.txt, app/sitemap.xml) because a static export needs `dynamic = "force-static"` on
 * them while the full build's Cache Components forbid that setting, so each mode has its own file.
 */
const PAGES = IS_STATIC
  ? ["/", "/evals/", "/app/", "/app/replays/", "/app/repos/"]
  : ["/", "/evals", "/replays"];
// The demo workspace is public; the real product keeps runs, repositories and the API private.
const DISALLOW = IS_STATIC ? ["/login/", "/signup/"] : ["/runs", "/repos", "/api", "/signin"];

export function robotsTxt(): Response {
  const body = [
    "User-Agent: *",
    "Allow: /",
    ...DISALLOW.map((d) => `Disallow: ${d}`),
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export function sitemapXml(): Response {
  const urls = PAGES.map(
    (p) =>
      `<url><loc>${SITE_URL}${p}</loc><changefreq>monthly</changefreq><priority>${p === "/" ? "1" : "0.7"}</priority></url>`,
  ).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(body, { headers: { "Content-Type": "application/xml" } });
}
