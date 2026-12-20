-- IFL-TMS Phase 2c: invoicing, payments and accounts receivable.
-- GST/HST is never added automatically: the person preparing the invoice chooses the tax line.

create type public.invoice_doc_status as enum ('draft','sent','partially_paid','paid','void');

create sequence public.invoice_number_seq start 10001;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique default ('INV-' || nextval('public.invoice_number_seq')::text),
  customer_id uuid not null references public.customers(id),
  currency char(3) not null check (currency in ('CAD','USD')),
  status public.invoice_doc_status not null default 'draft',
  issue_date date not null default (now() at time zone 'America/Toronto')::date,
  terms_days int not null check (terms_days between 0 and 180),
  due_date date not null,
  subtotal numeric(12,2) not null default 0,
  tax_label text,
  tax_rate numeric(6,3) not null default 0 check (tax_rate between 0 and 30),
  tax_amount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) generated always as (total - amount_paid) stored,
  sent_at timestamptz,
  sent_to text,
  sent_by uuid references public.profiles(id),
  void_reason text,
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or void_reason is not null),
  check (tax_rate = 0 or tax_label is not null)
);
create index invoices_customer_idx on public.invoices (customer_id, issue_date desc);
create index invoices_open_idx on public.invoices (due_date) where status in ('sent','partially_paid');

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  order_id uuid references public.orders(id),
  load_charge_id uuid references public.load_charges(id),
  line_type text not null default 'other' check (line_type in ('base','fuel','charge','other')),
  description text not null check (length(trim(description)) > 0),
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null,
  amount numeric(12,2) generated always as (round(quantity * unit_price, 2)) stored,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id, sort);
create index invoice_lines_order_idx on public.invoice_lines (order_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  customer_id uuid not null references public.customers(id),
  amount numeric(12,2) not null check (amount <> 0),
  received_on date not null default (now() at time zone 'America/Toronto')::date,
  method text not null default 'eft' check (method in ('eft','cheque','wire','credit_card','cash','other')),
  reference text,
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (amount > 0 or notes is not null)  -- a reversal needs a reason
);
create index payments_invoice_idx on public.payments (invoice_id);

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
create or replace function app.invoice_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' and (
       new.customer_id is distinct from old.customer_id or new.currency is distinct from old.currency
    or new.tax_rate is distinct from old.tax_rate or new.tax_label is distinct from old.tax_label
    or new.issue_date is distinct from old.issue_date or new.terms_days is distinct from old.terms_days) then
    raise exception 'This invoice has been sent; void it and create a new one to change amounts or dates' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then
    raise exception 'A void invoice cannot be reopened' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'void' and old.status <> 'void' and old.amount_paid <> 0 then
    raise exception 'Reverse the payments on this invoice before voiding it' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'sent' and old.status = 'draft' then
    if new.total <= 0 then raise exception 'An invoice must have a total above zero before it is sent' using errcode = '23514'; end if;
    new.sent_at := coalesce(new.sent_at, now());
    new.sent_by := coalesce(new.sent_by, auth.uid());
  end if;
  if tg_op = 'UPDATE' and new.status in ('partially_paid','paid') and new.status is distinct from old.status
     and pg_trigger_depth() <= 1 then
    raise exception 'Paid status comes from recorded payments' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'draft' and old.status <> 'draft' then
    raise exception 'A sent invoice cannot go back to draft' using errcode = '42501';
  end if;
  new.due_date := new.issue_date + new.terms_days;
  new.tax_amount := round(new.subtotal * new.tax_rate / 100, 2);
  new.total := new.subtotal + new.tax_amount;
  new.updated_at := now();
  return new;
end $$;
create trigger invoices_before before insert or update on public.invoices for each row execute function app.invoice_before();

-- Keep each load's invoice status in step with its invoice, and free loads again when a draft is deleted or an invoice is voided.
create or replace function app.invoice_sync_orders() returns trigger
language plpgsql security definer set search_path = public as $$
declare st public.invoice_status;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only draft invoices can be deleted; void a sent invoice instead' using errcode = '42501'; end if;
    update public.orders set invoice_status = 'ready'
    where id in (select order_id from public.invoice_lines where invoice_id = old.id and order_id is not null);
    return old;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  st := case new.status when 'draft' then 'draft' when 'sent' then 'sent' when 'partially_paid' then 'partially_paid'
                        when 'paid' then 'paid' else 'ready' end;
  update public.orders set invoice_status = st
  where id in (select order_id from public.invoice_lines where invoice_id = new.id and order_id is not null);
  if new.status = 'sent' then
    update public.notifications set resolved_at = now() where dedupe_key = 'invoice-draft-' || new.id and resolved_at is null;
  end if;
  if new.status in ('paid','void') then
    update public.notifications set resolved_at = now()
    where dedupe_key in ('invoice-due-soon-' || new.id, 'invoice-past-due-' || new.id) and resolved_at is null;
  end if;
  return new;
end $$;
create trigger invoices_sync_orders after update of status on public.invoices for each row execute function app.invoice_sync_orders();
create trigger invoices_delete before delete on public.invoices for each row execute function app.invoice_sync_orders();

