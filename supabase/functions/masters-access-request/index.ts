import { createClient } from "npm:@supabase/supabase-js@2.49.8";
// verify_jwt está desligado porque quem pede ainda não tem conta; aceitar e recusar exigem administração.
const cors={"Access-Control-Allow-Origin":"https://mini-aguias.vercel.app","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...cors}});
const linkErrors:Record<string,string>={
 request_not_found:"Este pedido já foi tratado. Atualiza a página.",
 player_not_found:"Atleta não encontrado ou inativo.",
 player_has_account:"Este atleta já tem uma conta ativa. Se perdeu a palavra-passe, usa «Link nova palavra-passe».",
 email_in_use:"Este email já está noutro atleta."
};
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json(405,{error:"Método não permitido."});
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const options={auth:{persistSession:false,autoRefreshToken:false}};
  const admin=createClient(url,secret,options);
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer /,"");
  const caller=token.split(".").length===3?(await admin.auth.getUser(token)).data.user:null;
  const body=await req.json();

  if(body.action==="request"){
   const name=typeof body.name==="string"?body.name.trim():"";
   if(name.length<2||name.length>80)return json(400,{error:"Escreve o teu nome."});
   const email=caller?caller.email||"":typeof body.email==="string"?body.email.trim().toLowerCase():"";
   if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(400,{error:"Indica um email válido."});
   const password=body.password;
   if(!caller&&(typeof password!=="string"||password.length<8||password.length>72))return json(400,{error:"A palavra-passe deve ter entre 8 e 72 caracteres."});
   const {data:rows,error}=await admin.rpc("masters_request_lookup",{p_email:email});
   if(error||!rows?.length)return json(500,{error:"Não foi possível verificar o pedido. Tenta novamente."});
   const found=rows[0];
   if(found.pending)return json(409,{error:"Já existe um pedido com este email à espera da direção."});
   if(found.confirmed&&!caller)return json(409,{error:"Este email já tem conta. Entra com a tua palavra-passe e depois pede o acesso."});
   if(found.busy)return json(429,{error:"Há muitos pedidos neste momento. Tenta mais tarde ou fala com a direção."});
   let userId=caller?.id||found.user_id;
   const created=!userId;
   if(created){
    const {data,error:createError}=await admin.auth.admin.createUser({email,password,email_confirm:false});
    if(createError||!data.user)return json(400,{error:"Não foi possível criar a conta. "+(createError?.message||"")});
    userId=data.user.id;
   }else if(!caller){
    // Quem tem um link ainda válido confirma por aí: trocar-lhe a palavra-passe daria a conta a outro.
    if(found.recent_link)return json(409,{error:"Este email tem um convite recente. Usa esse link ou fala com a direção."});
    const {error:passwordError}=await admin.auth.admin.updateUserById(userId,{password});
    if(passwordError)return json(400,{error:"Não foi possível guardar a palavra-passe. "+passwordError.message});
   }
   const {error:insertError}=await admin.from("masters_access_requests").insert({user_id:userId,name,created_account:created});
   if(insertError){
    if(created)await admin.auth.admin.deleteUser(userId);
    return json(500,{error:"Não foi possível registar o pedido. Tenta novamente."});
   }
   return json(200,{ok:true});
  }

  if(!caller||caller.is_anonymous||caller.app_metadata?.role!=="admin")return json(403,{error:"Apenas a administração pode tratar pedidos."});
  if(body.action!=="approve"&&body.action!=="refuse")return json(400,{error:"Operação inválida."});
  const isId=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v);
  if(!isId(body.request_id)||(body.action==="approve"&&!isId(body.player_id)))return json(400,{error:"Escolhe o atleta."});
  const {data:requests,error:requestError}=await admin.from("masters_access_requests").select("user_id,created_account").eq("id",body.request_id).limit(1);
  if(requestError)return json(500,{error:"Não foi possível ler o pedido."});
  if(!requests?.length)return json(404,{error:linkErrors.request_not_found});
  const {user_id,created_account}=requests[0];
  const {data:{user},error:userError}=await admin.auth.admin.getUserById(user_id);
  if(userError||!user)return json(500,{error:"Não foi possível verificar a conta do pedido."});
  if(user.app_metadata?.role==="admin")return json(403,{error:"Este pedido usa uma conta de administração."});
  if(body.action==="approve"){
   const asCaller=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},...options});
   const {error}=await asCaller.rpc("link_masters_request",{p_request:body.request_id,p_player:body.player_id});
   if(error)return json(409,{error:linkErrors[error.message]||"Não foi possível associar o atleta."});
   if(!user.email_confirmed_at){
    const {error:confirmError}=await admin.auth.admin.updateUserById(user_id,{email_confirm:true});
    if(confirmError)return json(500,{error:"Não foi possível ativar a conta. Carrega em Aceitar outra vez."});
   }
  }else if(!user.email_confirmed_at){
   // Só apaga a conta que este pedido criou e que nunca foi ativada.
   const {error}=created_account?await admin.auth.admin.deleteUser(user_id):await admin.auth.admin.updateUserById(user_id,{password:crypto.randomUUID()});
   if(error)return json(500,{error:"Não foi possível recusar o pedido. Tenta novamente."});
  }
  const {error:deleteError}=await admin.from("masters_access_requests").delete().eq("id",body.request_id);
  if(deleteError)return json(500,{error:"A decisão ficou feita, mas o pedido continua na lista. Repete para o retirar."});
  return json(200,{ok:true});
 }catch(_){return json(500,{error:"Não foi possível tratar o pedido. Tenta novamente."});}
});
