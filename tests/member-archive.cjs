// Base isolada em memória; não contacta o Supabase.
const {PGlite} = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const uid = n => `00000000-0000-4000-8000-00000000000${n}`;
(async()=>{
 const db = new PGlite();
 const child = t => `create table ${t}(member_id uuid,amount numeric,constraint ${t}_member_id_fkey foreign key(member_id) references members(id) on delete cascade);`;
 await db.exec(`create schema auth;
 create function auth.jwt() returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create table members(id uuid primary key,member_number int unique,full_name text,status text default 'active',account_enabled boolean default true,card_enabled boolean default true,updated_at timestamptz);
 ${['dues','membership_payments','membership_regularizations','payment_requests'].map(child).join('')}
 insert into members(id,member_number,full_name) values('${uid(1)}',1,'A'),('${uid(2)}',2,'B'),('${uid(3)}',3,'C'),('${uid(4)}',4,'D');
 insert into membership_payments values('${uid(2)}',12); insert into dues values('${uid(2)}',12);`);
 await db.exec(fs.readFileSync(path.resolve(__dirname,'../supabase/migrations/20261230110000_archive_removed_members.sql'),'utf8'));
 const remove = n => db.query('select admin_delete_member_and_resequence($1)',[uid(n)]);
 const numbers = async()=>(await db.query('select full_name n,member_number x from members order by full_name')).rows.map(r=>r.n+r.x).join(' ');

 await assert.rejects(remove(2),/Apenas administradores/);
 await db.exec(`select set_config('request.jwt.claims','{"app_metadata":{"role":"admin"}}',false)`);
 await remove(2);
 assert.equal(await numbers(),'A1 Bnull C2 D3');
 const b = (await db.query('select * from members where id=$1',[uid(2)])).rows[0];
 assert.deepEqual([b.status,b.former_member_number,b.account_enabled,b.card_enabled],['inactive',2,false,false]);
 assert.equal((await db.query('select sum(amount)::int s from membership_payments')).rows[0].s,12);
 await assert.rejects(remove(2),/já não tem número/);
 assert.equal(await numbers(),'A1 Bnull C2 D3');
 await assert.rejects(db.query('delete from members where id=$1',[uid(2)]),/foreign key/);
 await remove(4); await remove(1);
 assert.equal(await numbers(),'Anull Bnull C1 Dnull');
 await db.close();
 console.log('Retirar sócio: numeração seguida, ficha e pagamentos preservados: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