-- Lines may only change on a draft; totals follow the lines.
create or replace function app.invoice_lines_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare st public.invoice_doc_status;
begin
  select status into st from public.invoices where id = coalesce(new.invoice_id, old.invoice_id);
  if st is not null and st <> 'draft' then
    raise exception 'Lines can only change while the invoice is a draft' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger invoice_lines_guard before insert or update or delete on public.invoice_lines for each row execute function app.invoice_lines_guard();

create or replace function app.invoice_lines_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update public.invoices set subtotal = coalesce((select sum(amount) from public.invoice_lines where invoice_id = inv), 0)
  where id = inv;
  return null;
end $$;
create trigger invoice_lines_total after insert or update or delete on public.invoice_lines for each row execute function app.invoice_lines_total();

-- Payments roll up onto the invoice and set its paid status.
create or replace function app.payment_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = new.invoice_id for update;
  if inv.status not in ('sent','partially_paid','paid') then
    raise exception 'Payments can only be recorded on a sent invoice' using errcode = '42501';
  end if;
  new.customer_id := inv.customer_id;
  if inv.amount_paid + new.amount > inv.total then
    raise exception 'This payment is more than the % % still owing', inv.total - inv.amount_paid, inv.currency using errcode = '23514';
  end if;
  if inv.amount_paid + new.amount < 0 then
    raise exception 'A reversal cannot exceed what was paid' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_before before insert on public.payments for each row execute function app.payment_before();

create or replace function app.payment_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare paid numeric; tot numeric;
begin
  select coalesce(sum(amount), 0) into paid from public.payments where invoice_id = new.invoice_id;
  select total into tot from public.invoices where id = new.invoice_id;
  update public.invoices set amount_paid = paid,
    status = case when paid >= tot then 'paid'::public.invoice_doc_status when paid > 0 then 'partially_paid' else 'sent' end
  where id = new.invoice_id;
  return null;
end $$;
create trigger payments_after after insert on public.payments for each row execute function app.payment_after();
create or replace function app.payments_immutable() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'Recorded payments cannot be changed or deleted; record a reversal instead' using errcode = '42501';
end $$;
create trigger payments_no_change before update or delete on public.payments for each row execute function app.payments_immutable();

create trigger audit_invoices after insert or update or delete on public.invoices for each row execute function app.audit();
create trigger audit_invoice_lines after insert or update or delete on public.invoice_lines for each row execute function app.audit();
create trigger audit_payments after insert on public.payments for each row execute function app.audit();

-- A load on a draft invoice is locked too (delete the draft to change it).
create or replace function app.order_lock() returns trigger language plpgsql set search_path = public as $$
begin
  if old.invoice_status in ('draft','sent','partially_paid','paid') and (
       new.base_rate is distinct from old.base_rate or new.fuel_surcharge_pct is distinct from old.fuel_surcharge_pct
    or new.customer_id is distinct from old.customer_id or new.currency is distinct from old.currency
    or new.additional_charges is distinct from old.additional_charges) then
    raise exception 'This load is on invoice and its rates are locked' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function app.charge_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.invoice_status;
begin
  select invoice_status into inv from public.orders where id = coalesce(new.order_id, old.order_id);
  if inv in ('draft','sent','partially_paid','paid') then
    raise exception 'This load is on an invoice; charges can no longer change' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- Create an invoice from completed loads (one customer, one currency).
