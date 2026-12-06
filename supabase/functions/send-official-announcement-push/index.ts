import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://salah1m.github.io",
  "https://souki-marketplace.pages.dev",
]);

function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin)
      ? origin
      : "https://salah1m.github.io",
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
  const unsigned = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    base64Url(JSON.stringify({
      iss: serviceAccount.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: serviceAccount.token_uri || "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }));
  const pem = serviceAccount.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  ));
  const response = await fetch(serviceAccount.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + base64Url(signature),
    }),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("FCM OAuth authentication failed");
  return result.access_token as string;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!bearer) return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: "Bearer " + bearer } },
      auth: { persistSession: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(bearer);
    if (authError || !user) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
    }

    const body = await req.json().catch(() => ({}));
    if (typeof body.announcement_id !== "string") {
      return Response.json({ error: "announcement_id required" }, { status: 400, headers: cors });
    }

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: adminRow, error: adminError } = await admin
      .from("admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (adminError || !adminRow) {
      return Response.json({ error: "Forbidden" }, { status: 403, headers: cors });
    }

    const { data: announcement, error: announcementError } = await admin
      .from("announcements").select("id,title,body,title_fr,body_fr,title_en,body_en").eq("id", body.announcement_id).maybeSingle();
    if (announcementError || !announcement) {
      return Response.json({ error: "Announcement not found" }, { status: 404, headers: cors });
    }

    const [{ data: subscriptions, error: subError }, { data: tokens, error: tokenError }] = await Promise.all([
      admin.from("push_subscriptions").select("id,user_id,subscription"),
      admin.from("fcm_tokens").select("id,user_id,token"),
    ]);
    if (subError || tokenError) {
      console.error("Official announcement recipient lookup failed:", subError?.message, tokenError?.message);
      return Response.json({ error: "Could not load push recipients" }, { status: 500, headers: cors });
    }

    const recipientIds = [...new Set([
      ...(subscriptions || []).map(row => row.user_id),
      ...(tokens || []).map(row => row.user_id),
    ])];
    if (!recipientIds.length) {
      return Response.json({ sent: 0, web_sent: 0, fcm_sent: 0, skipped: "no_push_subscriptions" }, { headers: cors });
    }

    const { data: prefs, error: prefsError } = await admin
      .from("user_preferences").select("user_id,notifications_enabled,language").in("user_id", recipientIds);
    if (prefsError) {
      console.error("Official announcement preferences lookup failed:", prefsError.message);
      return Response.json({ error: "Could not load notification preferences" }, { status: 500, headers: cors });
    }
    const preferenceByUser = new Map((prefs || []).map(row => [row.user_id, row]));
    const disabled = new Set((prefs || []).filter(row => row.notifications_enabled === false).map(row => row.user_id));
    const eligibleSubscriptions = (subscriptions || []).filter(row => !disabled.has(row.user_id));
    const eligibleTokens = (tokens || []).filter(row => !disabled.has(row.user_id));

    const titleFor = (userId: string) => { const lang = preferenceByUser.get(userId)?.language; return String(lang === "fr" ? (announcement.title_fr || announcement.title) : lang === "en" ? (announcement.title_en || announcement.title) : announcement.title || "إعلان جديد من سوقي").slice(0, 100); };
    const bodyFor = (userId: string) => { const lang = preferenceByUser.get(userId)?.language; const value = lang === "fr" ? (announcement.body_fr || announcement.body) : lang === "en" ? (announcement.body_en || announcement.body) : announcement.body; return String(value || "اطّلع على الإعلان الجديد من فريق سوقي").replace(/\s+/g, " ").trim().slice(0, 140); };
    const targetUrl = "https://salah1m.github.io/souki-marketplace/announcements.html?id=" +
      encodeURIComponent(announcement.id);
    const payloadFor = (userId: string) => JSON.stringify({ title: titleFor(userId), body: bodyFor(userId), tag: "souki-official-" + announcement.id, url: targetUrl });

    let webSent = 0;
    let webFailed = 0;
    const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:support@souki.example";
    if (eligibleSubscriptions.length && publicKey && privateKey) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      for (const row of eligibleSubscriptions) {
        try {
          await webpush.sendNotification(row.subscription, payloadFor(row.user_id), { TTL: 86400, urgency: "high" });
          webSent++;
        } catch (error) {
          webFailed++;
          const status = (error as { statusCode?: number }).statusCode;
          console.error("Official announcement web push failed:", status || "unknown", error);
          if (status === 404 || status === 410) {
            await admin.from("push_subscriptions").delete().eq("id", row.id);
          }
        }
      }
    } else if (eligibleSubscriptions.length) {
      webFailed += eligibleSubscriptions.length;
      console.error("Official announcement web push skipped: VAPID keys are not configured");
    }

    let fcmSent = 0;
    let fcmFailed = 0;
    if (eligibleTokens.length) {
      try {
        const raw = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");
        if (!raw) throw new Error("FCM_SERVICE_ACCOUNT_JSON is not configured");
        const serviceAccount = JSON.parse(raw) as Record<string, string>;
        const accessToken = await getFcmAccessToken(serviceAccount);
        const fcmUrl = "https://fcm.googleapis.com/v1/projects/" +
          encodeURIComponent(serviceAccount.project_id) + "/messages:send";
        for (const row of eligibleTokens) {
          try {
            const response = await fetch(fcmUrl, {
              method: "POST",
              headers: {
                Authorization: "Bearer " + accessToken,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                message: {
                  token: row.token,
                  notification: {
                    title: "📢 " + titleFor(row.user_id),
                    body: bodyFor(row.user_id),
                  },
                  data: { url: targetUrl, announcement_id: String(announcement.id) },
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
              fcmSent++;
            } else {
              const detail = await response.text();
              fcmFailed++;
              console.error("Official announcement FCM failed:", response.status, detail);
              if (response.status === 404 || detail.includes("UNREGISTERED")) {
                await admin.from("fcm_tokens").delete().eq("id", row.id);
              }
            }
          } catch (error) {
            fcmFailed++;
            console.error("Official announcement FCM send failed:", error);
          }
        }
      } catch (error) {
        fcmFailed += eligibleTokens.length;
        console.error("Official announcement FCM setup failed:", error);
      }
    }

    return Response.json({
      sent: webSent + fcmSent,
      web_sent: webSent,
      fcm_sent: fcmSent,
      failed: webFailed + fcmFailed,
      skipped_disabled: disabled.size,
      eligible_devices: eligibleSubscriptions.length + eligibleTokens.length,
    }, { headers: cors });
  } catch (error) {
    console.error("send-official-announcement-push failed:", error);
    return Response.json({ error: "Could not send official announcement push" }, { status: 500, headers: cors });
  }
});
