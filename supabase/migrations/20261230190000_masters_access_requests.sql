-- Pedidos de acesso Masters: cada linha é um pedido por decidir; aceitar ou recusar apaga-a.
create table public.masters_access_requests(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 80),
  created_account boolean not null,
  created_at timestamptz not null default now()
);
alter table public.masters_access_requests enable row level security;
-- Sem políticas: só a função do servidor escreve; a direção lê por masters_pending_requests().
revoke all on public.masters_access_requests from public, anon, authenticated;
grant select, insert, delete on public.masters_access_requests to service_role;

create function public.masters_request_lookup(p_email text)
returns table(user_id uuid, confirmed boolean, recent_link boolean, pending boolean, busy boolean)
language sql stable security definer set search_path to ''
as $function$
  select u.id, u.email_confirmed_at is not null,
    coalesce(greatest(u.confirmation_sent_at,u.invited_at,u.recovery_sent_at)>now()-interval '24 hours',false),
    exists(select 1 from public.masters_access_requests r where r.user_id=u.id),
    -- shortcut: limite global e não por pessoa, rever se alguém bloquear os pedidos de propósito
    (select count(*)>=60 or count(*) filter(where r.created_at>now()-interval '10 minutes')>=20 from public.masters_access_requests r)
  from (select 1) one left join auth.users u on lower(trim(u.email))=lower(trim(p_email))
  limit 1;
$function$;
revoke all on function public.masters_request_lookup(text) from public, anon, authenticated;
grant execute on function public.masters_request_lookup(text) to service_role;

create function public.masters_pending_requests()
returns table(id uuid, name text, email text, created_at timestamptz, player_id uuid, member_number integer, member_name text)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not masters_private.is_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
  return query
  select r.id, r.name, u.email::text, r.created_at,
    (select e.player_id from public.masters_player_emails e where lower(trim(e.email))=lower(trim(u.email)) limit 1),
    m.member_number, m.full_name
  from public.masters_access_requests r join auth.users u on u.id=r.user_id
  left join lateral (select x.member_number, x.full_name from public.members x
    where lower(trim(x.email))=lower(trim(u.email)) and x.status='active' and x.account_enabled is not false
    order by x.member_number limit 1) m on true
  order by r.created_at;
end;
$function$;
revoke all on function public.masters_pending_requests() from public, anon;
grant execute on function public.masters_pending_requests() to authenticated;

-- Guarda o email e a conta no atleta escolhido, tudo ou nada.
create function public.link_masters_request(p_request uuid, p_player uuid)
returns void
language plpgsql security definer set search_path to ''
as $function$
declare
  v_user uuid;
  v_email text;
begin
  if not masters_private.is_admin() then raise exception 'Forbidden' using errcode='42501'; end if;
  select u.id, lower(trim(u.email)) into v_user, v_email
  from public.masters_access_requests r join auth.users u on u.id=r.user_id where r.id=p_request;
  if not found then raise exception 'request_not_found'; end if;
  perform 1 from public.masters_players where id=p_player and active for update;
  if not found then raise exception 'player_not_found'; end if;
  if exists(select 1 from public.masters_players p join auth.users o on o.id=p.auth_user_id
     where p.id=p_player and o.id<>v_user and o.email_confirmed_at is not null) then
    raise exception 'player_has_account';
  end if;
  if exists(select 1 from public.masters_player_emails where player_id<>p_player and lower(trim(email))=v_email)
     or exists(select 1 from public.masters_players where id<>p_player and auth_user_id=v_user) then
    raise exception 'email_in_use';
  end if;
  insert into public.masters_player_emails(player_id,email) values(p_player,v_email)
  on conflict(player_id) do update set email=excluded.email;
  update public.masters_players set auth_user_id=v_user where id=p_player and auth_user_id is distinct from v_user;
end;
$function$;
revoke all on function public.link_masters_request(uuid,uuid) from public, anon;
grant execute on function public.link_masters_request(uuid,uuid) to authenticated;
