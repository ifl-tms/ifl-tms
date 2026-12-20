-- Security hardening from the Supabase advisor: fixed search_path on trigger helpers,
-- and signed-out visitors cannot call the security-definer helpers.
alter function app.block_audit_changes() set search_path = public;
alter function app.touch_updated_at() set search_path = public;
alter function app.billable_wait_hours(int, int, int) set search_path = public;
alter function app.order_lock() set search_path = public;
alter function app.block_delete() set search_path = public;
revoke execute on function public.customer_exposure(uuid) from public, anon;
revoke execute on function public.my_permissions() from public, anon;
grant execute on function public.customer_exposure(uuid) to authenticated;
grant execute on function public.my_permissions() to authenticated;
