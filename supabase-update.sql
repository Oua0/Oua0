-- 第二步更新：买家查询订单 + 新订单手机提醒。在 Supabase SQL Editor 整段粘贴运行（可重复运行）。
-- ★ 把下面第 1 处的 SendKey 换成你自己的（见 设置说明.md 第 5 步）★

create extension if not exists pg_net with schema extensions;

-- 1) 订单表加两列：发货内容（卡密）、发货时间
alter table public.orders add column if not exists delivery text;
alter table public.orders add column if not exists done_at  timestamptz;

-- 2) 买家查询：必须输入完整订单号；只返回这一单的状态，联系方式打码，不返回截图
create or replace function public.query_order(p_order_no text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_no text := upper(trim(coalesce(p_order_no, '')));
  o public.orders;
begin
  if v_no !~ '^[0-9]{8}-[A-Z0-9]{6}$' then return null; end if;
  select * into o from public.orders where order_no = v_no;
  if not found then return null; end if;
  return jsonb_build_object(
    'order_no', o.order_no,
    'product', o.product,
    'plan', o.plan,
    'price', o.price,
    'status', o.status,
    'created_at', o.created_at,
    'done_at', o.done_at,
    'contact_type', o.contact_type,
    'contact_mask', left(o.contact, 1) || '***',
    'delivery', case when o.status = 'done' then o.delivery else null end
  );
end $$;
revoke all on function public.query_order(text) from public;
grant execute on function public.query_order(text) to anon, authenticated;

-- 3) 手机提醒：有新订单时通过 Server酱 推送到你的微信
create table if not exists public.shop_secrets (k text primary key, v text not null);
alter table public.shop_secrets enable row level security;
revoke all on public.shop_secrets from anon, authenticated;

-- ★ 第 1 处：把引号里的文字换成你的 Server酱 SendKey（形如 SCT123456Txxxxxxxx）
insert into public.shop_secrets (k, v) values ('serverchan_key', '在这里粘贴SendKey')
on conflict (k) do update set v = excluded.v;

create or replace function public.notify_new_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_key text;
begin
  select v into v_key from public.shop_secrets where shop_secrets.k = 'serverchan_key';
  if v_key is null or v_key like '在这里%' then return new; end if;
  begin
    perform net.http_post(
      url := 'https://sctapi.ftqq.com/' || v_key || '.send',
      body := jsonb_build_object(
        'title', '新订单 ' || new.price || ' 元',
        'desp', '订单号：' || new.order_no || E'\n\n商品：' || new.product || E'\n\n规格：' || new.plan || E'\n\n' || new.contact_type || '：' || new.contact
      ),
      headers := '{"Content-Type":"application/json"}'::jsonb
    );
  exception when others then null;  -- 推送失败也不能影响买家下单
  end;
  return new;
end $$;

drop trigger if exists trg_notify_new_order on public.orders;
create trigger trg_notify_new_order after insert on public.orders
for each row execute function public.notify_new_order();
