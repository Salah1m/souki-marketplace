// Resolve one-segment public seller URLs without changing the browser-visible URL.
// Fetch the clean asset path through Pages' ASSETS binding so the internal
// seller route is served as a rewrite rather than exposed as a navigation redirect.
const RESERVED_PATHS = new Set([
  "account", "add-listing", "admin-announcements", "admin-new-listings",
  "admin", "analytics", "announcements", "chat", "favorites", "followers",
  "following", "index", "language", "listing", "messages", "native-auth",
  "notifications", "pull-to-refresh", "seller", "service-worker", "settings",
  "support-admin", "support", "terms", "theme", "thumbnail-admin", "users",
  "profile", "login", "logout", "register", "signup", "auth", "api"
]);

export async function onRequest(context) {
  const { request, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return context.next();
  }

  const rawSegment = String(params.username || "");
  let username = rawSegment;
  try {
    username = decodeURIComponent(rawSegment);
  } catch {
    return context.next();
  }
  username = username.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,24}$/.test(username) || RESERVED_PATHS.has(username)) {
    return context.next();
  }

  const target = new URL("/seller", request.url);
  target.searchParams.set("username", username);

  // Fetch the internal seller asset, then create a fresh response so the
  // internal ASSETS request URL is not propagated as the document response URL.
  const assetResponse = await context.env.ASSETS.fetch(new Request(target.toString(), request));
  if (new URL(request.url).searchParams.get("__debug") === "1") {
    return Response.json({
      status: assetResponse.status,
      redirected: assetResponse.redirected,
      responseUrl: assetResponse.url || null,
      location: assetResponse.headers.get("location"),
      contentType: assetResponse.headers.get("content-type"),
      cfRay: assetResponse.headers.get("cf-ray"),
      wrappedResponseUrl: null
    }, { headers: { "Cache-Control": "no-store" } });
  }
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers: assetResponse.headers
  });
}
