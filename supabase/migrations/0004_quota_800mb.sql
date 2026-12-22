-- 配信者ごとの保存上限を 800MB にする（画像を元のファイルのまま保存するため）。
-- Supabase の SQL Editor に貼り付けて実行する。
alter table public.profiles alter column quota_bytes set default 838860800;
update public.profiles set quota_bytes = 838860800 where quota_bytes = 209715200;
