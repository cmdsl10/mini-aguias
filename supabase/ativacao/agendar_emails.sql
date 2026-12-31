-- LIGA os emails automáticos a sócios reais. Correr só com autorização da direção e depois do email de teste.
-- Para desligar: select cron.unschedule('emails-socios');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'emails_cron_key')
 where not exists(select 1 from vault.secrets where name='emails_cron_key');
create or replace function public.email_cron_key_ok(p_key text) returns boolean
language sql stable security definer set search_path='' as
$$select exists(select 1 from vault.decrypted_secrets where name='emails_cron_key' and decrypted_secret=p_key)$$;
revoke all on function public.email_cron_key_ok(text) from public,anon,authenticated;
grant execute on function public.email_cron_key_ok(text) to service_role;
-- Começa só com os aniversários. Para juntar os avisos de quota, depois de conferidas as datas pagas, correr outra vez com "dues":true.
-- 10:00 UTC: 10h em Lisboa no inverno, 11h no verão.
select cron.schedule('emails-socios','0 10 * * *',$$
 select net.http_post(url:='https://dchthzmnldvvwnmhhlvf.supabase.co/functions/v1/send-membership-email',
  headers:=jsonb_build_object('Content-Type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name='emails_cron_key')),
  body:='{"action":"daily","dues":false}'::jsonb,timeout_milliseconds:=120000)$$);
