-- IFL-TMS: dispatch row-level security and privileges.
-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.customer_contacts enable row level security;
alter table public.locations enable row level security;
alter table public.customer_rates enable row level security;
alter table public.charge_types enable row level security;
alter table public.drivers enable row level security;
alter table public.equipment enable row level security;
alter table public.orders enable row level security;
alter table public.order_stops enable row level security;
alter table public.load_charges enable row level security;
alter table public.order_status_history enable row level security;
alter table public.documents enable row level security;
alter table public.saved_views enable row level security;

-- Customers: staff with customers.view (or dispatch.view to book loads); customer logins see only themselves.
create policy customers_read on public.customers for select to authenticated
  using (app.has_perm('customers.view') or app.has_perm('dispatch.view') or id = app.my_customer_id());
create policy customers_insert on public.customers for insert to authenticated with check (app.has_perm('customers.edit'));
create policy customers_update on public.customers for update to authenticated
  using (app.has_perm('customers.edit') or app.has_perm('customers.credit'))
  with check (app.has_perm('customers.edit') or app.has_perm('customers.credit'));

create or replace function app.customer_credit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (new.credit_limit is distinct from old.credit_limit or new.credit_status is distinct from old.credit_status)
     and not app.has_perm('customers.credit') then
    raise exception 'Only management can change credit limits or credit approval' using errcode = '42501';
  end if;
  if new.credit_status is distinct from old.credit_status and new.credit_status in ('approved','rejected') then
    new.credit_approved_by := auth.uid();
    new.credit_approved_at := now();
  end if;
  return new;
end $$;
create trigger customers_credit_guard before update on public.customers for each row execute function app.customer_credit_guard();

create policy customer_contacts_read on public.customer_contacts for select to authenticated
  using (app.has_perm('customers.view') or app.has_perm('dispatch.view') or customer_id = app.my_customer_id());
create policy customer_contacts_write on public.customer_contacts for all to authenticated
  using (app.has_perm('customers.edit')) with check (app.has_perm('customers.edit'));

create policy customer_rates_read on public.customer_rates for select to authenticated
  using (app.has_perm('dispatch.rates') or app.has_perm('customers.edit'));
create policy customer_rates_write on public.customer_rates for all to authenticated
  using (app.has_perm('customers.edit')) with check (app.has_perm('customers.edit'));

create policy locations_read on public.locations for select to authenticated using (app.is_staff() or app.my_driver_id() is not null);
create policy locations_write on public.locations for all to authenticated
  using (app.has_perm('locations.edit')) with check (app.has_perm('locations.edit'));

create policy charge_types_read on public.charge_types for select to authenticated using (app.is_staff());
create policy charge_types_write on public.charge_types for all to authenticated
  using (app.has_perm('settings.manage')) with check (app.has_perm('settings.manage'));

create policy drivers_read on public.drivers for select to authenticated
  using (app.has_perm('drivers.view') or app.has_perm('dispatch.view') or id = app.my_driver_id());
create policy drivers_write on public.drivers for all to authenticated
  using (app.has_perm('drivers.edit')) with check (app.has_perm('drivers.edit'));

create policy equipment_read on public.equipment for select to authenticated
  using (app.has_perm('fleet.view') or app.has_perm('dispatch.view'));
create policy equipment_write on public.equipment for all to authenticated
  using (app.has_perm('fleet.edit')) with check (app.has_perm('fleet.edit'));

-- Orders: staff with dispatch.view; drivers only their own loads; customers only their company's.
create policy orders_read on public.orders for select to authenticated
  using (app.has_perm('dispatch.view') or driver_id = app.my_driver_id() or customer_id = app.my_customer_id());
create policy orders_insert on public.orders for insert to authenticated with check (app.has_perm('dispatch.edit'));
create policy orders_update on public.orders for update to authenticated
  using (app.has_perm('dispatch.edit') or app.has_perm('accounting.edit'))
  with check (app.has_perm('dispatch.edit') or app.has_perm('accounting.edit'));

create policy order_stops_read on public.order_stops for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));
create policy order_stops_write on public.order_stops for all to authenticated
  using (app.has_perm('dispatch.edit')) with check (app.has_perm('dispatch.edit'));

create policy load_charges_read on public.load_charges for select to authenticated
  using (app.has_perm('dispatch.rates') or app.has_perm('charges.approve') or app.has_perm('accounting.view'));
create policy load_charges_insert on public.load_charges for insert to authenticated
  with check (app.has_perm('dispatch.edit') or app.has_perm('accounting.edit'));
create policy load_charges_update on public.load_charges for update to authenticated
  using (app.has_perm('dispatch.edit') or app.has_perm('charges.approve'))
  with check (app.has_perm('dispatch.edit') or app.has_perm('charges.approve'));
create policy load_charges_delete on public.load_charges for delete to authenticated
  using (app.has_perm('dispatch.edit'));

create policy order_status_history_read on public.order_status_history for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id));

create policy documents_read on public.documents for select to authenticated
  using (app.has_perm('documents.view')
         or (order_id is not null and exists (select 1 from public.orders o where o.id = order_id
             and (o.driver_id = app.my_driver_id() or o.customer_id = app.my_customer_id())))
         or (driver_id is not null and driver_id = app.my_driver_id()));
create policy documents_insert on public.documents for insert to authenticated
  with check (app.has_perm('documents.upload')
              or (order_id is not null and exists (select 1 from public.orders o where o.id = order_id and o.driver_id = app.my_driver_id())));
create policy documents_delete on public.documents for delete to authenticated using (app.has_perm('settings.manage'));

create policy saved_views_read on public.saved_views for select to authenticated
  using (owner_id = auth.uid() or is_shared or is_default);
create policy saved_views_write_own on public.saved_views for all to authenticated
  using (owner_id = auth.uid() or ((is_shared or is_default) and app.has_perm('dispatch.columns')))
  with check ((owner_id = auth.uid() and not is_default) or app.has_perm('dispatch.columns'));

-- Table and column privileges
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;
revoke insert, update, delete on public.order_status_history from authenticated;
revoke update on public.notifications from authenticated;
grant update (resolved_at) on public.notifications to authenticated;
-- Derived and system columns on orders can only be set by triggers.
revoke update on public.orders from authenticated;
grant update (customer_id, customer_reference, carrier_confirmation_number, load_type, rail_company, container_number,
  container_size, container_type, pickup_number, booking_number, seal_number, vessel, weight_kg, is_overweight, is_hazmat,
  commodity, pickup_location_id, delivery_location_id, empty_return_location_id, pickup_appointment, delivery_appointment,
  empty_return_appointment, estimated_arrival, last_free_day, arrived_pickup_at, departed_pickup_at, arrived_delivery_at,
  departed_delivery_at, empty_returned_at, completed_at, driver_id, truck_id, chassis_id, trailer_id, dispatcher_id, currency,
  base_rate, fuel_surcharge_pct, status, invoice_status, hold_reason, cancel_reason, notes, special_instructions, custom_fields, updated_at)
  on public.orders to authenticated;
