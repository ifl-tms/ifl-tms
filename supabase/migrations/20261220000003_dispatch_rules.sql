-- IFL-TMS: dispatch business rules (triggers).
-- ---------------------------------------------------------------------------
-- Business rules (triggers)
-- ---------------------------------------------------------------------------

-- Waiting minutes and money totals are always derived, never typed in.
create or replace function app.order_derive() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  appr numeric; pend numeric;
begin
  new.container_number := nullif(upper(regexp_replace(coalesce(new.container_number,''), '[^A-Za-z0-9]', '', 'g')), '');
  new.terminal_wait_minutes := case when new.arrived_pickup_at is not null and new.departed_pickup_at is not null
    then greatest(0, floor(extract(epoch from (new.departed_pickup_at - new.arrived_pickup_at)) / 60))::int end;
  new.customer_wait_minutes := case when new.arrived_delivery_at is not null and new.departed_delivery_at is not null
    then greatest(0, floor(extract(epoch from (new.departed_delivery_at - new.arrived_delivery_at)) / 60))::int end;
  new.fuel_surcharge_amount := round(coalesce(new.base_rate,0) * coalesce(new.fuel_surcharge_pct,0) / 100, 2);
  if tg_op = 'UPDATE' then
    select coalesce(sum(amount) filter (where status = 'approved'),0), coalesce(sum(amount) filter (where status = 'pending'),0)
      into appr, pend from public.load_charges where order_id = new.id;
    new.additional_charges := appr; new.pending_charges := pend;
  end if;
  new.total_revenue := coalesce(new.base_rate,0) + new.fuel_surcharge_amount + new.additional_charges;
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.updated_at := now();
    if new.status is distinct from old.status then
      new.status_changed_at := now();
      if new.status = 'completed' then
        new.completed_at := coalesce(new.completed_at, now());
        if new.invoice_status = 'not_ready' then new.invoice_status := 'ready'; end if;
      elsif old.status = 'completed' and new.invoice_status = 'ready' then
        new.invoice_status := 'not_ready';
        new.completed_at := null;
      end if;
    end if;
  elsif new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
    new.invoice_status := 'ready';
  end if;
  return new;
end $$;

create trigger orders_derive before insert or update on public.orders
for each row execute function app.order_derive();

-- Finalised loads are locked: once invoiced, operational and money fields cannot change.
create or replace function app.order_lock() returns trigger language plpgsql as $$
begin
  if old.invoice_status in ('sent','partially_paid','paid') and (
       new.base_rate is distinct from old.base_rate or new.fuel_surcharge_pct is distinct from old.fuel_surcharge_pct
    or new.customer_id is distinct from old.customer_id or new.currency is distinct from old.currency
    or new.additional_charges is distinct from old.additional_charges) then
    raise exception 'Order % is invoiced; issue a credit note instead of changing charges', old.order_number using errcode = '42501';
  end if;
  return new;
end $$;
create trigger orders_lock before update on public.orders
for each row execute function app.order_lock();

-- Equipment and driver safety / conflict checks.
create or replace function app.order_assignment_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  busy text; e record; d record;
  active_states public.order_status[] := array['in_transit','at_terminal','at_customer']::public.order_status[];
  chassis_states public.order_status[] := array['in_transit','at_terminal','at_customer','delivered','empty_return_pending']::public.order_status[];
