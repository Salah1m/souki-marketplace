import fs from "node:fs";

const SITE = "https://mysouki.com";
const PAGE = "listing.html";

function readSupabaseConfig() {
  const html = fs.readFileSync("listing.html", "utf8");
  const url = html.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const key = html.match(/const SUPABASE_KEY\s*=\s*"([^"]+)"/)?.[1];
  if (!url || !key) throw new Error("Could not read the public Supabase configuration from listing.html");
  return { url, key };
}

function xml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  })[ch]);
}

function getImages(value) {
  let images = value;
  if (typeof images === "string") {
    try { images = JSON.parse(images); } catch { images = [images]; }
  }
  if (!Array.isArray(images)) images = images ? [images] : [];
  return [...new Set(images.filter(item => typeof item === "string" && /^https:\/\//i.test(item)))];
}

async function fetchActiveListings(url, key) {
  const all = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const endpoint = new URL("/rest/v1/listings", url);
    endpoint.search = new URLSearchParams({
      select: "id,seller_id,created_at,title,image_urls",
      status: "eq.active",
      order: "created_at.desc",
      limit: String(pageSize),
      offset: String(offset)
    }).toString();

    const response = await fetch(endpoint, {
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        Accept: "application/json"
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error("Supabase returned " + response.status + ": " + body.slice(0, 500));
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected Supabase response while generating sitemap");
    all.push(...rows);
    if (rows.length < pageSize) break;
  }

  return all;
}

async function main() {
  const { url, key } = readSupabaseConfig();
  const listings = await fetchActiveListings(url, key);
  const entries = [
    "  <url>\n    <loc>" + SITE + "/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/phones-electronics.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/categories/cars.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/clothing-shoes.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/furniture-home.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/real-estate.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/computers-gaming.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/home-appliances.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/categories/pets.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/equipment-tools.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/categories/other.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>",
    "  <url>\n    <loc>" + SITE + "/categories/beauty-cosmetics.html</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>"
  ];

  for (const item of listings) {
    if (!item?.id) continue;
    const loc = SITE + "/" + PAGE + "?id=" + encodeURIComponent(item.id);
    const lastmod = item.created_at && !Number.isNaN(Date.parse(item.created_at))
      ? "\n    <lastmod>" + new Date(item.created_at).toISOString() + "</lastmod>"
      : "";
    const imageTags = getImages(item.image_urls).map(image =>
      "\n    <image:image>\n      <image:loc>" + xml(image) + "</image:loc>" +
      (item.title ? "\n      <image:title>" + xml(item.title) + "</image:title>" : "") +
      "\n    </image:image>"
    ).join("");

    entries.push("  <url>\n    <loc>" + xml(loc) + "</loc>" + lastmod + imageTags +
      "\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>");
  }

  // Include public seller profiles only when they have at least one active listing.
  const sellers = new Map();
  for (const item of listings) {
    if (!item?.seller_id) continue;
    const previous = sellers.get(item.seller_id);
    const currentTime = item.created_at && !Number.isNaN(Date.parse(item.created_at))
      ? Date.parse(item.created_at) : 0;
    if (!previous || currentTime > previous.time) {
      sellers.set(item.seller_id, { time: currentTime, lastmod: currentTime ? new Date(currentTime).toISOString() : "" });
    }
  }

  for (const [sellerId, seller] of sellers) {
    const loc = SITE + "/seller.html?id=" + encodeURIComponent(sellerId);
    const lastmod = seller.lastmod ? "\n    <lastmod>" + seller.lastmod + "</lastmod>" : "";
    entries.push("  <url>\n    <loc>" + xml(loc) + "</loc>" + lastmod +
      "\n    <changefreq>weekly</changefreq>\n    <priority>0.6</priority>\n  </url>");
  }

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries,
    '</urlset>',
    ''
  ].join("\n");

  fs.writeFileSync("sitemap.xml", sitemap, "utf8");
  console.log("Generated sitemap with " + listings.length + " active listings and " +
    listings.reduce((n, item) => n + getImages(item.image_urls).length, 0) + " product images.");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
