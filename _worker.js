/**
 * Cloudflare Pages advanced-mode worker.
 * Supports clean seller URLs: /username -> /seller.html?username=username
 * Keep the original Pages hostname when using the ASSETS binding.
 */
export default {
  async fetch(request, env) {
    const originalUrl = new URL(request.url);

    // Clone the original URL so the ASSETS binding receives the same
    // Pages deployment hostname, changing only the path/query when needed.
    const assetUrl = new URL(request.url);
    const fetchAsset = (targetUrl) => {
      // For ordinary static files, pass the original Pages request directly
      // to the asset handler. Only construct a new request for username rewrites.
      if (targetUrl.href === originalUrl.href) {
        return env.ASSETS.fetch(request);
      }
      return env.ASSETS.fetch(new Request(targetUrl.toString(), request));
    };

    // Non-navigation requests and methods pass through unchanged.
    if (request.method !== "GET" && request.method !== "HEAD") {
      return fetchAsset(assetUrl);
    }

    // Resolve a single clean username BEFORE checking static assets.
    let segments;
    try {
      segments = originalUrl.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
    } catch {
      return fetchAsset(assetUrl);
    }

    if (segments.length === 1 && /^[a-z0-9_]{3,24}$/i.test(segments[0])) {
      const username = segments[0].toLowerCase();
      assetUrl.pathname = "/seller.html";
      assetUrl.search = "";
      assetUrl.searchParams.set("username", username);

      // Preserve other query parameters while ensuring the path username wins.
      for (const [key, value] of originalUrl.searchParams) {
        if (key !== "username") assetUrl.searchParams.append(key, value);
      }
    }

    // Static pages, listing.html, images, scripts and styles keep their
    // original path and the original deployment hostname.
    return fetchAsset(assetUrl);
  },
};
