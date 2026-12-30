-- A conta só é ligada à ficha com o email confirmado. Quem confirma depois é ligado
-- no primeiro início de sessão por claim_my_member_account().
create or replace function private.link_member_account()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'auth', 'private'
as $function$
begin
 if new.email is not null and new.email_confirmed_at is not null then
  update public.members set user_id=new.id,updated_at=now()
  where user_id is null and account_enabled=true and email is not null
  and lower(trim(email))=lower(trim(new.email));
 end if;
 return new;
end $function$;

-- Desliga as contas já ligadas sem confirmação, exceto as convidadas pela direção.
-- O trigger protect_member_sensitive_fields exige o papel admin para alterar user_id.
do $$
declare anterior text := coalesce(current_setting('request.jwt.claims',true),'');
begin
 perform set_config('request.jwt.claims','{"app_metadata":{"role":"admin"}}',true);
 update public.members m set user_id=null,updated_at=now()
 from auth.users u
 where u.id=m.user_id and u.email_confirmed_at is null and u.invited_at is null;
 perform set_config('request.jwt.claims',anterior,true);
end $$;
