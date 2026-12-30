-- Aplicar só depois de publicar o index.html que pede PLAYER_COLUMNS: select('*') passa a ser recusado.
-- As datas ficam guardadas, acessíveis apenas no painel do Supabase.
revoke select on public.players from anon, authenticated;
grant select (id,team_id,season_id,full_name,shirt_number,position,member_type,photo_url,bio,active,sort_order,created_at,updated_at)
 on public.players to anon, authenticated;
