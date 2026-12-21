-- はなだ便 初期スキーマ
-- Supabase の SQL Editor に貼り付けて実行する（または supabase db push）。

create extension if not exists pgcrypto;

-- ───────────────────────── テーブル ─────────────────────────

-- 配信者ごとの設定（保存容量の上限など）
create table public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  quota_bytes bigint not null default 209715200,  -- 200MB。配信者ごとの景品ファイル容量の上限
  created_at  timestamptz not null default now()
);

-- リスナー名簿（ガチャをまたいで共通。1人につき恒久の専用URLトークンを1つ持つ）
create table public.listeners (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  memo         text not null default '' check (char_length(memo) <= 500),
  access_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  created_at   timestamptz not null default now()
);
create index on public.listeners (owner_id);

-- ガチャ（企画）
create table public.gachas (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  show_rates  boolean not null default false,       -- 排出率をリスナーに公開するか
  status      text not null default 'active' check (status in ('active', 'closed')),
  created_at  timestamptz not null default now()
);
create index on public.gachas (owner_id);

-- 景品
create table public.prizes (
  id                uuid primary key default gen_random_uuid(),
  gacha_id          uuid not null references public.gachas(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,
  kind              text not null check (kind in ('image', 'audio', 'video', 'text')),
  name              text not null check (char_length(name) between 1 and 80),
  rarity            text not null default 'N' check (rarity in ('UR', 'SSR', 'SR', 'R', 'N')),
  weight            numeric not null default 1 check (weight >= 0),   -- 排出率（相対値。合計は100でなくてよい）
  slot              text not null default 'normal' check (slot in ('normal', 'special')),
  max_total         integer check (max_total is null or max_total >= 1),         -- 全体の排出上限。null=無制限
  max_per_listener  integer check (max_per_listener is null or max_per_listener >= 1), -- 1人あたりの上限。null=無制限
  source            text not null default 'storage' check (source in ('storage', 'drive', 'external')),
  file_path         text,                 -- storage の場合は bucket 'prizes' 内のパス。external は URL
  thumb_path        text,
  file_size         bigint not null default 0,
  text_body         text check (text_body is null or char_length(text_body) <= 5000),
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  check (kind <> 'text' or text_body is not null),
  check (kind = 'text' or file_path is not null)
);
create index on public.prizes (gacha_id);
create index on public.prizes (owner_id);

-- 抽選履歴（追記のみ。景品名などは後から変わっても履歴で追えるよう、景品への参照を持つ）
create table public.draws (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  gacha_id    uuid not null references public.gachas(id) on delete cascade,
  listener_id uuid not null references public.listeners(id) on delete cascade,
  prize_id    uuid not null references public.prizes(id) on delete cascade,
  batch_id    uuid not null,               -- 1回の「引く」操作でまとめた単位
  drawn_at    timestamptz not null default now(),
  claimed_at  timestamptz
);
create index on public.draws (listener_id, drawn_at desc);
create index on public.draws (gacha_id);
create index on public.draws (prize_id);

-- ───────────────────────── 新規ユーザー → profiles 自動作成 ─────────────────────────

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── 容量上限チェック ─────────────────────────

create function public.enforce_quota() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  used  bigint;
  quota bigint;
begin
  if new.source <> 'storage' then return new; end if;
  select coalesce(sum(file_size), 0) into used
    from public.prizes
   where owner_id = new.owner_id and source = 'storage' and id <> new.id;
  select quota_bytes into quota from public.profiles where user_id = new.owner_id;
  if used + new.file_size > coalesce(quota, 0) then
    raise exception 'storage quota exceeded' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger prizes_quota
  before insert or update of file_size, source on public.prizes
  for each row execute function public.enforce_quota();

-- ───────────────────────── RLS（配信者は自分のデータだけ） ─────────────────────────

alter table public.profiles  enable row level security;
alter table public.listeners enable row level security;
alter table public.gachas    enable row level security;
alter table public.prizes    enable row level security;
alter table public.draws     enable row level security;

create policy profiles_select on public.profiles for select to authenticated using (user_id = auth.uid());

create policy listeners_all on public.listeners for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy gachas_all on public.gachas for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- prizes: 自分のガチャにだけ追加でき、owner_id を偽装できない
create policy prizes_all on public.prizes for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.gachas g where g.id = gacha_id and g.owner_id = auth.uid())
  );

-- draws: 配信者は閲覧と受け取り状況の更新のみ。追加・削除は draw_gacha() 経由のみ
create policy draws_select on public.draws for select to authenticated using (owner_id = auth.uid());

revoke insert, update, delete on public.draws from authenticated;
revoke all on public.draws from anon;
revoke all on public.listeners, public.gachas, public.prizes, public.profiles from anon;

-- ───────────────────────── 抽選（サーバー側） ─────────────────────────

