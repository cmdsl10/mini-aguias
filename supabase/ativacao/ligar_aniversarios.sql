-- Liga o email de aniversário às fichas que vieram desligadas da importação. NÃO aplicado.
-- O gatilho só deixa a administração mexer neste campo; suspendê-lo aqui exige o sim explícito do Miguel.
-- Fichas alteradas depois de 31/12/2026 10:12 ficam como estão, para respeitar quem entretanto pedir para não receber.
begin;
alter table public.members disable trigger trg_protect_member_sensitive_fields;
update public.members set birthday_email_enabled=true
 where not birthday_email_enabled and updated_at<'2026-12-31 10:12:00+00';
alter table public.members enable trigger trg_protect_member_sensitive_fields;
commit;