begin
  if new.status in ('completed','cancelled','on_hold') then return new; end if;

  if new.driver_id is not null and (tg_op = 'INSERT' or new.driver_id is distinct from old.driver_id or new.status is distinct from old.status) then
    select * into d from public.drivers where id = new.driver_id;
    if d.status <> 'active' then
      raise exception 'Driver % % is not active', d.first_name, d.last_name using errcode = 'P0001';
    end if;
    if d.licence_expiry is not null and d.licence_expiry < (now() at time zone 'America/Toronto')::date then
      raise exception 'Driver % %''s licence expired on %', d.first_name, d.last_name, d.licence_expiry using errcode = 'P0001';
    end if;
    if new.status = any(active_states) then
      select order_number into busy from public.orders
       where driver_id = new.driver_id and id <> new.id and status = any(active_states) limit 1;
      if busy is not null then
        raise exception 'Driver % % is already moving order %', d.first_name, d.last_name, busy using errcode = 'P0001';
      end if;
    end if;
  end if;

  for e in select x.id, x.unit_number, x.type, x.status, x.registration_expiry, x.annual_inspection_expiry, x.chassis_size, x.kind
           from (select eq.*, k.kind from public.equipment eq
                 join (values (new.truck_id,'truck'),(new.chassis_id,'chassis'),(new.trailer_id,'trailer')) as k(eid, kind) on k.eid = eq.id) x
  loop
    if tg_op = 'UPDATE' and not (
         (e.kind = 'truck' and new.truck_id is distinct from old.truck_id)
      or (e.kind = 'chassis' and new.chassis_id is distinct from old.chassis_id)
      or (e.kind = 'trailer' and new.trailer_id is distinct from old.trailer_id)
      or new.status is distinct from old.status) then
      continue;
    end if;
    if e.type::text <> e.kind then
      raise exception 'Unit % is a %, not a %', e.unit_number, e.type, e.kind using errcode = 'P0001';
    end if;
    if e.status <> 'active' then
      raise exception '% % is %; it cannot be dispatched', initcap(e.kind), e.unit_number, replace(e.status::text,'_',' ') using errcode = 'P0001';
    end if;
    if e.registration_expiry is not null and e.registration_expiry < (now() at time zone 'America/Toronto')::date then
      raise exception '% % registration expired on %', initcap(e.kind), e.unit_number, e.registration_expiry using errcode = 'P0001';
    end if;
    if e.annual_inspection_expiry is not null and e.annual_inspection_expiry < (now() at time zone 'America/Toronto')::date then
      raise exception '% % annual inspection expired on %', initcap(e.kind), e.unit_number, e.annual_inspection_expiry using errcode = 'P0001';
    end if;
    if e.kind = 'chassis' and e.chassis_size is not null and new.container_size is not null
       and e.chassis_size <> new.container_size and not (e.chassis_size = '45' and new.container_size = '40') then
      raise exception 'Chassis % is % ft and cannot carry a % ft container', e.unit_number, e.chassis_size, new.container_size using errcode = 'P0001';
    end if;
    if e.kind = 'chassis' and new.status = any(chassis_states) then
      select order_number into busy from public.orders
       where chassis_id = e.id and id <> new.id and status = any(chassis_states) limit 1;
    elsif new.status = any(active_states) then
      select order_number into busy from public.orders
       where (truck_id = e.id or trailer_id = e.id) and id <> new.id and status = any(active_states) limit 1;
    else
      busy := null;
    end if;
    if busy is not null then
      raise exception '% % is already in use on order %', initcap(e.kind), e.unit_number, busy using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;

create trigger orders_assignment_check before insert or update on public.orders
for each row execute function app.order_assignment_check();

-- Status history + automatic accounting hand-off notification.
create or replace function app.order_after_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history (order_id, from_status, to_status, note, source)
    values (new.id, null, new.status, 'Order created', new.source);
  elsif new.status is distinct from old.status then
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (new.id, old.status, new.status,
            case new.status when 'cancelled' then new.cancel_reason when 'on_hold' then new.hold_reason end);
  end if;
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    perform app.notify('accounting', 'Ready to invoice: ' || new.order_number,
      'Load completed and moved to the accounting queue.', '/orders/' || new.id,
      'accounting.edit', null, 'info', 'ready_to_invoice:' || new.id, 'orders', new.id::text);
  end if;
  return null;
end $$;

create trigger orders_after_change after insert or update on public.orders
for each row execute function app.order_after_change();

-- Waiting charges: when actual times are recorded, create or update an
-- auto-calculated *pending* charge using the customer's contracted free time
-- and hourly rate. Someone with charges.approve must approve it before billing.
create or replace function app.billable_wait_hours(wait_minutes int, free_minutes int, increment_minutes int)
returns numeric language sql immutable as $$
  select case when wait_minutes is null or wait_minutes <= free_minutes then 0
    else round((ceil((wait_minutes - free_minutes)::numeric / increment_minutes) * increment_minutes) / 60.0, 2) end
