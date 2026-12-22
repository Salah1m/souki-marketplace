import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://mysouki.com","https://www.mysouki.com","https://salah1m.github.io","https://souki-marketplace.pages.dev"]);
function isAllowed(origin:string|null){return !!origin&&(allowedOrigins.has(origin)||/^https:\/\/[a-z0-9-]+\.souki-marketplace\.pages\.dev$/i.test(origin));}
function cors(origin:string|null){return {"Access-Control-Allow-Origin":isAllowed(origin)?origin!:"https://mysouki.com","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};}
function b64(value:string|Uint8Array){const bytes=typeof value==="string"?new TextEncoder().encode(value):value;let out="";for(const b of bytes)out+=String.fromCharCode(b);return btoa(out).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
async function fcmAccess(sa:Record<string,string>){const now=Math.floor(Date.now()/1000),head=b64(JSON.stringify({alg:"RS256",typ:"JWT"})),claim=b64(JSON.stringify({iss:sa.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging",aud:sa.token_uri||"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})),unsigned=head+"."+claim;const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned)));const response=await fetch(sa.token_uri||"https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64(sig)})});const result=await response.json();if(!response.ok||!result.access_token)throw new Error("FCM authentication failed");return result.access_token as string;}

Deno.serve(async(req:Request)=>{
 const headers=cors(req.headers.get("Origin"));
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return Response.json({error:"Unauthorized"},{status:401,headers});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const {data:{user},error:authError}=await userClient.auth.getUser(token);
  if(authError||!user)return Response.json({error:"Unauthorized"},{status:401,headers});
  const body=await req.json().catch(()=>({})) as {message_id?:string};
  if(!body.message_id)return Response.json({error:"message_id is required"},{status:400,headers});
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:message,error:messageError}=await admin.from("support_messages").select("id,ticket_id,sender_id,body").eq("id",body.message_id).maybeSingle();
  if(messageError||!message){console.error("Support push message lookup failed",{messageError:messageError?.message,messageId:body.message_id,found:!!message});return Response.json({error:"Support message not found"},{status:404,headers});}
  if(message.sender_id!==user.id){console.error("Support push sender mismatch",{senderId:message.sender_id,authUserId:user.id});return Response.json({error:"Forbidden"},{status:403,headers});}
  const {data:ticket,error:ticketError}=await admin.from("support_tickets").select("id,user_id,subject").eq("id",message.ticket_id).maybeSingle();
  if(ticketError||!ticket){console.error("Support push ticket lookup failed",{ticketError:ticketError?.message,ticketId:message.ticket_id,found:!!ticket});return Response.json({error:"Support ticket not found"},{status:404,headers});}
  const {data:senderAdmin}=await admin.from("admins").select("user_id").eq("user_id",user.id).maybeSingle();
  let recipientIds:string[]=[];
  if(senderAdmin){recipientIds=[ticket.user_id];}
  else{
   if(ticket.user_id!==user.id)return Response.json({error:"Forbidden"},{status:403,headers});
   const {data:admins,error}=await admin.from("admins").select("user_id");
   if(error)throw error;recipientIds=(admins||[]).map(x=>x.user_id).filter(Boolean);
  }
  const origin=req.headers.get("Origin");
  const appOrigin=isAllowed(origin)?origin!:"https://mysouki.com";
  const base=appOrigin==="https://salah1m.github.io"?"/souki-marketplace":"";
  const target=senderAdmin?appOrigin+base+"/support.html?ticket="+encodeURIComponent(ticket.id):appOrigin+base+"/support-admin.html?ticket="+encodeURIComponent(ticket.id);
  const title=senderAdmin?"رد جديد من دعم سوقي":"طلب دعم جديد في سوقي";
  const preview=String(message.body||"").slice(0,140);
  let sent=0,failed=0,fcmSent=0,fcmFailed=0;
  for(const recipientId of [...new Set(recipientIds)]){
   const {data:prefs}=await admin.from("user_preferences").select("notifications_enabled").eq("user_id",recipientId).maybeSingle();
   if(prefs?.notifications_enabled===false)continue;
   const {data:subs,error:subError}=await admin.from("push_subscriptions").select("id,subscription").eq("user_id",recipientId);
   if(subError)throw subError;
   const {data:tokens,error:tokenError}=await admin.from("fcm_tokens").select("id,token").eq("user_id",recipientId);
   if(tokenError)throw tokenError;
   if(subs?.length&&Deno.env.get("VAPID_PUBLIC_KEY")&&Deno.env.get("VAPID_PRIVATE_KEY")){
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT")||"mailto:support@mysouki.com",Deno.env.get("VAPID_PUBLIC_KEY")!,Deno.env.get("VAPID_PRIVATE_KEY")!);
    for(const row of subs){try{await webpush.sendNotification(row.subscription,JSON.stringify({title,body:preview,tag:"souki-support-"+ticket.id,url:target}),{TTL:86400,urgency:"high"});sent++;}catch(err){failed++;const status=(err as {statusCode?:number}).statusCode;if(status===404||status===410)await admin.from("push_subscriptions").delete().eq("id",row.id);}}
   }
   if(tokens?.length){
    try{const raw=Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");if(!raw)throw new Error("FCM service account missing");const sa=JSON.parse(raw) as Record<string,string>;const access=await fcmAccess(sa);const endpoint="https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(sa.project_id)+"/messages:send";
     for(const row of tokens){try{const response=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:JSON.stringify({message:{token:row.token,notification:{title,body:preview},data:{url:target,ticket_id:String(ticket.id)},android:{priority:"HIGH",notification:{channel_id:"souki_messages",sound:"default"}}}})});if(response.ok){fcmSent++;console.info("Support FCM accepted",{status:response.status});}else{fcmFailed++;const details=await response.text();let errorCode="unknown";try{errorCode=JSON.parse(details)?.error?.details?.[0]?.errorCode||JSON.parse(details)?.error?.status||"unknown"}catch{}console.warn("Support FCM rejected",{status:response.status,errorCode});if(response.status===404||details.includes("UNREGISTERED"))await admin.from("fcm_tokens").delete().eq("id",row.id);}}catch(err){fcmFailed++;console.warn("Support FCM request error",{message:String(err).slice(0,180)});}}
    }catch(err){fcmFailed+=tokens.length;console.error("FCM support push failed",err);}
   }
  }
  console.info("Support push delivery summary",{recipients:recipientIds.length,webpush_sent:sent,webpush_failed:failed,fcm_sent:fcmSent,fcm_failed:fcmFailed});return Response.json({sent,failed,fcm_sent:fcmSent,fcm_failed:fcmFailed,recipients:recipientIds.length},{headers});
 }catch(error){console.error("send-support-push failed",error);return Response.json({error:"Support notification failed"},{status:500,headers});}
});
