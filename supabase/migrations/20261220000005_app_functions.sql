-- Read helpers used by the web app. All run with the caller's rights (security invoker),
-- so row-level security still decides what each user can see.

create or replace function public.my_unread_notifications() returns int
language sql stable security invoker set search_path = public as $$
  select count(*)::int from public.notifications n
  where n.resolved_at is null
    and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.profile_id = auth.uid())
$$;

-- Operations dashboard figures for "today" in Toronto time.
create or replace function public.dashboard_stats() returns jsonb
language sql stable security invoker set search_path = public as $$
  with bounds as (
    select (date_trunc('day', now() at time zone 'America/Toronto') at time zone 'America/Toronto') as day_start,
           (date_trunc('week', now() at time zone 'America/Toronto') at time zone 'America/Toronto') as week_start,
           (date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto') as month_start,
           (now() at time zone 'America/Toronto')::date as today
  )
  select jsonb_build_object(
    'booked_today', (select count(*) from orders, bounds where created_at >= day_start and status <> 'cancelled'),
    'dispatched_today', (select count(distinct h.order_id) from order_status_history h, bounds where h.changed_at >= day_start and h.to_status = 'assigned'),
    'completed_today', (select count(*) from orders, bounds where completed_at >= day_start),
    'upcoming_cn', (select count(*) from orders where status = 'upcoming' and rail_company = 'CN'),
    'upcoming_cpkc', (select count(*) from orders where status = 'upcoming' and rail_company = 'CPKC'),
    'available', (select count(*) from orders where status = 'available'),
    'to_dispatch', (select count(*) from orders where status = 'to_dispatch'),
    'in_progress', (select count(*) from orders where status in ('assigned','in_transit','at_terminal','at_customer')),
    'waiting', (select count(*) from orders where status in ('at_terminal','at_customer')),
    'empty_return_pending', (select count(*) from orders where status in ('delivered','empty_return_pending')),
    'ready_to_invoice', (select count(*) from orders where status = 'completed' and invoice_status in ('ready','draft','exception')),
    'lfd_within_2_days', (select count(*) from orders, bounds where last_free_day is not null and last_free_day <= today + 2
                           and status in ('upcoming','available','to_dispatch','assigned')),
    'pending_charges', (select count(*) from load_charges where status = 'pending'),
    'trucks_total', (select count(*) from equipment where type = 'truck' and status <> 'sold' and status <> 'inactive'),
    'trucks_active', (select count(distinct truck_id) from orders where truck_id is not null and status in ('in_transit','at_terminal','at_customer')),
    'trucks_in_repair', (select count(*) from equipment where type = 'truck' and status in ('in_repair','out_of_service')),
    'drivers_active', (select count(*) from drivers where status = 'active'),
    'drivers_on_load', (select count(distinct driver_id) from orders where driver_id is not null and status in ('in_transit','at_terminal','at_customer')),
    'revenue_today', (select coalesce(sum(total_revenue),0) from orders, bounds where completed_at >= day_start and app.has_perm('dashboard.financials')),
    'revenue_week', (select coalesce(sum(total_revenue),0) from orders, bounds where completed_at >= week_start and app.has_perm('dashboard.financials')),
    'revenue_month', (select coalesce(sum(total_revenue),0) from orders, bounds where completed_at >= month_start and app.has_perm('dashboard.financials')),
    'unbilled_revenue', (select coalesce(sum(total_revenue),0) from orders where status = 'completed' and invoice_status in ('ready','draft','exception') and app.has_perm('dashboard.financials'))
  )
$$;

-- Revenue per customer, last 30 days (financial users only).
create or replace function public.revenue_by_customer(p_days int default 30) returns table (customer_id uuid, legal_name text, loads bigint, revenue numeric)
language sql stable security invoker set search_path = public as $$
  select c.id, c.legal_name, count(o.id), coalesce(sum(o.total_revenue),0)
  from orders o join customers c on c.id = o.customer_id
  where o.completed_at >= now() - make_interval(days => p_days) and app.has_perm('dashboard.financials')
  group by c.id, c.legal_name order by 4 desc limit 10
$$;

-- Daily completed revenue for the last N days (Toronto days).
create or replace function public.revenue_by_day(p_days int default 14) returns table (day date, loads bigint, revenue numeric)
language sql stable security invoker set search_path = public as $$
  select d::date, count(o.id), coalesce(sum(o.total_revenue),0)
  from generate_series((now() at time zone 'America/Toronto')::date - (p_days - 1), (now() at time zone 'America/Toronto')::date, '1 day') d
  left join orders o on (o.completed_at at time zone 'America/Toronto')::date = d::date and app.has_perm('dashboard.financials')
  group by d order by d
$$;

-- Global search across the records the caller can see.
create or replace function public.global_search(q text) returns table (kind text, id text, title text, subtitle text, link text)
language sql stable security invoker set search_path = public as $$
  with t as (select '%' || replace(replace(trim(q), '%', ''), '_', '') || '%' as p, upper(regexp_replace(trim(q), '[^A-Za-z0-9]', '', 'g')) as cn)
  (select 'Order', o.id::text, o.order_number || coalesce(' · ' || o.container_number, ''),
          coalesce(c.legal_name, '') || coalesce(' · ref ' || o.customer_reference, '') || ' · ' || replace(o.status::text, '_', ' '),
          '/orders/' || o.id
     from orders o left join customers c on c.id = o.customer_id, t
    where length(trim(q)) >= 2 and (o.order_number ilike t.p or o.container_number like '%' || t.cn || '%' or o.customer_reference ilike t.p
       or o.carrier_confirmation_number ilike t.p or o.pickup_number ilike t.p or o.booking_number ilike t.p or o.seal_number ilike t.p)
    order by o.created_at desc limit 25)
  union all
  (select 'Customer', c.id::text, c.legal_name, coalesce(c.billing_city, '') || ' · ' || c.dispatch_email, '/customers/' || c.id
     from customers c, t where length(trim(q)) >= 2 and (c.legal_name ilike t.p or c.dba_name ilike t.p or c.code ilike t.p or c.dispatch_email ilike t.p) limit 10)
  union all
  (select 'Driver', d.id::text, d.first_name || ' ' || d.last_name, coalesce(d.phone, '') || ' · ' || d.status, '/drivers/' || d.id
     from drivers d, t where length(trim(q)) >= 2 and (d.first_name || ' ' || d.last_name ilike t.p or d.phone ilike t.p or d.code ilike t.p) limit 10)
  union all
  (select initcap(e.type::text), e.id::text, e.unit_number, coalesce(e.make, '') || ' ' || coalesce(e.model, '') || ' · ' || replace(e.status::text, '_', ' '), '/fleet/' || e.id
     from equipment e, t where length(trim(q)) >= 2 and (e.unit_number ilike t.p or e.vin ilike t.p or e.plate ilike t.p) limit 10)
$$;

grant execute on function public.my_unread_notifications(), public.dashboard_stats(), public.revenue_by_customer(int),
  public.revenue_by_day(int), public.global_search(text) to authenticated;

-- Live dispatch board: publish order changes to Supabase Realtime when available.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.load_charges, public.notifications;
  end if;
end $$;

-- Private storage bucket for documents (BOL, POD, EIR, receipts...). Supabase only.
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('documents', 'documents', false, 26214400)
    on conflict (id) do nothing;
    execute $p$create policy "documents read" on storage.objects for select to authenticated
      using (bucket_id = 'documents' and exists (select 1 from public.documents d where d.storage_path = name))$p$;
    execute $p$create policy "documents upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'documents' and (app.has_perm('documents.upload') or app.my_driver_id() is not null))$p$;
  end if;
end $$;
