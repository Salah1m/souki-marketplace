import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://salah1m.github.io",
  "https://souki-marketplace.pages.dev",
]);
function isAllowedOrigin(origin: string | null) {
  return !!origin && (allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.souki-marketplace\.pages\.dev$/i.test(origin));
}
function corsHeaders(origin: string | null) {
  const safeOrigin = isAllowedOrigin(origin) ? origin! : "https://salah1m.github.io";
  return {
    "Access-Control-Allow-Origin": safeOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}


function base64Url(value: string | Uint8Array): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function getFcmAccessToken(serviceAccount: Record<string, string>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claim;
  const pem = serviceAccount.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const keyBytes = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(unsigned),
  ));
  const assertion = unsigned + "." + base64Url(signature);
  const response = await fetch(serviceAccount.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) {
    console.error("FCM OAuth token error:", result);
    throw new Error("Could not obtain Firebase access token");
  }
  return result.access_token as string;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  try {
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:support@souki.example";
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user) return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });

    let body: { message_id?: string };
    try { body = await req.json(); } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400, headers: cors });
    }
    if (!body.message_id) return Response.json({ error: "message_id is required" }, { status: 400, headers: cors });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

    // Fetch each record separately: this avoids PostgREST nested-relationship
    // resolution failures that previously caused every push request to return 404.
    const { data: message, error: messageError } = await admin
      .from("messages")
      .select("id,body,sender_id,conversation_id,message_type")
      .eq("id", body.message_id)
      .maybeSingle();

    if (messageError) {
      console.error("Push message lookup failed:", messageError.message);
      return Response.json({ error: "Could not load message" }, { status: 500, headers: cors });
    }
    if (!message) return Response.json({ error: "Message not found" }, { status: 404, headers: cors });
    if (message.sender_id !== user.id) return Response.json({ error: "Forbidden" }, { status: 403, headers: cors });

    const { data: conv, error: convError } = await admin
      .from("conversations")
      .select("buyer_id,seller_id,listing_id")
      .eq("id", message.conversation_id)
      .maybeSingle();

    if (convError || !conv) {
      console.error("Push conversation lookup failed:", convError?.message || "not found");
      return Response.json({ error: "Could not load conversation" }, { status: 500, headers: cors });
    }
    if (conv.buyer_id !== user.id && conv.seller_id !== user.id) {
      return Response.json({ error: "Forbidden" }, { status: 403, headers: cors });
    }

    const recipientId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;
    const { data: prefs, error: prefsError } = await admin
      .from("user_preferences")
      .select("notifications_enabled")
      .eq("user_id", recipientId)
      .maybeSingle();

    if (prefsError) console.warn("Could not read notification preference:", prefsError.message);
    if (prefs?.notifications_enabled === false) {
      return Response.json({ sent: 0, skipped: "disabled" }, { headers: cors });
    }

    const { data: subscriptions, error: subError } = await admin
      .from("push_subscriptions")
      .select("id,subscription")
      .eq("user_id", recipientId);

    if (subError) {
      console.error("Push subscription lookup failed:", subError.message);
      return Response.json({ error: "Could not load subscriptions" }, { status: 500, headers: cors });
    }
    const { data: fcmTokens, error: fcmTokenError } = await admin
      .from("fcm_tokens")
      .select("id,token")
      .eq("user_id", recipientId);

    if (fcmTokenError) {
      console.error("FCM token lookup failed:", fcmTokenError.message);
      return Response.json({ error: "Could not load Android tokens" }, { status: 500, headers: cors });
    }
    if (!subscriptions?.length && !fcmTokens?.length) {
      return Response.json({ sent: 0, fcm_sent: 0, skipped: "no_subscription" }, { headers: cors });
    }

    let listingTitle = "محادثة سوقي";
    if (conv.listing_id) {
      const { data: listing } = await admin.from("listings").select("title").eq("id", conv.listing_id).maybeSingle();
      if (listing?.title) listingTitle = listing.title;
    }

    const origin = req.headers.get("Origin");
    const appOrigin = isAllowedOrigin(origin) ? origin! : "https://salah1m.github.io";
    // GitHub Pages serves this repository under /souki-marketplace/.
    // Cloudflare Pages serves from the domain root.
    const appBasePath = appOrigin === "https://salah1m.github.io" ? "/souki-marketplace" : "";
    const chatUrl = appOrigin + appBasePath + "/chat.html?id=" + encodeURIComponent(message.conversation_id);
    const isOrder = message.message_type === "order";
    const isOrderUpdate = message.message_type === "order_update";
    const notificationTitle = isOrder ? "طلب شراء جديد في سوقي" : isOrderUpdate ? "تحديث طلبك في سوقي" : "رسالة جديدة في سوقي";
    const notificationBody = isOrder ? "لديك طلب شراء جديد. افتح سوقي للاطلاع على التفاصيل." : String(message.body || "").slice(0, 140);
    const payload = JSON.stringify({
      title: notificationTitle,
      body: notificationBody,
      tag: "souki-chat-" + message.conversation_id,
      url: chatUrl,
      listing: listingTitle,
    });

    let sent = 0;
    let failed = 0;
    if (subscriptions?.length && publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      for (const row of subscriptions) {
        try {
          await webpush.sendNotification(row.subscription, payload, { TTL: 60 * 60 * 24, urgency: "high" });
          sent++;
        } catch (error) {
          failed++;
          const status = (error as { statusCode?: number }).statusCode;
          console.error("Web push delivery failed:", status || "unknown", error);
          if (status === 404 || status === 410) {
            await admin.from("push_subscriptions").delete().eq("id", row.id);
          }
        }
      }
    }

    let fcm_sent = 0;
    let fcm_failed = 0;
    if (fcmTokens?.length) {
      try {
        const serviceAccountRaw = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");
        if (!serviceAccountRaw) throw new Error("FCM_SERVICE_ACCOUNT_JSON is not configured");
        const serviceAccount = JSON.parse(serviceAccountRaw) as Record<string, string>;
        const accessToken = await getFcmAccessToken(serviceAccount);
        const fcmUrl = "https://fcm.googleapis.com/v1/projects/" +
          encodeURIComponent(serviceAccount.project_id) + "/messages:send";
        for (const row of fcmTokens) {
          try {
            const response = await fetch(fcmUrl, {
              method: "POST",
              headers: {
                "Authorization": "Bearer " + accessToken,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                message: {
                  token: row.token,
                  notification: {
                    title: notificationTitle,
                    body: notificationBody,
                  },
                  data: {
                    url: chatUrl,
                    conversation_id: String(message.conversation_id),
                  },
                  android: {
                    priority: "HIGH",
                    notification: {
                      channel_id: "souki_messages",
                      sound: "default",
                    },
                  },
                },
              }),
            });
            if (response.ok) {
              fcm_sent++;
            } else {
              const details = await response.text();
              fcm_failed++;
              console.error("FCM delivery failed:", response.status, details);
              if (response.status === 404 || details.includes("UNREGISTERED")) {
                await admin.from("fcm_tokens").delete().eq("id", row.id);
              }
            }
          } catch (error) {
            fcm_failed++;
            console.error("FCM send error:", error);
          }
        }
      } catch (error) {
        fcm_failed += fcmTokens.length;
        console.error("FCM setup error:", error);
      }
    }

    return Response.json({ sent, failed, fcm_sent, fcm_failed }, { headers: cors });
  } catch (error) {
    console.error("send-chat-push unexpected error:", error);
    return Response.json({ error: "Push delivery failed" }, { status: 500, headers: cors });
  }
});
