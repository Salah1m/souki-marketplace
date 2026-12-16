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

  // ASSETS.fetch serves the pretty-path asset lookup serves seller.html internally while the visitor remains on /<username>.
  return context.env.ASSETS.fetch(new Request(target.toString(), request));
}
