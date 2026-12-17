// Keep this SEO category page out of the dynamic seller-username route.
export async function onRequest(context) {
  return context.next();
}
