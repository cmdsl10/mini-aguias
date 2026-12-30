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
  const {player_id,action}=await req.json();
  if(typeof player_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(player_id))return json(400,{error:"Jogador inválido."});
  if(action&&action!=="invite")return json(400,{error:"Operação inválida. Atualiza a página."});
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:players,error:pe}=await userClient.from("masters_players").select("id,display_name,auth_user_id,active").eq("id",player_id).limit(1);
  if(pe||!players?.length||!players[0].active)return json(404,{error:"Jogador não encontrado ou inativo."});
  const player=players[0];
  const {data:emails,error:ee}=await userClient.from("masters_player_emails").select("email").eq("player_id",player_id).limit(1);
  if(ee||!emails?.[0]?.email)return json(400,{error:"Guarda primeiro o email do jogador."});
  const email=emails[0].email.trim().toLowerCase();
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
