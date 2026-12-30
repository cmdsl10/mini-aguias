// Executa a função de convites com Supabase simulado; não envia emails.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
const source = stripTypeScriptTypes(fs.readFileSync(path.resolve(__dirname,'../supabase/functions/invite-masters-player/index.ts'),'utf8').replace(/^import.*\n/,''));
const id = '00000000-0000-4000-8000-000000000001';
const call = async(body,w={})=>{
 const calls=[]; let handler;
 const rows={masters_players:[{id,display_name:'A',active:w.active??true,auth_user_id:w.linked?'u':null}],masters_player_emails:[{email:'A@x.t'}],members:[{email:'s@x.t',status:'active',account_enabled:w.enabled??true}]};
 const query=t=>{const q={select:()=>q,eq:()=>q,limit:async()=>({data:rows[t]}),update:()=>({eq:()=>({select:async()=>({data:[{id}]})})})};return q;};
 const admin={generateLink:async a=>{calls.push(a);return a.type==='invite'&&w.exists?{error:{code:'email_exists'}}:{data:{properties:{hashed_token:'h+1'},user:{app_metadata:{role:w.targetRole}}}};},
  getUserById:async()=>({data:{user:{email:'a@x.t',email_confirmed_at:w.confirmed?'x':null}}}),inviteUserByEmail:async e=>{calls.push({email:e});return{data:{user:{id:'n'}}};}};
 new Function('createClient','Deno',source)(()=>({auth:{getUser:async()=>({data:{user:{app_metadata:{role:w.role??'admin'}}}}),admin},from:query}),{serve:h=>handler=h,env:{get:()=>'x'}});
 const r=await handler(new Request('https://x.t',{method:'POST',headers:{Authorization:'Bearer t'},body:JSON.stringify(body)}));
 return {status:r.status,calls,...await r.json()};
};
(async()=>{
 let r=await call({player_id:id,action:'link'},{role:'member'}); assert.equal(r.status,403); assert.equal(r.calls.length,0);
 r=await call({player_id:id,action:'link'}); assert.equal(r.link,'https://mini-aguias.vercel.app/#token_hash=h%2B1&type=invite&area=masters-private'); assert.equal(r.calls[0].email,'a@x.t');
 r=await call({member_id:id,action:'link'},{exists:true}); assert.match(r.link,/type=recovery&area=area-socio$/);
 r=await call({member_id:id,action:'link'},{enabled:false}); assert.equal(r.status,400); assert.equal(r.calls.length,0);
 r=await call({player_id:id,action:'link'},{exists:true,targetRole:'admin'}); assert.equal(r.status,403); assert.equal(r.link,undefined);
 r=await call({player_id:id},{linked:true}); assert.equal(r.status,200);
 r=await call({player_id:id},{linked:true,confirmed:true}); assert.equal(r.status,409);
 r=await call({player_id:id},{active:false}); assert.equal(r.status,404);
 r=await call({member_id:id}); assert.equal(r.status,400); r=await call({player_id:id,action:'x'}); assert.equal(r.status,400);
 console.log('Função de convites e links pessoais: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