-- ---------------------------------------------------------------------------
create or replace function public.create_invoice(p_order_ids uuid[], p_tax_rate numeric default 0, p_tax_label text default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inv_id uuid; cust uuid; cur char(3); n int; terms int; o record; c record; s int := 0;
  pickup text; delivery text;
begin
  if not app.has_perm('accounting.edit') then
    raise exception 'You do not have permission to create invoices' using errcode = '42501';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) = 0 then raise exception 'Choose at least one load' using errcode = '22023'; end if;

  perform 1 from public.orders where id = any(p_order_ids) for update;
  select count(*), count(distinct customer_id), min(customer_id::text)::uuid, count(distinct currency), min(currency)
    into n, s, cust, terms, cur from public.orders where id = any(p_order_ids);
  if n <> cardinality(p_order_ids) then raise exception 'Some loads were not found' using errcode = '22023'; end if;
  if s > 1 then raise exception 'All loads on one invoice must be for the same customer' using errcode = '22023'; end if;
  if terms > 1 then raise exception 'All loads on one invoice must be in the same currency' using errcode = '22023'; end if;
  if exists (select 1 from public.orders where id = any(p_order_ids) and invoice_status <> 'ready') then
    raise exception 'Only loads marked Ready to invoice can be invoiced' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where id = any(p_order_ids) and base_rate is null) then
    raise exception 'A load has no base rate; add it before invoicing' using errcode = '22023';
  end if;
  if exists (select 1 from public.orders where id = any(p_order_ids) and pending_charges <> 0) then
    raise exception 'A load still has charges waiting for approval' using errcode = '22023';
  end if;

  select payment_terms_days into terms from public.customers where id = cust;
  insert into public.invoices (customer_id, currency, terms_days, due_date, tax_rate, tax_label, notes)
  values (cust, cur, terms, current_date, coalesce(p_tax_rate, 0), nullif(trim(p_tax_label), ''), nullif(trim(p_notes), ''))
  returning id into inv_id;

  s := 0;
  for o in select * from public.orders where id = any(p_order_ids) order by completed_at nulls last, order_number loop
    select coalesce(name, city) into pickup from public.locations where id = o.pickup_location_id;
    select coalesce(name, city) into delivery from public.locations where id = o.delivery_location_id;
    s := s + 1;
    insert into public.invoice_lines (invoice_id, order_id, line_type, description, unit_price, sort)
    values (inv_id, o.id, 'base',
      o.order_number || coalesce(' · ' || o.container_number, '') || coalesce(' · Ref ' || o.customer_reference, '')
        || coalesce(' · ' || pickup || ' → ' || delivery, ''),
      o.base_rate, s * 100);
    if o.fuel_surcharge_amount <> 0 then
      insert into public.invoice_lines (invoice_id, order_id, line_type, description, unit_price, sort)
      values (inv_id, o.id, 'fuel', 'Fuel surcharge ' || trim(to_char(o.fuel_surcharge_pct, 'FM990.###')) || '% · ' || o.order_number,
              o.fuel_surcharge_amount, s * 100 + 1);
    end if;
    for c in select lc.*, ct.name as type_name from public.load_charges lc join public.charge_types ct on ct.code = lc.charge_type
             where lc.order_id = o.id and lc.status = 'approved' and lc.quantity > 0 order by lc.created_at loop
      insert into public.invoice_lines (invoice_id, order_id, load_charge_id, line_type, description, quantity, unit_price, sort)
      values (inv_id, o.id, c.id, 'charge', c.type_name || coalesce(' · ' || c.description, '') || ' · ' || o.order_number,
              c.quantity, c.rate, s * 100 + 2);
    end loop;
    update public.notifications set resolved_at = now() where dedupe_key = 'invoice-overdue-' || o.id and resolved_at is null;
  end loop;

  update public.orders set invoice_status = 'draft' where id = any(p_order_ids);
  return inv_id;
end $$;
revoke execute on function public.create_invoice(uuid[], numeric, text, text) from public, anon;
grant execute on function public.create_invoice(uuid[], numeric, text, text) to authenticated;

-- Accounts receivable aging by customer, as of today in Toronto.
create or replace function public.ar_aging()
returns table (customer_id uuid, legal_name text, currency char(3), current_amt numeric, d1_30 numeric, d31_60 numeric,
               d61_90 numeric, d90_plus numeric, total numeric, oldest_due date)
language sql stable security invoker set search_path = public as $$
  with t as (select (now() at time zone 'America/Toronto')::date as today)
  select c.id, c.legal_name, i.currency,
    sum(i.balance) filter (where i.due_date >= t.today),
    sum(i.balance) filter (where t.today - i.due_date between 1 and 30),
    sum(i.balance) filter (where t.today - i.due_date between 31 and 60),
    sum(i.balance) filter (where t.today - i.due_date between 61 and 90),
    sum(i.balance) filter (where t.today - i.due_date > 90),
    sum(i.balance), min(i.due_date)
  from public.invoices i join public.customers c on c.id = i.customer_id cross join t
  where i.status in ('sent','partially_paid') and i.balance > 0
  group by c.id, c.legal_name, i.currency
  order by sum(i.balance) desc
$$;
grant execute on function public.ar_aging() to authenticated;

-- ---------------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------------
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;

create policy invoices_read on public.invoices for select to authenticated
  using (app.has_perm('accounting.view') or (customer_id = app.my_customer_id() and status <> 'draft'));
create policy invoices_update on public.invoices for update to authenticated
  using (app.has_perm('accounting.edit')) with check (app.has_perm('accounting.edit'));
create policy invoices_delete on public.invoices for delete to authenticated using (app.has_perm('accounting.edit') and status = 'draft');

create policy invoice_lines_read on public.invoice_lines for select to authenticated
  using (app.has_perm('accounting.view')
         or exists (select 1 from public.invoices i where i.id = invoice_id and i.customer_id = app.my_customer_id() and i.status <> 'draft'));
create policy invoice_lines_write on public.invoice_lines for all to authenticated
  using (app.has_perm('accounting.edit')) with check (app.has_perm('accounting.edit'));

create policy payments_read on public.payments for select to authenticated
  using (app.has_perm('accounting.view') or customer_id = app.my_customer_id());
create policy payments_insert on public.payments for insert to authenticated with check (app.has_perm('accounting.edit'));

grant select, delete on public.invoices to authenticated;
grant update (status, sent_to, sent_at, notes, void_reason, tax_rate, tax_label, issue_date, terms_days) on public.invoices to authenticated;
grant select, insert, delete on public.invoice_lines to authenticated;
grant update (description, quantity, unit_price, sort) on public.invoice_lines to authenticated;
grant select, insert on public.payments to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.invoices;
  end if;
end $$;
