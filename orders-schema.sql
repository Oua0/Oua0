-- Supabase Dashboard > SQL Editor 中运行一次
create table if not exists public.orders (
 id bigint generated always as identity primary key,
 order_no text not null unique,
 product text not null check (product in ('CZK','Sacred Modz','ASHESZ','FKER')),
 contact text not null,
 payment_ref text not null,
 note text not null default '',
 status text not null default 'pending',
 created_at timestamptz not null default now()
);
alter table public.orders enable row level security;
-- 不创建 anon/authenticated policy；所有访问通过 Vercel API 的服务端密钥。