-- 今引ける景品（上限に達していないもの）。排出上限・1人あたり上限を満たすものだけを返す。
-- 上限に達した景品が候補から外れるので、確率は残りの景品へ自動で按分される。
create function public.eligible_prizes(p_gacha_id uuid, p_listener_id uuid)
returns table (id uuid, weight numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.weight
    from public.prizes p
   where p.gacha_id = p_gacha_id
     and p.weight > 0
     and (p.max_total is null
          or (select count(*) from public.draws d where d.prize_id = p.id) < p.max_total)
     and (p.max_per_listener is null
          or (select count(*) from public.draws d
               where d.prize_id = p.id and d.listener_id = p_listener_id) < p.max_per_listener);
$$;
revoke all on function public.eligible_prizes(uuid, uuid) from public, anon, authenticated;

-- 配信者がリスナーを選んで p_count 回引く。結果の draws を返す。
create function public.draw_gacha(p_gacha_id uuid, p_listener_id uuid, p_count integer)
returns setof public.draws
language plpgsql security definer set search_path = public as $$
declare
  v_uid      uuid := auth.uid();
  v_batch    uuid := gen_random_uuid();
  v_token    text;
  v_total    numeric;
  v_pick     numeric;
  v_prize_id uuid;
  v_row      public.draws;
  i          integer;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_count is null or p_count < 1 or p_count > 100 then
    raise exception 'count must be between 1 and 100' using errcode = '22023';
  end if;

  -- ガチャを行ロックして、同時実行による上限超過を防ぐ
  perform 1 from public.gachas
   where id = p_gacha_id and owner_id = v_uid and status = 'active' for update;
  if not found then raise exception 'gacha not found or closed' using errcode = 'P0002'; end if;

  select access_token into v_token from public.listeners where id = p_listener_id and owner_id = v_uid;
  if v_token is null then raise exception 'listener not found' using errcode = 'P0002'; end if;

  for i in 1..p_count loop
    select coalesce(sum(e.weight), 0) into v_total from public.eligible_prizes(p_gacha_id, p_listener_id) e;
    if v_total <= 0 then
      if i = 1 then raise exception 'no prizes available' using errcode = 'P0002'; end if;
      exit;  -- 途中で出せる景品がなくなったら、ここまでの結果を返す
    end if;

    v_pick := random() * v_total;
    select t.id into v_prize_id
      from (select e.id, sum(e.weight) over (order by e.id) as cum
              from public.eligible_prizes(p_gacha_id, p_listener_id) e) t
     where t.cum > v_pick
     order by t.cum
     limit 1;

    insert into public.draws (owner_id, gacha_id, listener_id, prize_id, batch_id)
    values (v_uid, p_gacha_id, p_listener_id, v_prize_id, v_batch)
    returning * into v_row;
    return next v_row;
  end loop;

  -- リスナーの画面へ即時通知（失敗しても抽選結果には影響させない）
  begin
    perform realtime.send(jsonb_build_object('batch_id', v_batch), 'draw', 'listener:' || v_token, false);
  exception when others then
    null;
  end;
  return;
end $$;

revoke all on function public.draw_gacha(uuid, uuid, integer) from public, anon;
grant execute on function public.draw_gacha(uuid, uuid, integer) to authenticated;

-- ───────────────────────── リスナー向け（ログイン不要・専用URLのトークンで取得） ─────────────────────────

-- リスナーの獲得景品を全企画分まとめて返す
create function public.get_listener_view(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_listener public.listeners;
  v_result   jsonb;
begin
  select * into v_listener from public.listeners where access_token = p_token;
  if not found then return null; end if;

  select jsonb_build_object(
    'listener', jsonb_build_object('name', v_listener.name),
    'draws', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'drawn_at', d.drawn_at,
        'claimed_at', d.claimed_at,
        'batch_id', d.batch_id,
        'gacha', jsonb_build_object('id', g.id, 'title', g.title),
        'prize', jsonb_build_object(
          'id', p.id, 'kind', p.kind, 'name', p.name, 'rarity', p.rarity,
          'source', p.source, 'file_path', p.file_path, 'thumb_path', p.thumb_path,
          'text_body', p.text_body)
      ) order by d.drawn_at desc)
      from public.draws d
      join public.prizes p on p.id = d.prize_id
      join public.gachas g on g.id = d.gacha_id
     where d.listener_id = v_listener.id), '[]'::jsonb),
    -- 排出率を公開しているガチャのみ、景品と確率（現在の残りに関係ない設定値の割合）を返す
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'gacha_id', g.id,
        'prizes', (
          select jsonb_agg(jsonb_build_object('name', x.name, 'rarity', x.rarity, 'percent', x.pct)
                           order by x.sort_order, x.created_at)
            from (select p.name, p.rarity, p.sort_order, p.created_at,
                         round(p.weight / nullif(sum(p.weight) over (), 0) * 100, 2) as pct
                    from public.prizes p where p.gacha_id = g.id) x)))
        from public.gachas g
       where g.show_rates
         and g.id in (select d.gacha_id from public.draws d where d.listener_id = v_listener.id)), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- 受け取り済みにする（リスナー本人のトークンが必要）
create function public.mark_claimed(p_token text, p_draw_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  update public.draws d set claimed_at = coalesce(d.claimed_at, now())
    from public.listeners l
   where d.id = p_draw_id and l.id = d.listener_id and l.access_token = p_token
  returning d.id into v_id;
  return v_id is not null;
end $$;

revoke all on function public.get_listener_view(text), public.mark_claimed(text, uuid) from public;
grant execute on function public.get_listener_view(text), public.mark_claimed(text, uuid) to anon, authenticated;

-- 休眠対策: 定期実行から呼ぶだけの軽い関数（Supabaseの一時停止を避ける）
create function public.keepalive() returns timestamptz
language sql stable security definer set search_path = public as $$
  select now() from public.profiles limit 1;
$$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

-- ───────────────────────── ストレージ（景品ファイル） ─────────────────────────
-- 公開バケット + 推測不能なファイル名（<配信者ID>/<ランダムUUID>.<拡張子>）。
-- ファイルのパスは、そのリスナーが当てた景品の get_listener_view() でしか分からない。

insert into storage.buckets (id, name, public, file_size_limit)
values ('prizes', 'prizes', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

create policy prizes_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'prizes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy prizes_update on storage.objects for update to authenticated
  using (bucket_id = 'prizes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy prizes_delete on storage.objects for delete to authenticated
  using (bucket_id = 'prizes' and (storage.foldername(name))[1] = auth.uid()::text);
