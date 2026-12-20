-- Lets the sign-in page offer "create the owner account" only while nobody has signed up yet.
create or replace function public.setup_needed() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles)
$$;
revoke execute on function public.setup_needed() from public;
grant execute on function public.setup_needed() to anon, authenticated;
