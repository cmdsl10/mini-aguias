-- Prepara os emails automáticos. Não agenda nem envia nada: isso está em supabase/ativacao/agendar_emails.sql.
begin;
-- O site já gravava avisos de quota, mas a base recusava-os: faltava o tipo e o estado inicial era inválido.
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.email_queue'::regclass and contype='c'
   and (pg_get_constraintdef(oid) like '%email_type%' or pg_get_constraintdef(oid) like '%status%')
 loop execute format('alter table public.email_queue drop constraint %I',c.conname); end loop;
end $$;
alter table public.email_queue
 add constraint email_queue_email_type_check check (email_type in ('birthday','membership_approved','account_invitation','dues_reminder')),
 add constraint email_queue_status_check check (status in ('queued','sending','sent','failed')),
 alter column status set default 'queued';
-- Trava de segurança contra avisos repetidos no mesmo dia.
create unique index email_queue_once_a_day on public.email_queue(member_id,email_type,((scheduled_for at time zone 'UTC')::date))
 where email_type in ('birthday','dues_reminder') and status<>'failed';

create or replace function public.queue_today_birthday_emails(p_date date default (now() at time zone 'Europe/Lisbon')::date)
returns integer language plpgsql security definer set search_path='public' as $$
declare n integer;
begin
 insert into email_queue(member_id,recipient_email,email_type,subject,body,status,scheduled_for)
 select m.id,trim(m.email),'birthday','Feliz aniversário!',
  'Olá '||split_part(trim(m.full_name),' ',1)||E',\n\nO Grupo Desportivo Mini-Águias deseja-te um feliz aniversário e um excelente dia!\n\nG.D. Mini-Águias\nUm Clube. Uma Família. Uma Paixão.\n\nSe não quiseres receber estes emails, responde a dizer.',
  'queued',(p_date+time '09:00') at time zone 'Europe/Lisbon'
 from members m
 where m.status='active' and m.birthday_email_enabled and nullif(trim(m.email),'') is not null
  and (to_char(m.birth_date,'MMDD')=to_char(p_date,'MMDD')
   -- Quem nasceu a 29/02 recebe a 28/02 nos anos comuns.
   or (to_char(m.birth_date,'MMDD')='0229' and to_char(p_date,'MMDD')='0228' and to_char(p_date+1,'MMDD')='0301'))
  and not exists(select 1 from email_queue q where q.member_id=m.id and q.email_type='birthday' and q.status<>'failed'
   and (q.scheduled_for at time zone 'Europe/Lisbon')::date=p_date)
 on conflict do nothing;
 get diagnostics n=row_count; return n;
end $$;

-- A quota fica em atraso no dia a seguir ao fim do período pago de cada sócio (regra do clube, sem tolerância).
-- Sai um aviso nesse dia e um segundo 60 dias depois, se continuar por pagar. Quem já está em atraso entra na mesma regra.
-- Quem não tem nenhum pagamento registado fica de fora: o clube não sabe se deve.
create function public.queue_due_reminders(p_date date default (now() at time zone 'Europe/Lisbon')::date,p_manual boolean default false,p_member uuid default null)
returns integer language plpgsql security definer set search_path='public' as $$
declare n integer;
begin
 insert into email_queue(member_id,recipient_email,email_type,subject,body,status,scheduled_for)
 select m.id,trim(m.email),'dues_reminder','Quota por regularizar · G.D. Mini-Águias',
  'Olá '||split_part(trim(m.full_name),' ',1)||E',\n\nSegundo os nossos registos, a tua quota está paga até '||to_char(paid.until,'DD/MM/YYYY')||E'. Podes regularizá-la junto da direção.\n\nSe já pagaste, responde a este email para corrigirmos o registo.\n\nObrigado pelo apoio,\nG.D. Mini-Águias\n\nSe não quiseres receber estes avisos, responde a dizer.',
  'queued',case when p_manual then now() else (p_date+time '09:00') at time zone 'Europe/Lisbon' end
 from members m
 cross join lateral (select greatest(
   (select make_date(max(r.paid_through_year),12,31) from membership_regularizations r where r.member_id=m.id),
   (select max(p.coverage_end) from membership_payments p where p.member_id=m.id),
   (select make_date(max(d.year),12,31) from dues d where d.member_id=m.id and d.status in ('paid','exempt'))) as until) paid
 cross join lateral (select
   max(q.scheduled_for) filter (where q.status<>'failed') as last,
   count(*) filter (where q.status<>'failed' and q.scheduled_for::date>paid.until) as reminders,
   count(*) filter (where q.status='failed' and q.scheduled_for>p_date-30) as failures
   from email_queue q where q.member_id=m.id and q.email_type='dues_reminder') sent
 where m.status='active' and m.email_reminders_enabled and nullif(trim(m.email),'') is not null
  and (p_member is null or m.id=p_member) and paid.until<p_date
  and (sent.last is null or sent.last<p_date-case when p_manual then 30 else 60 end)
  -- Um endereço que falha três vezes num mês deixa de ser tentado.
  and (p_manual or (sent.reminders<2 and sent.failures<3))
 on conflict do nothing;
 get diagnostics n=row_count; return n;
end $$;

create function public.admin_queue_due_reminders(p_member uuid default null)
returns integer language plpgsql security definer set search_path='public' as $$
begin
 if coalesce(auth.jwt()->'app_metadata'->>'role','')<>'admin' then raise exception 'Apenas administradores.'; end if;
 return queue_due_reminders(p_manual=>true,p_member=>p_member);
end $$;
revoke all on function public.queue_today_birthday_emails(date),public.queue_due_reminders(date,boolean,uuid),public.admin_queue_due_reminders(uuid) from public,anon,authenticated;
grant execute on function public.queue_today_birthday_emails(date),public.queue_due_reminders(date,boolean,uuid) to service_role;
grant execute on function public.admin_queue_due_reminders(uuid) to authenticated;
commit;
