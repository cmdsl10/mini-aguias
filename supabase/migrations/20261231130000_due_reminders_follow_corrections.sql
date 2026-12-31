-- Como no site: a última correção administrativa substitui os registos anteriores a ela.
create or replace function public.queue_due_reminders(p_date date default (now() at time zone 'Europe/Lisbon')::date,p_manual boolean default false,p_member uuid default null)
returns integer language plpgsql security definer set search_path='public' as $$
declare n integer;
begin
 insert into email_queue(member_id,recipient_email,email_type,subject,body,status,scheduled_for)
 select m.id,trim(m.email),'dues_reminder','Quota por regularizar · G.D. Mini-Águias',
  'Olá '||split_part(trim(m.full_name),' ',1)||E',\n\nSegundo os nossos registos, a tua quota está paga até '||to_char(paid.until,'DD/MM/YYYY')||E'. Podes regularizá-la junto da direção.\n\nSe já pagaste, responde a este email para corrigirmos o registo.\n\nObrigado pelo apoio,\nG.D. Mini-Águias\n\nSe não quiseres receber estes avisos, responde a dizer.',
  'queued',case when p_manual then now() else (p_date+time '09:00') at time zone 'Europe/Lisbon' end
 from members m
 left join lateral (select r.paid_through_year,r.created_at from membership_regularizations r where r.member_id=m.id order by r.id desc limit 1) fix on true
 cross join lateral (select greatest(
   make_date(fix.paid_through_year,12,31),
   (select max(p.coverage_end) from membership_payments p where p.member_id=m.id and (fix.created_at is null or p.created_at>fix.created_at)),
   (select make_date(max(d.year),12,31) from dues d where d.member_id=m.id and d.status in ('paid','exempt') and fix.created_at is null)) as until) paid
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
