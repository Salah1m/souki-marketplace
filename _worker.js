/**
 * Cloudflare Pages advanced-mode worker.
 * Supports clean seller URLs: /username -> /seller.html?username=username
 * All static assets are fetched through a neutral internal hostname to avoid
 * preview-host redirects during the ASSETS binding lookup.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Build an internal asset request that keeps the original path and query
    // but does not reuse the public preview hostname.
    const fetchAsset = (targetUrl) =>
      env.ASSETS.fetch(new Request(targetUrl.toString(), request));

    // Non-navigation requests and methods pass through unchanged.
    if (request.method !== "GET" && request.method !== "HEAD") {
      const assetUrl = new URL(url.pathname + url.search, "https://assets.local");
      return fetchAsset(assetUrl);
    }

    // Resolve a single clean username BEFORE checking static assets.
    // Pages may serve index.html with status 200 for unknown paths, so
    // checking ASSETS first can incorrectly return the homepage for /username.
    let segments;
    try {
      segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      const assetUrl = new URL(url.pathname + url.search, "https://assets.local");
      return fetchAsset(assetUrl);
    }

    if (segments.length === 1 && /^[a-z0-9_]{3,24}$/i.test(segments[0])) {
      const username = segments[0].toLowerCase();
      const sellerUrl = new URL("https://assets.local/seller.html");
      sellerUrl.searchParams.set("username", username);

      // Preserve other query parameters while ensuring the path username wins.
      for (const [key, value] of url.searchParams) {
        if (key !== "username") sellerUrl.searchParams.append(key, value);
      }

      return fetchAsset(sellerUrl);
    }

    // All other paths (including listing.html, images, scripts and styles)
    // retain their original path/query without using the public preview host.
    const assetUrl = new URL(url.pathname + url.search, "https://assets.local");
    return fetchAsset(assetUrl);
  },
};
