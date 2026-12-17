// Resolve one-segment public seller URLs without changing the browser-visible URL.
// Example: /salah_mart is served by seller.html while the address bar stays /salah_mart.
const RESERVED_PATHS = new Set([
  "account", "add-listing", "admin-announcements", "admin-new-listings",
  "admin", "analytics", "announcements", "chat", "favorites", "followers",
  "following", "index", "language", "listing", "messages", "native-auth",
  "notifications", "pull-to-refresh", "seller", "service-worker", "settings",
  "support-admin", "support", "terms", "theme", "thumbnail-admin", "users",
  "profile", "login", "logout", "register", "signup", "auth", "api",
  "cars", "pets", "other"
]);

export async function onRequest(context) {
  const { request, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return context.next();
  }

  // Static files such as /cars.html must never be treated as seller usernames.
  // Cloudflare's dynamic [username] route can otherwise receive the basename.
  const pathname = new URL(request.url).pathname;
  if (pathname.includes(".")) {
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

  const target = new URL("/seller.html", request.url);
  target.searchParams.set("username", username);

  // Internal rewrite: browser keeps /<username> in its address bar.
  return context.next(new Request(target.toString(), request));
}