$$;

create or replace function app.order_waiting_charges() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c record; co record; hrs numeric;
begin
  if tg_op = 'UPDATE' and new.customer_wait_minutes is not distinct from old.customer_wait_minutes
     and new.terminal_wait_minutes is not distinct from old.terminal_wait_minutes then
    return null;
  end if;
  select * into c from public.customers where id = new.customer_id;
  select * into co from public.companies where id = 1;

  hrs := app.billable_wait_hours(new.customer_wait_minutes, c.waiting_free_minutes, co.waiting_increment_minutes);
  if hrs > 0 and c.waiting_rate_hourly > 0 then
    insert into public.load_charges (order_id, charge_type, description, quantity, rate, auto_calculated, evidence_note, requested_by)
    values (new.id, 'customer_waiting', 'Customer waiting ' || hrs || ' h beyond ' || c.waiting_free_minutes || ' min free time',
            hrs, c.waiting_rate_hourly, true,
            'Arrived ' || to_char(new.arrived_delivery_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') ||
            ', departed ' || to_char(new.departed_delivery_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), null)
    on conflict (order_id, charge_type) where auto_calculated
    do update set quantity = excluded.quantity, rate = excluded.rate, description = excluded.description,
                  evidence_note = excluded.evidence_note
      where public.load_charges.status = 'pending';
  else
    delete from public.load_charges where order_id = new.id and charge_type = 'customer_waiting' and auto_calculated and status = 'pending';
  end if;

  hrs := app.billable_wait_hours(new.terminal_wait_minutes, co.terminal_free_minutes, co.waiting_increment_minutes);
  if hrs > 0 and c.terminal_waiting_rate_hourly > 0 then
    insert into public.load_charges (order_id, charge_type, description, quantity, rate, auto_calculated, evidence_note, requested_by)
    values (new.id, 'terminal_waiting', 'Terminal waiting ' || hrs || ' h beyond ' || co.terminal_free_minutes || ' min free time',
            hrs, c.terminal_waiting_rate_hourly, true,
            'Arrived ' || to_char(new.arrived_pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') ||
            ', departed ' || to_char(new.departed_pickup_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), null)
    on conflict (order_id, charge_type) where auto_calculated
    do update set quantity = excluded.quantity, rate = excluded.rate, description = excluded.description,
                  evidence_note = excluded.evidence_note
      where public.load_charges.status = 'pending';
  else
    delete from public.load_charges where order_id = new.id and charge_type = 'terminal_waiting' and auto_calculated and status = 'pending';
  end if;
  return null;
end $$;

create trigger orders_waiting_charges after insert or update of arrived_pickup_at, departed_pickup_at, arrived_delivery_at, departed_delivery_at
on public.orders for each row execute function app.order_waiting_charges();

-- Recalculate order totals whenever charges change.
create or replace function app.charges_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.orders set updated_at = now() where id = coalesce(new.order_id, old.order_id);
  return null;
end $$;
create trigger load_charges_changed after insert or update or delete on public.load_charges
for each row execute function app.charges_changed();

-- Only charges.approve may approve/reject; approved charges are final once invoiced.
create or replace function app.charge_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.invoice_status;
begin
  select invoice_status into inv from public.orders where id = coalesce(new.order_id, old.order_id);
  if inv in ('sent','partially_paid','paid') then
    raise exception 'This load is invoiced; charges can no longer change' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if auth.uid() is not null and not app.has_perm('charges.approve') then
      raise exception 'You do not have permission to approve charges' using errcode = '42501';
    end if;
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;
  if tg_op = 'UPDATE' and old.status = 'approved' and new.status = 'approved'
     and (new.quantity <> old.quantity or new.rate <> old.rate) then
    raise exception 'Approved charges cannot be edited; reject and re-enter instead' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and new.status <> 'pending' and auth.uid() is not null and not app.has_perm('charges.approve') then
    new.status := 'pending';
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'approved' then
      raise exception 'Approved charges cannot be deleted; reject them instead' using errcode = '42501';
    end if;
    return old;
  end if;
  return new;
end $$;
create trigger load_charges_guard before insert or update or delete on public.load_charges
for each row execute function app.charge_guard();

-- Documents status on orders, based on the operational documents received.
create or replace function app.order_documents_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  oid uuid := coalesce(new.order_id, old.order_id);
  has_bol boolean; has_pod boolean; has_eir boolean; needs_eir boolean;
begin
  if oid is null then return null; end if;
  select bool_or(doc_type in ('bol','signed_bol')), bool_or(doc_type in ('pod','signed_bol')), bool_or(doc_type = 'eir')
    into has_bol, has_pod, has_eir from public.documents where order_id = oid;
  select load_type in ('import','export') into needs_eir from public.orders where id = oid;
  update public.orders set documents_status =
    case when coalesce(has_pod,false) and (not needs_eir or coalesce(has_eir,false)) then 'complete'::public.documents_status
         when coalesce(has_bol,false) or coalesce(has_pod,false) or coalesce(has_eir,false) then 'partial'::public.documents_status
         else 'missing'::public.documents_status end
  where id = oid;
  return null;
end $$;
create trigger documents_order_status after insert or update or delete on public.documents
for each row execute function app.order_documents_status();

-- Credit exposure: open, uninvoiced and unpaid revenue for a customer.
create or replace function public.customer_exposure(p_customer uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(total_revenue + pending_charges), 0) from public.orders
  where customer_id = p_customer and status <> 'cancelled' and invoice_status not in ('paid')
    and app.has_perm('customers.view')
$$;
grant execute on function public.customer_exposure(uuid) to authenticated;

-- Warn management when a new order pushes a customer over their credit limit.
create or replace function app.order_credit_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record; exposure numeric;
begin
  select * into c from public.customers where id = new.customer_id;
  if c.credit_limit is not null then
    exposure := public.customer_exposure(new.customer_id);
    if exposure > c.credit_limit then
      perform app.notify('credit', c.legal_name || ' is over their credit limit',
        'Open exposure ' || to_char(exposure, 'FM999,999,990.00') || ' ' || c.currency || ' vs limit ' ||
        to_char(c.credit_limit, 'FM999,999,990.00') || '. Latest order ' || new.order_number || '.',
        '/customers/' || c.id, 'customers.credit', null, 'warning',
        'credit_limit:' || c.id || ':' || to_char(now() at time zone 'America/Toronto', 'YYYY-MM-DD'), 'customers', c.id::text);
    end if;
  end if;
  return null;
end $$;
create trigger orders_credit_check after insert or update of base_rate, fuel_surcharge_pct, customer_id on public.orders
for each row execute function app.order_credit_check();

-- updated_at
create trigger customers_touch before update on public.customers for each row execute function app.touch_updated_at();
create trigger drivers_touch before update on public.drivers for each row execute function app.touch_updated_at();
create trigger equipment_touch before update on public.equipment for each row execute function app.touch_updated_at();
create trigger saved_views_touch before update on public.saved_views for each row execute function app.touch_updated_at();

-- Audit trail
create trigger audit_customers after insert or update or delete on public.customers for each row execute function app.audit();
create trigger audit_customer_rates after insert or update or delete on public.customer_rates for each row execute function app.audit();
create trigger audit_orders after insert or update or delete on public.orders for each row execute function app.audit();
create trigger audit_load_charges after insert or update or delete on public.load_charges for each row execute function app.audit();
create trigger audit_drivers after insert or update or delete on public.drivers for each row execute function app.audit();
create trigger audit_equipment after insert or update or delete on public.equipment for each row execute function app.audit();
create trigger audit_charge_types after insert or update or delete on public.charge_types for each row execute function app.audit();
create trigger audit_documents after insert or delete on public.documents for each row execute function app.audit();

-- Orders are never hard-deleted (cancel instead), except by the service role.
create or replace function app.block_delete() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    raise exception 'Records in % cannot be deleted; cancel or deactivate instead', tg_table_name using errcode = '42501';
  end if;
  return old;
end $$;
create trigger orders_no_delete before delete on public.orders for each row execute function app.block_delete();
create trigger customers_no_delete before delete on public.customers for each row execute function app.block_delete();

