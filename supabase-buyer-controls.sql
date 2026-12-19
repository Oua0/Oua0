-- 在 Supabase SQL Editor 执行；需要先运行原 supabase-setup.sql 和 supabase-update.sql。
-- 设备标识为浏览器本地生成的随机 ID 的 SHA-256；不是不可伪造的物理硬件 ID。
alter table public.orders add column if not exists device_id text;
alter table public.orders add column if not exists device_info text;
create index if not exists orders_device_idx on public.orders (device_id);
create table if not exists public.shop_blocked_devices (
  device_id text primary key check (device_id ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.shop_submission_limits (
  device_id text primary key check (device_id ~ '^[0-9a-f]{64}$'),
  last_submitted_at timestamptz not null
);
alter table public.shop_blocked_devices enable row level security;
alter table public.shop_submission_limits enable row level security;
revoke all on public.shop_blocked_devices, public.shop_submission_limits from anon, authenticated;

drop policy if exists "admin view blocked devices" on public.shop_blocked_devices;
drop policy if exists "admin block devices" on public.shop_blocked_devices;
drop policy if exists "admin unblock devices" on public.shop_blocked_devices;
create policy "admin view blocked devices" on public.shop_blocked_devices for select to authenticated using (public.is_shop_admin());
create policy "admin block devices" on public.shop_blocked_devices for insert to authenticated with check (public.is_shop_admin());
create policy "admin unblock devices" on public.shop_blocked_devices for delete to authenticated using (public.is_shop_admin());
grant select, insert, delete on public.shop_blocked_devices to authenticated;
-- 截图只能经完成 Turnstile 验证的 Edge Function 上传；防止绕过订单接口直传垃圾图片。
drop policy if exists "anyone can upload receipt" on storage.objects;

-- 关闭旧的公开订单创建 RPC，否则可绕过封禁和时间限制。
revoke all on function public.submit_order(text,text,numeric,text,text,text) from public, anon, authenticated;

-- 原子校验封禁及 10 分钟冷却，并写入订单；仅 Edge Function 的 service_role 可调用。
create or replace function public.submit_checked_order(
  p_product text, p_plan text, p_price numeric, p_contact_type text,
  p_contact text, p_receipt_path text, p_device_id text, p_device_info text
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_no text; chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int; tries int := 0;
begin
  if p_device_id is null or p_device_id !~ '^[0-9a-f]{64}$' then raise exception 'invalid_device'; end if;
  if p_product is null or length(p_product) not between 1 and 60 then raise exception 'invalid_product'; end if;
  if p_plan is null or length(p_plan) not between 1 and 1000 then raise exception 'invalid_plan'; end if;
  if p_price is null or p_price <= 0 or p_price > 100000 then raise exception 'invalid_price'; end if;
  if p_contact_type not in ('QQ','微信','Telegram','邮箱') then raise exception 'invalid_contact_type'; end if;
  if p_contact is null or length(trim(p_contact)) not between 2 and 100 then raise exception 'invalid_contact'; end if;
  if p_receipt_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then raise exception 'invalid_receipt'; end if;
  -- 按设备串行化并发请求，黑名单写入也用同一把锁。
  perform pg_advisory_xact_lock(hashtextextended(p_device_id, 0));
  if exists (select 1 from public.shop_blocked_devices where device_id = p_device_id) then
    raise exception 'blocked';
  end if;
  if exists (select 1 from public.shop_submission_limits where device_id = p_device_id and last_submitted_at > now() - interval '10 minutes') then
    raise exception 'cooldown';
  end if;
  loop
    v_no := to_char(now() at time zone 'Asia/Shanghai', 'YYYYMMDD') || '-';
    for i in 1..6 loop v_no := v_no || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    begin
      insert into public.orders (order_no, product, plan, price, contact_type, contact, receipt_path, device_id, device_info)
      values (v_no, trim(p_product), trim(p_plan), p_price, p_contact_type, trim(p_contact), p_receipt_path, p_device_id, left(coalesce(p_device_info,''), 200));
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 8 then raise; end if;
    end;
  end loop;
  insert into public.shop_submission_limits(device_id, last_submitted_at) values (p_device_id, now())
    on conflict (device_id) do update set last_submitted_at = excluded.last_submitted_at;
  return v_no;
end $$;
revoke all on function public.submit_checked_order(text,text,numeric,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_checked_order(text,text,numeric,text,text,text,text,text) to service_role;

-- 封禁由管理员通过受限 RPC 进行，使用锁避免与提交竞态。
create or replace function public.set_shop_device_block(p_device_id text, p_blocked boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_shop_admin() then raise exception 'not_admin'; end if;
  if p_device_id is null or p_device_id !~ '^[0-9a-f]{64}$' then raise exception 'invalid_device'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_device_id, 0));
  if p_blocked then
    insert into public.shop_blocked_devices(device_id) values (p_device_id) on conflict do nothing;
  else
    delete from public.shop_blocked_devices where device_id = p_device_id;
  end if;
  return true;
end $$;
revoke all on function public.set_shop_device_block(text,boolean) from public, anon;
grant execute on function public.set_shop_device_block(text,boolean) to authenticated;
