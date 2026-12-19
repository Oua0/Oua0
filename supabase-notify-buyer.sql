-- 发货后给买家发邮件提醒（QQ 号 -> QQ号@qq.com；选邮箱 -> 该邮箱）
-- 在 Supabase SQL Editor 整段运行，可重复运行。
-- ★ 把下面 '换成一串随机密码' 改成你自己随便编的一长串字母数字（至少 24 位），
--   并且要和 Edge Function Secret 里的 NOTIFY_SECRET 完全一致。★

create extension if not exists pg_net with schema extensions;
create table if not exists public.shop_secrets (k text primary key, v text not null);
alter table public.shop_secrets enable row level security;
revoke all on public.shop_secrets from anon, authenticated;

insert into public.shop_secrets (k, v) values ('notify_secret', '换成一串随机密码')
on conflict (k) do update set v = excluded.v;

-- ★ 把 项目ref 换成你的（你的网址 https://iupceeglyswycmqdxytb.supabase.co 里的前缀，已填好）
insert into public.shop_secrets (k, v) values ('notify_url', 'https://iupceeglyswycmqdxytb.supabase.co/functions/v1/notify-buyer')
on conflict (k) do update set v = excluded.v;

create or replace function public.notify_buyer_shipped() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_secret text; v_url text;
begin
  if new.contact_type not in ('QQ','邮箱') then return new; end if;
  select v into v_secret from public.shop_secrets where k = 'notify_secret';
  select v into v_url    from public.shop_secrets where k = 'notify_url';
  if v_secret is null or v_secret like '换成%' or v_url is null then return new; end if;
  begin
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('order_no', new.order_no, 'product', new.product, 'plan', new.plan,
                                 'contact_type', new.contact_type, 'contact', new.contact),
      headers := jsonb_build_object('Content-Type','application/json','x-notify-secret', v_secret)
    );
  exception when others then null;  -- 提醒失败不能影响你标记发货
  end;
  return new;
end $$;

drop trigger if exists trg_notify_buyer_shipped on public.orders;
create trigger trg_notify_buyer_shipped after update of status on public.orders
for each row when (old.status is distinct from 'done' and new.status = 'done')
execute function public.notify_buyer_shipped();
