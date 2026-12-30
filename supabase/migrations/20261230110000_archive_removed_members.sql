-- Retirar um sócio passa a arquivar a ficha: os seguintes continuam a baixar um número,
-- mas pessoa, quotas e pagamentos ficam guardados.
alter table public.members add column if not exists former_member_number integer;
comment on column public.members.former_member_number is 'Número que o sócio tinha quando foi retirado.';

alter table public.dues drop constraint dues_member_id_fkey,
 add constraint dues_member_id_fkey foreign key (member_id) references public.members(id) on delete restrict;
alter table public.membership_payments drop constraint membership_payments_member_id_fkey,
 add constraint membership_payments_member_id_fkey foreign key (member_id) references public.members(id) on delete restrict;
alter table public.membership_regularizations drop constraint membership_regularizations_member_id_fkey,
 add constraint membership_regularizations_member_id_fkey foreign key (member_id) references public.members(id) on delete restrict;
alter table public.payment_requests drop constraint payment_requests_member_id_fkey,
 add constraint payment_requests_member_id_fkey foreign key (member_id) references public.members(id) on delete restrict;

-- Mantém o nome para o site já publicado continuar a funcionar.
create or replace function public.admin_delete_member_and_resequence(target_member_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  removed_number integer;
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role','') <> 'admin' then
    raise exception 'Apenas administradores podem remover sócios';
  end if;

  select member_number into removed_number
  from public.members
  where id = target_member_id
  for update;

  if not found then
    raise exception 'Sócio não encontrado';
  end if;
  if removed_number is null then
    raise exception 'Este sócio já não tem número atribuído';
  end if;

  update public.members
    set status = 'inactive', former_member_number = removed_number, member_number = null,
        account_enabled = false, card_enabled = false, updated_at = now()
    where id = target_member_id;

  update public.members
    set member_number = -member_number
    where member_number > removed_number;

  update public.members
    set member_number = (-member_number) - 1,
        updated_at = now()
    where member_number < 0;
end;
$function$;
