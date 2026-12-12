export async function onRequestGet(context) {
  const username = String(context.params.username || "").toLowerCase();

  // Only valid Souki usernames use the short profile route.
  // Other single-segment paths continue to the existing static-site behavior.
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return context.next();
  }

  const target = new URL(context.request.url);
  target.pathname = "/seller.html";
  target.searchParams.set("username", username);

  return context.env.ASSETS.fetch(new Request(target.toString(), context.request));
}
