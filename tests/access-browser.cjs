// Percursos de entrada com Supabase simulado; não envia emails.
const {chromium} = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const mock = `
const S=window.S=Object.assign({user:null,claim:false,masters:false,member:null,identities:[1],calls:[]},JSON.parse(localStorage.S||'{}'));
const D=()=>({members:S.member?[S.member]:[],teams:[{id:'t',slug:'masters'}],
 masters_players:S.user?[{id:'p1',display_name:'Rui',active:true,sports_role:'player',attendance_eligible:true,auth_user_id:S.masters?S.user.id:null},{id:'p2',display_name:'Zé',active:true,sports_role:'player',attendance_eligible:true}]:[],
 masters_player_emails:[{player_id:'p1',email:'rui@x.t'},{player_id:'p2',email:'ze@x.t'}]});
class Q{constructor(t){this.t=t}then(a,b){const d=D()[this.t]||[];return Promise.resolve({data:this.one?d[0]||null:d,error:null}).then(a,b)}}
for(const m of ['select','eq','neq','gte','order','limit','range','in','is','update','insert','upsert','delete'])Q.prototype[m]=function(){return this};
Q.prototype.maybeSingle=Q.prototype.single=function(){this.one=1;return this};
const ok=async(n,...a)=>{S.calls.push([n,...a]);return {data:{},error:null}};
const listeners=[];
window.supabase={createClient:(u,k,o)=>{S.detect=o.auth.detectSessionInUrl;
 if(S.detect&&/type=recovery/.test(location.hash))setTimeout(()=>{location.hash='';listeners.forEach(f=>f('PASSWORD_RECOVERY',{user:S.user}))},50);
 return {from:t=>new Q(t),functions:{invoke:async(n,a)=>{S.calls.push([n,a]);return{data:{ok:true,message:'Convite enviado para teste.',link:'https://mini-aguias.vercel.app/#token_hash=xyz&type=invite&area=masters-private'},error:null}}},
 rpc:async n=>{S.calls.push([n]);if(n==='claim_my_masters_access')return{data:S.masters};if(n==='claim_my_member_account')return{error:{message:S.claim||'member_not_found_for_email'}};if(n==='masters_pending_requests')return{data:S.requests||[]};if(n==='masters_access_status')return{data:[{player_id:'p1',state:'ativo',last_sign_in_at:'2026-11-22T12:00:00Z'},{player_id:'p2',state:'por_confirmar'}]};return{data:[]}},
 storage:{from:()=>({createSignedUrl:async()=>({data:null})})},
 auth:{getSession:async()=>{if(/access_token/.test(location.hash)&&S.detect)location.hash='';return{data:{session:S.user?{user:S.user}:null}}},getUser:async()=>({data:{user:S.user},error:S.user?null:{name:'AuthSessionMissingError'}}),
  verifyOtp:async a=>{S.calls.push(['verify',a]);if(S.badInvite)return{error:{message:'expired'}};S.user={id:'u',email:'rui@x.t',app_metadata:{}};localStorage.S2='1';return{data:{}}},
  setSession:async()=>S.badInvite?{error:{message:'x'}}:{data:{}},onAuthStateChange:f=>listeners.push(f),signOut:async()=>{S.user=null;return{}},
  signUp:async()=>({data:{user:{identities:S.identities}}}),resetPasswordForEmail:(...a)=>ok('reset',...a),updateUser:async()=>({data:{user:S.user}}),
  signInWithPassword:async()=>S.loginError?{error:{message:S.loginError}}:(S.user={id:'u',email:'rui@x.t',app_metadata:{}},{data:{user:S.user}})}}}};`;
