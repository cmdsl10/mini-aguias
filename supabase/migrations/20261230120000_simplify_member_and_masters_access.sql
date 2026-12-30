-- O email registado pela direção é a autoridade: quem provar que é dono dele entra.

-- 1) Se a direção mudou o email da ficha, a conta do email novo substitui a do antigo.
create or replace function private.claim_my_member_account_impl()
returns table(member_id uuid, member_number integer, full_name text)
language plpgsql
security definer
set search_path to 'public', 'auth', 'private'
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_member public.members%rowtype;
begin
  if v_uid is null then raise exception 'authentication_required'; end if;

  select lower(trim(email)) into v_email
  from auth.users
  where id=v_uid and email_confirmed_at is not null;

  if v_email is null or v_email='' then raise exception 'email_missing'; end if;

  select * into v_member
  from public.members
  where lower(trim(email))=v_email
    and status='active'
  order by account_enabled desc nulls last, member_number
  limit 1;

  if not found then raise exception 'member_not_found_for_email'; end if;
  if v_member.account_enabled is false then raise exception 'member_account_disabled'; end if;
  if v_member.user_id is not null and v_member.user_id<>v_uid
     and exists(select 1 from auth.users o where o.id=v_member.user_id and lower(trim(o.email))=v_email) then
    raise exception 'member_account_already_linked';
  end if;

  update public.members
  set user_id=v_uid, updated_at=now()
  where id=v_member.id and user_id is distinct from v_uid;

  return query select v_member.id,v_member.member_number,v_member.full_name;
end;
$function$;

create or replace function public.protect_member_sensitive_fields()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
begin
  -- Alterações administrativas normais.
  if coalesce(auth.jwt()->'app_metadata'->>'role','')='admin' then return new; end if;

  -- Exceção estrita para ligar uma conta: apenas user_id (e updated_at) pode mudar, e o novo
  -- user_id tem de existir em auth.users com o mesmo email da ficha. Trocar uma conta já
  -- ligada só é possível para o próprio, através de claim_my_member_account().
  if new.user_id is distinct from old.user_id
     and new.user_id is not null
     and (old.user_id is null or new.user_id=auth.uid())
     and old.id is not distinct from new.id
     and old.member_number is not distinct from new.member_number
     and old.full_name is not distinct from new.full_name
     and old.birth_date is not distinct from new.birth_date
     and old.email is not distinct from new.email
     and old.status is not distinct from new.status
     and old.joined_at is not distinct from new.joined_at
     and old.card_enabled is not distinct from new.card_enabled
     and old.account_enabled is not distinct from new.account_enabled
     and old.email_reminders_enabled is not distinct from new.email_reminders_enabled
     and old.birthday_email_enabled is not distinct from new.birthday_email_enabled
     and exists(select 1 from auth.users u where u.id=new.user_id and lower(trim(u.email))=lower(trim(old.email)))
  then return new; end if;

  if auth.uid() is null or old.user_id is distinct from auth.uid() then
    raise exception 'Not allowed';
  end if;
  if old.id is distinct from new.id
     or old.user_id is distinct from new.user_id
     or old.member_number is distinct from new.member_number
     or old.full_name is distinct from new.full_name
     or old.birth_date is distinct from new.birth_date
     or old.email is distinct from new.email
     or old.status is distinct from new.status
     or old.joined_at is distinct from new.joined_at
     or old.card_enabled is distinct from new.card_enabled
     or old.account_enabled is distinct from new.account_enabled
     or old.email_reminders_enabled is distinct from new.email_reminders_enabled
     or old.birthday_email_enabled is distinct from new.birthday_email_enabled
  then raise exception 'Only contact details and photo can be changed by the member'; end if;
  return new;
end;
$function$;

-- 2) O atleta fica associado ao entrar; a direção só precisa de guardar o email.
create or replace function public.claim_my_masters_access()
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_player uuid;
begin
  if v_uid is null then return false; end if;
  if exists(select 1 from public.masters_players where auth_user_id=v_uid) then
    return exists(select 1 from public.masters_players where auth_user_id=v_uid and active);
  end if;

  select lower(trim(email)) into v_email from auth.users where id=v_uid and email_confirmed_at is not null;
  -- Um email repetido em dois atletas não associa nenhum.
  select (array_agg(p.id))[1] into v_player
  from public.masters_players p join public.masters_player_emails e on e.player_id=p.id
  where p.active and lower(trim(e.email))=v_email
  having count(*)=1;
  if v_player is null then return false; end if;

  update public.masters_players p set auth_user_id=v_uid
  where p.id=v_player and not exists(
    select 1 from auth.users o where o.id=p.auth_user_id and lower(trim(o.email))=v_email);
  return found;
end;
$function$;
revoke all on function public.claim_my_masters_access() from public, anon;
grant execute on function public.claim_my_masters_access() to authenticated;

-- 3) Situação de cada acesso, só para a administração.
create or replace function public.masters_access_status()
returns table(player_id uuid, state text, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not masters_private.is_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
  return query
  select e.player_id,
    case when u.id is null then 'sem_conta' when u.email_confirmed_at is null then 'por_confirmar' else 'ativo' end,
    u.last_sign_in_at
  from public.masters_player_emails e left join auth.users u on lower(trim(u.email))=lower(trim(e.email));
end;
$function$;
revoke all on function public.masters_access_status() from public, anon;
grant execute on function public.masters_access_status() to authenticated;
