export async function onRequestGet(context) {
  const username = String(context.params.username || "").toLowerCase();

  // Only valid Souki usernames use the short profile route.
  // Other single-segment paths continue to the existing static-site behavior.
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return context.next();
  }

  // ASSETS.fetch matches assets by pathname; its hostname is not meaningful.
  // Use a neutral internal hostname so preview-host redirect rules cannot
  // send this internal asset lookup back through the public preview alias.
  const target = new URL("https://assets.local/seller.html");
  target.searchParams.set("username", username);

  return context.env.ASSETS.fetch(new Request(target.toString(), context.request));
}