(async()=>{
 const browser = await chromium.launch({channel:'chrome',headless:true});
 const user = {id:'u',email:'rui@x.t',app_metadata:{}}, member = {id:'m',user_id:'u',full_name:'Rui Sócio',member_number:7,status:'active',card_enabled:true};
 const open = async(url,state={})=>{
  const context = await browser.newContext({viewport:{width:390,height:844}}); const page = await context.newPage(); page.errors=[];
  page.on('pageerror',e=>page.errors.push(e.message)); page.on('dialog',d=>d.accept());
  await page.addInitScript(s=>{localStorage.S=s;},JSON.stringify(state));
  await page.route('**/*',r=>{const u=new URL(r.request().url());
   if(u.pathname.includes('supabase-js'))return r.fulfill({contentType:'text/javascript',body:mock});
   if(u.hostname!=='mini.test')return r.fulfill({contentType:'text/javascript',body:''});
   const f=path.join(root,u.pathname==='/'?'index.html':u.pathname); return fs.existsSync(f)?r.fulfill({path:f}):r.fulfill({status:404});});
  await page.goto('https://mini.test/'+url); return page;
 };
 const sees = (page,text)=>page.getByText(text).first().waitFor({timeout:4000});
 const hash = page=>page.evaluate(()=>location.hash);
 const done = async page=>{assert.deepEqual(page.errors,[]); await page.context().close();};

 let p = await open('#error=access_denied&error_code=otp_expired');
 await sees(p,'Este link expirou ou já foi usado'); await done(p);

 p = await open('#area-socio',{identities:[]});
 await p.locator('#memberSignup [name=email]').fill('a@x.t'); await p.locator('#memberSignup [name=password]').fill('12345678'); await p.getByRole('button',{name:'Criar conta',exact:true}).click();
 await sees(p,'Já existe uma conta com este email'); await done(p);

 p = await open('#access_token=a&type=signup',{user,member});
 await sees(p,'Olá, Rui Sócio'); assert.equal(await hash(p),'#area-socio'); await done(p);

 p = await open('#access_token=a&type=signup',{user,masters:true});
 await sees(p,'Controlo de Treinos'); assert.equal(await hash(p),'#masters-private'); await done(p);

 p = await open('#area-socio',{user,claim:'member_account_disabled'});
 await sees(p,'ainda não ativou o acesso online'); await done(p);

 p = await open('#access_token=a&type=recovery',{user,member});
 await sees(p,'Definir nova palavra-passe'); assert.equal(await p.locator('#memberPortal').isVisible(),false);
 await p.locator('#recoveryForm [name=password]').fill('12345678'); await p.getByRole('button',{name:'Guardar e entrar'}).click();
 await sees(p,'Olá, Rui Sócio'); assert.equal(await p.locator('#recoveryBox').isVisible(),false); await done(p);

 // O convite funciona mesmo que o Supabase ignore o endereço ?activate=masters.
 p = await open('#access_token=a&refresh_token=b&type=invite',{user,masters:true});
 await sees(p,'Ativar conta Masters'); assert.equal(await p.locator('dialog[open] [name=email]').inputValue(),'rui@x.t');
 await p.locator('dialog[open] [name=password]').fill('12345678'); await p.locator('dialog[open] [name=confirm]').fill('12345678'); await p.getByRole('button',{name:'Ativar conta'}).click();
 await sees(p,'Controlo de Treinos'); await done(p);
 p = await open('?activate=masters#access_token=a&refresh_token=b&type=invite',{badInvite:true});
 await sees(p,'Este link expirou ou já foi usado'); await done(p);

 for(const [area,state,text] of [['masters-private',{masters:true},'Controlo de Treinos'],['area-socio',{member},'Olá, Rui Sócio']]){
  p = await open(`#token_hash=xyz&type=${area==='area-socio'?'recovery':'invite'}&area=${area}`,state);
  await sees(p,'Escolhe a tua palavra-passe'); assert.equal(await p.evaluate(()=>S.calls.length),0); // abrir o link não o gasta
  await p.locator('dialog[open] [name=password]').fill('12345678'); await p.locator('dialog[open] [name=confirm]').fill('12345678');
  await p.addInitScript(s=>{if(localStorage.S2)localStorage.S=s;},JSON.stringify({user,...state}));
  await p.getByRole('button',{name:'Guardar e entrar'}).last().click(); await sees(p,text); assert.equal(await hash(p),'#'+area); await done(p);
 }
 p = await open('#token_hash=xyz&type=invite&area=masters-private',{badInvite:true});
 await p.locator('dialog[open] [name=password]').fill('12345678'); await p.locator('dialog[open] [name=confirm]').fill('12345678'); await p.getByRole('button',{name:'Guardar e entrar'}).last().click();
 await sees(p,'pede um link novo à direção'); await done(p);

 p = await open('#masters-private');
 await p.locator('#mastersLogin [name=email]').fill('rui@x.t'); await p.locator('#mastersPassword').click();
 await sees(p,'vais receber um link'); assert.equal(await p.evaluate(()=>S.calls.find(c=>c[0]==='reset')[1]),'rui@x.t');
 await p.evaluate(()=>{S.masters=true;}); await p.locator('#mastersLogin [name=password]').fill('12345678'); await p.locator('#mastersLogin').getByRole('button',{name:'Entrar'}).click();
 await sees(p,'Controlo de Treinos'); assert(await p.evaluate(()=>S.calls.some(c=>c[0]==='claim_my_masters_access'))); await done(p);

 p = await open('#masters-private',{user}); await sees(p,'A conta rui@x.t ainda não tem acesso aos Masters');
 assert.equal(await p.locator('#mastersRequest [name=email]').isVisible(),false); assert.equal(await p.locator('#mastersLogin').isVisible(),false);
 await p.locator('#mastersRequest [name=name]').fill('Rui'); await p.getByRole('button',{name:'Enviar pedido'}).click(); await sees(p,'Pedido enviado');
 assert.deepEqual(await p.evaluate(()=>S.calls.at(-1)),['masters-access-request',{body:{action:'request',name:'Rui'}}]); await done(p);

 p = await open('?pedir#masters-private'); await sees(p,'A direção confirma quem és');
 assert.equal(await p.locator('#mastersLogin').isVisible(),false);
 for(const [k,v] of [['name','Zé Novo'],['email','ze@x.t'],['password','12345678']])await p.locator(`#mastersRequest [name=${k}]`).fill(v);
 if(process.env.SHOT)await p.screenshot({path:process.env.SHOT+'-pedir.png'});
 await p.getByRole('button',{name:'Enviar pedido'}).click(); await sees(p,'Aguarda a aprovação da direção'); assert.equal(await p.locator('#mastersRequest').isVisible(),false);
 assert.deepEqual(await p.evaluate(()=>S.calls.at(-1)[1].body),{action:'request',name:'Zé Novo',email:'ze@x.t',password:'12345678'}); await done(p);

 p = await open('#masters-private'); await p.getByRole('button',{name:'Pedir acesso'}).click(); assert.equal(await p.locator('#mastersRequest').isVisible(),true);
 await p.getByRole('button',{name:'Já tenho conta'}).click(); assert.equal(await p.locator('#mastersLogin').isVisible(),true); await done(p);

 const at='2026-12-30T19:00:00Z', long='<img src=x onerror=window.xss=1>';
 p = await open('#masters-private',{user:{...user,app_metadata:{role:'admin'}},requests:[{id:'r1',name:'zé',email:'novo@x.t',created_at:at,member_number:9,member_name:'Dono Ficha'},{id:'r2',name:long,email:'b@x.t',created_at:at}]});
 await p.locator('.masters-tabs').getByText('Jogadores (2 por aceitar)').click(); await sees(p,'sócio n.º 9, Dono Ficha');
 if(process.env.SHOT)await p.locator('.masters-email-panel').first().screenshot({path:process.env.SHOT+'-pedidos.png'});
 assert.equal(await p.getByLabel('Atleta de zé').inputValue(),'p2'); assert.equal(await p.evaluate(()=>window.xss),undefined);
 await p.getByRole('button',{name:'Aceitar',exact:true}).nth(1).click(); await sees(p,'Escolhe primeiro o atleta.');
 assert(!await p.evaluate(()=>S.calls.some(c=>c[0]==='masters-access-request')));
 await p.getByRole('button',{name:'Aceitar',exact:true}).first().click(); await sees(p,'Zé já pode entrar');
 assert.deepEqual(await p.evaluate(()=>S.calls.find(c=>c[0]==='masters-access-request')[1].body),{action:'approve',request_id:'r1',player_id:'p2'}); await done(p);

 p = await open('#masters-private',{user:{...user,app_metadata:{role:'admin'}}});
 await p.locator('.masters-tabs').getByText('Jogadores').click();
 await sees(p,'Conta ativa: já pode entrar. Última entrada: 22/11/2026.'); await sees(p,'Ainda não definiu a palavra-passe.');
 assert.equal(await p.getByRole('button',{name:'Reenviar por email'}).count(),1);
 await p.evaluate(()=>{navigator.clipboard.writeText=async t=>{window.copied=t;};});
 await p.getByRole('button',{name:'Copiar instruções',exact:true}).first().click(); await sees(p,'Mensagem copiada');
 assert.match(await p.evaluate(()=>window.copied),/#masters-private[\s\S]*rui@x\.t[\s\S]*a tua palavra-passe/);
 assert.doesNotMatch(await p.evaluate(()=>window.copied),/sócio/i);
 await p.getByRole('button',{name:'Link de acesso (WhatsApp)'}).click(); await p.waitForFunction(()=>window.copied.includes('token_hash=xyz')); assert.deepEqual(await p.evaluate(()=>S.calls.at(-1)[1].body),{player_id:'p2',action:'link'});
 await p.getByRole('button',{name:'Reenviar por email'}).click(); await sees(p,'Convite enviado para teste.');
 assert.deepEqual(await p.evaluate(()=>S.calls.filter(c=>c[0]==='invite-masters-player').at(-1)[1].body),{player_id:'p2'}); if(process.env.SHOT)await p.locator('.masters-email-panel').last().screenshot({path:process.env.SHOT}); await done(p);

 // Emails do clube: o teste não toca na fila e os avisos de quota pedem confirmação antes de enviar.
 p = await open('#admin',{user:{...user,app_metadata:{role:'admin'}}});
 await p.evaluate(()=>{window.sent=[];window.fetch=async(u,o)=>{sent.push(JSON.parse(o.body).action);return new Response(JSON.stringify({sent:1,failed:0,to:'clube@x.t'}))}});
 await p.locator('#testClubEmail').click(); await sees(p,'Teste enviado para clube@x.t.');
 await p.locator('#queueAllDues').click(); await p.waitForFunction(()=>window.sent.length===2);
 assert.deepEqual(await p.evaluate(()=>[sent,S.calls.some(c=>c[0]==='admin_queue_due_reminders')]),[['test','send_pending'],true]); await done(p);
 await browser.close(); console.log('Percursos de entrada de sócios e atletas: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
