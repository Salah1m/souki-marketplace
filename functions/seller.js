// Normalize legacy/internal seller URLs to the public short profile URL.
// Example: /seller?username=salah_mrt -> /salah_mrt
// Requests without a valid username (for example seller?id=...) are left untouched.
const RESERVED_PATHS = new Set([
  "account", "add-listing", "admin-announcements", "admin-new-listings",
  "admin", "analytics", "announcements", "chat", "favorites", "followers",
  "following", "index", "language", "listing", "messages", "native-auth",
  "notifications", "pull-to-refresh", "seller", "service-worker", "settings",
  "support-admin", "support", "terms", "theme", "thumbnail-admin", "users",
  "profile", "login", "logout", "register", "signup", "auth", "api"
]);

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return context.next();
  }

  const url = new URL(request.url);
  const rawUsername = url.searchParams.get("username");
  if (!rawUsername) return context.next();

  let username = rawUsername;
  try {
    username = decodeURIComponent(rawUsername);
  } catch {
    return context.next();
  }
  username = username.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,24}$/.test(username) || RESERVED_PATHS.has(username)) {
    return context.next();
  }

  // Redirect the old /seller?username=... form to the canonical short URL.
  // The short URL is then internally rewritten by functions/[username].js.
  const target = new URL("/" + encodeURIComponent(username), url.origin);
  return Response.redirect(target.toString(), 302);
}
