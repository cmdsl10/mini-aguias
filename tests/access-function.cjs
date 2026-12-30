// Executa a função de convites com Supabase simulado; não envia emails.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
const load = name=>stripTypeScriptTypes(fs.readFileSync(path.resolve(__dirname,`../supabase/functions/${name}/index.ts`),'utf8').replace(/^import.*\n/,''));
const source = load('invite-masters-player'), requestSource = load('masters-access-request');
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
// w.caller: 'admin', 'member' ou nada; w.found: conta existente; w.row: pedido guardado.
const ask = async(body,w={})=>{
 const calls=[]; let handler;
 const log=n=>async(...a)=>{calls.push([n,...a]);return w.fail===n?{error:{message:'x'},data:{}}:{data:{user:{id:'new'}}};};
 const client={rpc:async(n,a)=>{calls.push([n,a]);return n==='masters_request_lookup'?{data:[{user_id:null,confirmed:false,recent_link:false,pending:false,busy:false,...w.found}]}:w.linkError?{error:{message:w.linkError}}:{};},
  auth:{getUser:async()=>({data:{user:w.caller?{id:'c',email:'c@x.t',app_metadata:{role:w.caller}}:null}}),admin:{createUser:log('create'),updateUserById:log('update'),deleteUser:log('deleteUser'),getUserById:async()=>({data:{user:{id:'t',email_confirmed_at:w.confirmed?'x':null,app_metadata:{role:w.targetRole}}}})}},
  from:()=>({insert:log('insert'),delete:()=>({eq:log('deleteRow')}),select:()=>({eq:()=>({limit:async()=>({data:w.row===null?[]:[{user_id:'t',created_account:w.created??true}]})})})})};
 new Function('createClient','Deno',requestSource)(()=>client,{serve:h=>handler=h,env:{get:()=>'x'}});
 const r=await handler(new Request('https://x.t',{method:'POST',headers:{Authorization:w.caller?'Bearer a.b.c':'Bearer sb_publishable_x'},body:JSON.stringify(body)}));
 return {status:r.status,did:calls.map(c=>c[0]).filter(n=>n!=='masters_request_lookup'),calls,...await r.json()};
};
(async()=>{
 const form={action:'request',name:'Zé',email:' ZE@x.t',password:'12345678'};
 let q=await ask(form); assert.equal(q.status,200); assert.deepEqual(q.did,['create','insert']); assert.deepEqual(q.calls[1][1],{email:'ze@x.t',password:'12345678',email_confirm:false});
 for(const bad of [{name:' '},{email:'x'},{password:'123'},{password:undefined}]){q=await ask({...form,...bad});assert.equal(q.status,400);assert.deepEqual(q.did,[]);}
 for(const found of [{pending:true},{user_id:'a',confirmed:true},{user_id:'a',recent_link:true},{busy:true}]){q=await ask(form,{found});assert(q.status>=409);assert.deepEqual(q.did,[]);}
 q=await ask(form,{found:{user_id:'a'}}); assert.deepEqual(q.did,['update','insert']); assert.equal(q.calls.at(-1)[1].created_account,false);
 q=await ask(form,{fail:'insert'}); assert.deepEqual(q.did,['create','insert','deleteUser']);
 // Com sessão, o email do formulário é ignorado e a palavra-passe não muda.
 q=await ask({...form,email:'outro@x.t'},{caller:'member',found:{user_id:'c',confirmed:true}}); assert.deepEqual(q.did,['insert']); assert.equal(q.calls[0][1].p_email,'c@x.t'); assert.equal(q.calls[1][1].user_id,'c');
 const rid='00000000-0000-4000-8000-000000000002', approve={action:'approve',request_id:rid,player_id:id}, refuse={action:'refuse',request_id:rid};
 for(const caller of [undefined,'member'])for(const b of [approve,refuse]){q=await ask(b,{caller});assert.equal(q.status,403);assert.deepEqual(q.did,[]);}
 q=await ask(approve,{caller:'admin'}); assert.deepEqual(q.did,['link_masters_request','update','deleteRow']); assert.deepEqual(q.calls[1].slice(1),['t',{email_confirm:true}]);
 q=await ask(approve,{caller:'admin',confirmed:true}); assert.deepEqual(q.did,['link_masters_request','deleteRow']);
 q=await ask(approve,{caller:'admin',linkError:'player_has_account'}); assert.equal(q.status,409); assert.deepEqual(q.did,['link_masters_request']);
 q=await ask(approve,{caller:'admin',fail:'update'}); assert.equal(q.status,500); assert(!q.did.includes('deleteRow'));
 q=await ask(approve,{caller:'admin',targetRole:'admin'}); assert.equal(q.status,403); assert.deepEqual(q.did,[]);
 q=await ask({...approve,player_id:''},{caller:'admin'}); assert.equal(q.status,400); q=await ask(refuse,{caller:'admin',row:null}); assert.equal(q.status,404);
 q=await ask(refuse,{caller:'admin'}); assert.deepEqual(q.did,['deleteUser','deleteRow']);
 q=await ask(refuse,{caller:'admin',created:false}); assert.deepEqual(q.did,['update','deleteRow']); assert(q.calls[0][2].password.length>30);
 q=await ask(refuse,{caller:'admin',confirmed:true}); assert.deepEqual(q.did,['deleteRow']);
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
