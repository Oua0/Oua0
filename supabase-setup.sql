-- 在 Supabase 后台 SQL Editor 里整段粘贴运行。
-- ★ 先把下面这一行的邮箱改成你自己的管理员邮箱（第 1 步里创建的那个）★
create or replace function public.is_shop_admin() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'your-admin@example.com'
$$;

-- 订单表
create table if not exists public.orders (
  id           uuid primary key default gen_random_uuid(),
  order_no     text unique not null,
  created_at   timestamptz not null default now(),
  product      text not null,
  plan         text not null,
  price        numeric not null,
  contact_type text not null,
  contact      text not null,
  receipt_path text not null,
  status       text not null default 'new',   -- new 新订单 / done 已发货
  note         text
);

-- 开启行级安全：不写规则 = 任何人（包括买家）都读不到
alter table public.orders enable row level security;

drop policy if exists "admin read orders"   on public.orders;
drop policy if exists "admin update orders" on public.orders;
create policy "admin read orders"   on public.orders for select to authenticated using (public.is_shop_admin());
create policy "admin update orders" on public.orders for update to authenticated using (public.is_shop_admin()) with check (public.is_shop_admin());

-- 创建项目时若没勾选自动开放 API 权限，这里需要手动授权给管理员账号（买家没有任何表权限）
grant usage on schema public to anon, authenticated;
grant select, update on public.orders to authenticated;

-- 买家只能通过这个函数"提交"，函数负责校验并生成订单号，不返回任何别人的数据
create or replace function public.submit_order(
  p_product text, p_plan text, p_price numeric,
  p_contact_type text, p_contact text, p_receipt_path text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_no  text;
  i     int;
  tries int := 0;
begin
  if p_product is null or length(p_product) not between 1 and 60 then raise exception 'bad product'; end if;
  if p_plan is null or length(p_plan) not between 1 and 100 then raise exception 'bad plan'; end if;
  if p_price is null or p_price <= 0 or p_price > 100000 then raise exception 'bad price'; end if;
  if p_contact_type not in ('QQ','微信','Telegram','邮箱') then raise exception 'bad contact type'; end if;
  if p_contact is null or length(trim(p_contact)) not between 2 and 100 then raise exception 'bad contact'; end if;
  if p_receipt_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' then raise exception 'bad receipt'; end if;

  loop
    v_no := to_char(now() at time zone 'Asia/Shanghai', 'YYYYMMDD') || '-';
    for i in 1..6 loop
      v_no := v_no || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    begin
      insert into public.orders (order_no, product, plan, price, contact_type, contact, receipt_path)
      values (v_no, trim(p_product), trim(p_plan), p_price, p_contact_type, trim(p_contact), p_receipt_path);
      return v_no;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 8 then raise; end if;
    end;
  end loop;
end $$;

revoke all on function public.submit_order(text,text,numeric,text,text,text) from public;
grant execute on function public.submit_order(text,text,numeric,text,text,text) to anon, authenticated;

-- 截图存储桶：私有，只收 5MB 以内的 JPG
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

drop policy if exists "anyone can upload receipt" on storage.objects;
drop policy if exists "admin can view receipt"    on storage.objects;
create policy "anyone can upload receipt" on storage.objects for insert to anon, authenticated with check (bucket_id = 'receipts');
create policy "admin can view receipt"    on storage.objects for select to authenticated using (bucket_id = 'receipts' and public.is_shop_admin());
