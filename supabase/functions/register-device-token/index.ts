import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins=new Set(["https://salah1m.github.io","https://souki-marketplace.pages.dev"]);
function corsHeaders(origin:string|null){
 return {"Access-Control-Allow-Origin":origin&&allowedOrigins.has(origin)?origin:"https://salah1m.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
}
Deno.serve(async(req:Request)=>{
 const cors=corsHeaders(req.headers.get("Origin"));
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return Response.json({error:"Unauthorized"},{status:401,headers:cors});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const {data:{user},error}=await userClient.auth.getUser(token);
  if(error||!user)return Response.json({error:"Unauthorized"},{status:401,headers:cors});
  const body=await req.json().catch(()=>({}));
  if(typeof body.token!=="string"||body.token.length<40||body.token.length>4096)return Response.json({error:"Invalid device token"},{status:400,headers:cors});
  const admin=createClient(url,serviceKey,{auth:{persistSession:false}});
  const {error:saveError}=await admin.from("fcm_tokens").upsert({user_id:user.id,token:body.token,platform:"android",updated_at:new Date().toISOString()},{onConflict:"token"});
  if(saveError){console.error("FCM device token save failed:",saveError.message);throw new Error("Could not save device token");}
  return Response.json({saved:true},{headers:cors});
 }catch(error){console.error("register-device-token failed:",error);return Response.json({error:"Could not register device token"},{status:500,headers:cors});}
});
