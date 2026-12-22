-- 排出率を「レア度ごとの％（N は残り）」に変更する。
-- 抽選: レア度を確率で選び、そのレア度の中からは均等に選ぶ（はなだガチャツールと同じ方式）。
-- Supabase の SQL Editor に貼り付けて実行する。何度実行しても同じ結果になる。

alter table public.gachas
  add column if not exists rates jsonb not null default '{"UR":1,"SSR":4,"SR":15,"R":30}';

create or replace function public.rarity_rate(p_rates jsonb, p_rarity text)
returns numeric language sql immutable set search_path = public as $$
  select case when p_rarity = 'N'
    then greatest(0, 100 - coalesce((p_rates->>'UR')::numeric, 0) - coalesce((p_rates->>'SSR')::numeric, 0)
                        - coalesce((p_rates->>'SR')::numeric, 0) - coalesce((p_rates->>'R')::numeric, 0))
    else greatest(0, coalesce((p_rates->>p_rarity)::numeric, 0))
  end;
$$;

-- 引ける景品と、その1個あたりの重み。候補が無いレア度の確率は、残りのレア度へ自動で按分される。
-- 候補のレア度がすべて0%のときは、全景品を均等に扱う。
create or replace function public.eligible_prizes(p_gacha_id uuid, p_listener_id uuid)
returns table (id uuid, weight numeric)
language sql stable security definer set search_path = public as $$
  with e as (
    select p.id,
           public.rarity_rate(g.rates, p.rarity) / count(*) over (partition by p.rarity) as w
      from public.prizes p
      join public.gachas g on g.id = p.gacha_id
     where p.gacha_id = p_gacha_id
       and (p.max_total is null
            or (select count(*) from public.draws d where d.prize_id = p.id) < p.max_total)
       and (p.max_per_listener is null
            or (select count(*) from public.draws d
                 where d.prize_id = p.id and d.listener_id = p_listener_id) < p.max_per_listener)
  ), f as (
    select e.id, case when sum(e.w) over () > 0 then e.w else 1 end as w from e
  )
  select f.id, f.w from f where f.w > 0;
$$;
revoke all on function public.eligible_prizes(uuid, uuid) from public, anon, authenticated;

create or replace function public.get_listener_view(p_token text)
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
            from (select y.name, y.rarity, y.sort_order, y.created_at,
                         round(coalesce(y.w / nullif(sum(y.w) over (), 0), 1.0 / count(*) over ()) * 100, 2) as pct
                    from (select p.name, p.rarity, p.sort_order, p.created_at,
                                 public.rarity_rate(g.rates, p.rarity) / count(*) over (partition by p.rarity) as w
                            from public.prizes p where p.gacha_id = g.id) y) x)))
        from public.gachas g
       where g.show_rates
         and g.id in (select d.gacha_id from public.draws d where d.listener_id = v_listener.id)), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;
