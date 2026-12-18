const RESERVED = new Set([
  "account", "add-listing", "admin", "admin-announcements",
  "admin-new-listings", "analytics", "announcements", "api",
  "assets", "chat", "favorites", "followers", "following",
  "index", "language", "listing", "login", "logout", "messages",
  "native-auth", "notifications", "profile", "register", "seller",
  "service-worker", "services", "settings", "signup", "support", "support-admin",
  "terms", "theme", "thumbnail-admin", "users"
]);

export async function onRequest(context) {
  // Recover the legacy/misrouted services link instead of treating "services"
  // as a seller username. This is intentionally limited to this exact route.
  const incoming = new URL(context.request.url);
  if (
    (incoming.pathname === "/seller" || incoming.pathname === "/seller/") &&
    incoming.searchParams.get("username")?.trim().toLowerCase() === "services"
  ) {
    incoming.pathname = "/services.html";
    incoming.search = "";
    return Response.redirect(incoming.toString(), 302);
  }

  const response = await context.next();

  if (response.status !== 404) return response;

  const url = new URL(context.request.url);
  let slug;

  try {
    const parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
    if (parts.length !== 1) return response;
    slug = parts[0].trim().toLowerCase();
  } catch {
    return response;
  }

  if (!/^[a-z0-9_]{3,24}$/.test(slug) || RESERVED.has(slug)) {
    return response;
  }

  url.pathname = "/seller.html";
  url.searchParams.set("username", slug);

  return context.next(new Request(url.toString(), context.request));
}
