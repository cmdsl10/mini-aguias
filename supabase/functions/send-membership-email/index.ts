import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import nodemailer from "npm:nodemailer@11.4.1";
// verify_jwt está desligado porque o agendamento diário não tem conta; entra com a chave guardada no Vault.
const cors={"Access-Control-Allow-Origin":"https://mini-aguias.vercel.app","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...cors}});
const DAY=86400000;
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json(405,{error:"Método não permitido."});
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {action="send_pending",dues=false}=await req.json().catch(()=>({}))||{};
 const daily=action==="daily";
 if(daily){
  const key=req.headers.get("x-cron-key");
  if(!key||(await db.rpc("email_cron_key_ok",{p_key:key})).data!==true)return json(403,{error:"Sem autorização."});
 }else{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer /,"");
  const user=(await db.auth.getUser(token)).data.user;
  if(user?.app_metadata?.role!=="admin")return json(403,{error:"Apenas a administração pode enviar emails."});
 }
 // Sem Gmail configurado não se põe nada na fila, para não sair atrasado quando for ligado.
 const account=Deno.env.get("GMAIL_USER"),pass=Deno.env.get("GMAIL_APP_PASSWORD")?.replace(/\s/g,"");
 if(!account||!pass)return json(503,{error:"O Gmail do clube ainda não está ligado."});
 // Envia pela conta Gmail; as respostas dos sócios vão para o email habitual do clube, se for outro.
 const club=Deno.env.get("CLUB_REPLY_TO")?.trim()||account;
 // Porta 465: o Supabase bloqueia a 25 e a 587.
 const mail=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:account,pass}});
 const send=(to:string,subject:string,text:string)=>mail.sendMail({from:{name:"G.D. Mini-Águias",address:account},replyTo:club,to,subject,text});
 if(action==="test"){
  try{await send(club,"Teste · G.D. Mini-Águias","O envio de emails do site está a funcionar. Este teste só foi enviado para o email do clube.");return json(200,{sent:1,to:club})}
  catch(e){return json(502,{error:"O Gmail recusou o envio: "+String(e).slice(0,300)})}
 }
 if(action!=="send_pending"&&!daily)return json(400,{error:"Operação inválida."});
 if(daily)for(const f of ["queue_today_birthday_emails",...(dues===true?["queue_due_reminders"]:[])]){
  const {error}=await db.rpc(f);
  if(error)return json(500,{error:error.message});
 }
 const now=Date.now();
 // O Gmail aceita um número limitado por dia; o que sobrar sai na vez seguinte.
 const {data:items,error}=await db.from("email_queue").select("id,recipient_email,subject,body,email_type,scheduled_for").eq("status","queued").lte("scheduled_for",new Date(now).toISOString()).order("scheduled_for").limit(50);
 if(error)return json(500,{error:error.message});
 let sent=0,failed=0;
 for(const x of items||[]){
  // Parabéns e avisos de quota fora de tempo não se enviam.
  const old=["birthday","dues_reminder"].includes(x.email_type)&&now-Date.parse(x.scheduled_for)>(x.email_type==="birthday"?DAY/2:2*DAY);
  if(old){await db.from("email_queue").update({status:"failed",error_message:"Fora de prazo; não enviado."}).eq("id",x.id).eq("status","queued");continue}
  // Reservar antes de enviar impede que dois pedidos ao mesmo tempo mandem o mesmo email.
  const {data:mine}=await db.from("email_queue").update({status:"sending"}).eq("id",x.id).eq("status","queued").select("id");
  if(!mine?.length)continue;
  try{await send(x.recipient_email,x.subject,x.body)}
  catch(e){await db.from("email_queue").update({status:"failed",error_message:String(e).slice(0,500)}).eq("id",x.id);failed++;continue}
  await db.from("email_queue").update({status:"sent",sent_at:new Date().toISOString(),error_message:null}).eq("id",x.id);sent++;
 }
 return json(200,{sent,failed});
});
