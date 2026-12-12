/**
 * Cloudflare Pages advanced-mode worker.
 * Supports clean seller URLs: /username -> /seller.html?username=username
 * Existing static files and routes are served unchanged.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Never rewrite non-navigation requests or existing file paths.
    if (request.method !== "GET" && request.method !== "HEAD") {
      return env.ASSETS.fetch(request);
    }

    // Serve existing Pages assets/routes first.
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse.status !== 404) {
      return assetResponse;
    }

    // Only a single, clean username segment can become a seller route.
    let segment;
    try {
      segment = decodeURIComponent(url.pathname.split("/").filter(Boolean).join("/"));
    } catch {
      return assetResponse;
    }

    if (!/^[a-z0-9_]{3,24}$/.test(segment)) {
      return assetResponse;
    }

    const sellerUrl = new URL("/seller.html", url.origin);
    sellerUrl.searchParams.set("username", segment);

    // Preserve other query parameters while ensuring the path username wins.
    for (const [key, value] of url.searchParams) {
      if (key !== "username") sellerUrl.searchParams.append(key, value);
    }

    return env.ASSETS.fetch(new Request(sellerUrl.toString(), request));
  },
};
