/**
 * Cloudflare Pages advanced-mode worker.
 * Supports clean seller URLs: /username -> /seller.html?username=username
 * Existing static files and routes are served unchanged.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Non-navigation requests and methods must pass through unchanged.
    if (request.method !== "GET" && request.method !== "HEAD") {
      return env.ASSETS.fetch(request);
    }

    // Resolve a single clean username BEFORE checking static assets.
    // Pages may serve index.html with status 200 for unknown paths, so
    // checking ASSETS first can incorrectly return the homepage for /username.
    let segments;
    try {
      segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return env.ASSETS.fetch(request);
    }

    if (segments.length === 1 && /^[a-z0-9_]{3,24}$/i.test(segments[0])) {
      const username = segments[0].toLowerCase();
      // Fetch the static seller page through a neutral internal hostname.
      // Using the public preview hostname here can trigger preview-host redirects
      // during the internal asset lookup and cause ERR_TOO_MANY_REDIRECTS.
      const sellerUrl = new URL("https://assets.local/seller.html");
      sellerUrl.searchParams.set("username", username);

      // Preserve other query parameters while ensuring the path username wins.
      for (const [key, value] of url.searchParams) {
        if (key !== "username") sellerUrl.searchParams.append(key, value);
      }

      return env.ASSETS.fetch(new Request(sellerUrl.toString(), request));
    }

    // All other paths retain their existing static-site behavior.
    return env.ASSETS.fetch(request);
  },
};
