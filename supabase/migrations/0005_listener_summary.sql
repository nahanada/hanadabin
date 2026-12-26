-- 受け取りページの通信量を減らす。
--   ・当選を「ガチャ × 景品」ごとに個数へまとめて返す（回数が増えてもデータが増えない）
--   ・端末に保存した内容と同じなら、中身を返さない
-- 抽選の記録（draws）は変更しない。以前の関数も残す。

create or replace function public.get_listener_summary(p_token text, p_hash text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_listener public.listeners;
  v_body     jsonb;
  v_hash     text;
begin
  select * into v_listener from public.listeners where access_token = p_token;
  if not found then return null; end if;

  select jsonb_build_object(
    'listener', jsonb_build_object('name', v_listener.name),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'count', x.n,
        'drawn_at', x.last_at,
        'gacha', jsonb_build_object('id', g.id, 'title', g.title),
        'prize', jsonb_build_object(
          'id', p.id, 'kind', p.kind, 'name', p.name, 'rarity', p.rarity,
          'source', p.source, 'file_path', p.file_path, 'thumb_path', p.thumb_path,
          'text_body', p.text_body)
      ) order by x.last_at desc, p.sort_order, p.id)
      from (select d.gacha_id, d.prize_id, count(*) as n, max(d.drawn_at) as last_at
              from public.draws d
             where d.listener_id = v_listener.id
             group by d.gacha_id, d.prize_id) x
      join public.prizes p on p.id = x.prize_id
      join public.gachas g on g.id = x.gacha_id), '[]'::jsonb)
  ) into v_body;

  v_hash := md5(v_body::text);
  if v_hash = p_hash then return jsonb_build_object('same', true); end if;
  return v_body || jsonb_build_object('hash', v_hash);
end $$;

revoke all on function public.get_listener_summary(text, text) from public;
grant execute on function public.get_listener_summary(text, text) to anon, authenticated;
