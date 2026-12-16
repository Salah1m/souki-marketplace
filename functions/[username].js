// Resolve one-segment public seller URLs without changing the browser-visible URL.
// Pages serves seller.html at the clean path /seller; requesting /seller.html
// triggers Pages' automatic .html-to-extensionless redirect and loses the short URL.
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

  // Use Pages' clean URL (/seller), not /seller.html: Pages redirects the latter
  // to /seller, exposing the internal destination in the browser address bar.
  const target = new URL("/seller", request.url);
  target.searchParams.set("username", username);
  return context.next(new Request(target.toString(), request));
}
