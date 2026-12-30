import { createClient } from "npm:@supabase/supabase-js@2.49.8";
const cors={"Access-Control-Allow-Origin":"https://mini-aguias.vercel.app","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"};
const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json",...cors}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json(405,{error:"Método não permitido."});
 try{
  const bearer=req.headers.get("Authorization")||"";
  if(!bearer.startsWith("Bearer "))return json(401,{error:"Autenticação necessária."});
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=bearer.slice(7);
  const adminClient=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await adminClient.auth.getUser(token);
  if(authError||!user||user.is_anonymous||user.app_metadata?.role!=="admin")return json(403,{error:"Apenas a administração pode enviar convites."});
  const {player_id,member_id,action}=await req.json();
  const isId=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(v);
  if(action==="link"&&member_id?!isId(member_id):!isId(player_id))return json(400,{error:"Pessoa inválida."});
  if(action&&action!=="invite"&&action!=="link")return json(400,{error:"Operação inválida. Atualiza a página."});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  // Link pessoal para a direção enviar por WhatsApp. O código vai depois de «#» e só é
  // gasto quando a pessoa grava a palavra-passe, por isso a pré-visualização não o consome.
  const accessLink=async(email:string,area:string)=>{
    let type="invite",r=await adminClient.auth.admin.generateLink({type:"invite",email});
    if(r.error?.code==="email_exists"){type="recovery";r=await adminClient.auth.admin.generateLink({type:"recovery",email});}
    if(r.error||!r.data.properties?.hashed_token)return json(500,{error:"Não foi possível criar o link. "+(r.error?.message||"")});
    if(r.data.user?.app_metadata?.role==="admin")return json(403,{error:"Não é possível criar links para contas de administração."});
    return json(200,{ok:true,link:`https://mini-aguias.vercel.app/#token_hash=${encodeURIComponent(r.data.properties.hashed_token)}&type=${type}&area=${area}`});
  };
  if(action==="link"&&member_id){
    const {data:members,error}=await userClient.from("members").select("email,status,account_enabled").eq("id",member_id).limit(1);
    const m=members?.[0];
    if(error||!m||m.status!=="active")return json(404,{error:"Sócio não encontrado ou inativo."});
    if(!m.email?.trim()||!m.account_enabled)return json(400,{error:"Guarda o email e ativa «Permitir conta online» na ficha."});
    return await accessLink(m.email.trim().toLowerCase(),"area-socio");
  }
  const {data:players,error:pe}=await userClient.from("masters_players").select("id,display_name,auth_user_id,active").eq("id",player_id).limit(1);
  if(pe||!players?.length||!players[0].active)return json(404,{error:"Jogador não encontrado ou inativo."});
  const player=players[0];
  const {data:emails,error:ee}=await userClient.from("masters_player_emails").select("email").eq("player_id",player_id).limit(1);
  if(ee||!emails?.[0]?.email)return json(400,{error:"Guarda primeiro o email do jogador."});
  const email=emails[0].email.trim().toLowerCase();
  if(action==="link")return await accessLink(email,"masters-private");
  // Um convite por confirmar pode ser reenviado; uma conta ativa não.
  if(player.auth_user_id){
    const {data:linked,error:linkedError}=await adminClient.auth.admin.getUserById(player.auth_user_id);
    if(linkedError)return json(500,{error:"Não foi possível verificar a conta associada."});
    if(linked.user?.email_confirmed_at&&linked.user.email?.toLowerCase()===email)return json(409,{error:"Esta conta já está ativa. O jogador entra com o email e a palavra-passe que definiu."});
  }
  const {data:invited,error:inviteError}=await adminClient.auth.admin.inviteUserByEmail(email,{redirectTo:"https://mini-aguias.vercel.app/?activate=masters"});
  if(inviteError||!invited.user)return json(409,{error:inviteError?.code==="email_exists"?"Já existe uma conta com este email. O jogador pode entrar em Masters com a mesma palavra-passe.":"Não foi possível enviar o convite. "+(inviteError?.message||"")});
  const {data:updated,error:bindError}=await userClient.from("masters_players").update({auth_user_id:invited.user.id}).eq("id",player_id).select("id");
  if(bindError||updated?.length!==1)return json(500,{error:"O convite foi enviado, mas não foi possível associar já a conta. Fica associada quando o jogador entrar."});
  return json(200,{ok:true,message:"Convite enviado para "+email+"."});
 }catch(e){return json(500,{error:"Erro no envio do convite: "+(e instanceof Error?e.message:"desconhecido")});}
});
