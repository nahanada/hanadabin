-- ログイン済みの配信者がテーブルを操作できるようにする権限（RLSと併用。行の制限は0001のポリシーで行う）
grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.listeners, public.gachas, public.prizes to authenticated;
grant select on public.draws to authenticated;
