-- 在 Supabase SQL Editor 运行一次；只允许设置说明中的管理员删除订单及关联付款截图。
-- 可重复执行。必须先运行 supabase-setup.sql。
drop policy if exists "admin delete orders" on public.orders;
create policy "admin delete orders" on public.orders
  for delete to authenticated using (public.is_shop_admin());
grant delete on public.orders to authenticated;

drop policy if exists "admin delete receipt" on storage.objects;
create policy "admin delete receipt" on storage.objects
  for delete to authenticated using (bucket_id = 'receipts' and public.is_shop_admin());
