-- IFL-TMS Phase 4: chart of accounts, double-entry general ledger, period locking, exchange rates,
-- vendors and bills you pay (accounts payable) with approval, and invoice email delivery.
--
-- The ledger is kept in CAD. Every journal entry must balance. Entries are never edited or deleted: mistakes are
-- corrected with a reversing entry. Invoices, customer payments, approved bills and bill payments post themselves.

insert into public.permissions (code, module, description) values
  ('accounting.approve', 'Accounting', 'Approve bills for payment, lock accounting periods, post manual journal entries')
on conflict (code) do nothing;
insert into public.role_permissions (role_id, permission_code) values ('administrator', 'accounting.approve') on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Chart of accounts
-- ---------------------------------------------------------------------------
create table public.gl_accounts (
  code text primary key check (code ~ '^[0-9]{4}$'),
  name text not null check (length(trim(name)) > 0),
  type text not null check (type in ('asset','liability','equity','revenue','expense')),
  currency char(3) not null default 'CAD' check (currency in ('CAD','USD')),  -- for bank accounts
  is_bank boolean not null default false,
  system_key text unique,              -- accounts the automatic postings use
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.gl_accounts (code, name, type, currency, is_bank, system_key) values
  ('1000', 'Bank – CAD operating', 'asset', 'CAD', true, 'bank_cad'),
  ('1010', 'Bank – USD', 'asset', 'USD', true, 'bank_usd'),
  ('1100', 'Accounts receivable', 'asset', 'CAD', false, 'ar'),
  ('1300', 'GST/HST paid on purchases (ITCs)', 'asset', 'CAD', false, 'itc'),
  ('1500', 'Trucks and equipment', 'asset', 'CAD', false, null),
  ('2000', 'Accounts payable', 'liability', 'CAD', false, 'ap'),
  ('2100', 'GST/HST collected', 'liability', 'CAD', false, 'tax_collected'),
  ('2200', 'Payroll liabilities', 'liability', 'CAD', false, null),
  ('2500', 'Equipment loans', 'liability', 'CAD', false, null),
  ('3000', 'Owner''s equity', 'equity', 'CAD', false, null),
  ('3100', 'Retained earnings', 'equity', 'CAD', false, 'retained'),
  ('4000', 'Freight revenue', 'revenue', 'CAD', false, 'rev_freight'),
  ('4010', 'Fuel surcharge revenue', 'revenue', 'CAD', false, 'rev_fuel'),
  ('4020', 'Accessorial revenue', 'revenue', 'CAD', false, 'rev_accessorial'),
  ('4100', 'Container storage revenue', 'revenue', 'CAD', false, null),
  ('5000', 'Carrier costs (brokerage)', 'expense', 'CAD', false, null),
  ('5100', 'Fuel', 'expense', 'CAD', false, null),
  ('5200', 'Repairs and maintenance', 'expense', 'CAD', false, null),
  ('5210', 'Parts', 'expense', 'CAD', false, null),
  ('5300', 'Insurance', 'expense', 'CAD', false, null),
  ('5400', 'Equipment lease and loan payments', 'expense', 'CAD', false, null),
  ('5500', 'Driver wages and settlements', 'expense', 'CAD', false, null),
  ('5600', 'Office expenses', 'expense', 'CAD', false, null),
  ('5700', 'Yard rent', 'expense', 'CAD', false, null),
  ('5800', 'Tolls, permits and licences', 'expense', 'CAD', false, null),
  ('5900', 'Other expenses', 'expense', 'CAD', false, null),
  ('6000', 'Foreign exchange gain/loss', 'expense', 'CAD', false, 'fx');

create or replace function app.gl(p_key text) returns text language sql stable set search_path = public as $$
  select code from public.gl_accounts where system_key = p_key
$$;

-- ---------------------------------------------------------------------------
-- Exchange rates (CAD per 1 USD), e.g. the Bank of Canada daily rate
-- ---------------------------------------------------------------------------
create table public.exchange_rates (
  rate_date date not null,
  currency char(3) not null check (currency = 'USD'),
  cad_per_unit numeric(12,6) not null check (cad_per_unit > 0),
  source text not null default 'manual' check (source in ('manual','bank_of_canada')),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (currency, rate_date)
);

/** CAD value of one unit of the currency on a date: the latest rate within the 7 days before. */
create or replace function app.fx_rate(p_currency char(3), p_date date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare r numeric;
begin
  if p_currency = 'CAD' then return 1; end if;
  select cad_per_unit into r from public.exchange_rates
   where currency = p_currency and rate_date <= p_date and rate_date > p_date - 7 order by rate_date desc limit 1;
  if r is null then
    raise exception 'No % exchange rate for % — add it under Accounting → Exchange rates', p_currency, p_date using errcode = 'P0001';
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Accounting periods (months). A locked month accepts no new entries.
-- ---------------------------------------------------------------------------
create table public.accounting_periods (
  month date primary key check (extract(day from month) = 1),
  locked_at timestamptz,
  locked_by uuid references public.profiles(id),
  note text
);

-- ---------------------------------------------------------------------------
-- Journal
-- ---------------------------------------------------------------------------
create sequence public.journal_number_seq start 1;
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  entry_number bigint not null unique default nextval('public.journal_number_seq'),
  entry_date date not null,
  memo text not null check (length(trim(memo)) > 0),
  source_type text not null check (source_type in ('manual','invoice','invoice_void','payment','bill','bill_void','bill_payment')),
  source_id uuid,
  currency char(3) not null default 'CAD',
  fx_rate numeric(12,6) not null default 1,
  reverses_entry_id uuid references public.journal_entries(id),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
-- One automatic posting per source document and kind: posting twice is impossible.
create unique index journal_entries_source_unique on public.journal_entries (source_type, source_id) where source_type <> 'manual';
create unique index journal_entries_one_reversal on public.journal_entries (reverses_entry_id) where reverses_entry_id is not null;
create index journal_entries_date_idx on public.journal_entries (entry_date);

create table public.journal_lines (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.journal_entries(id),
  account_code text not null references public.gl_accounts(code),
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  memo text,
  customer_id uuid references public.customers(id),
  vendor_id uuid,
  order_id uuid references public.orders(id),
  equipment_id uuid references public.equipment(id),
  check ((debit = 0) <> (credit = 0))
);
create index journal_lines_entry_idx on public.journal_lines (entry_id);
create index journal_lines_account_idx on public.journal_lines (account_code);

create or replace function app.journal_entry_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Journal entries cannot be changed or deleted; post a reversing entry instead' using errcode = '42501';
  end if;
  if exists (select 1 from public.accounting_periods where month = date_trunc('month', new.entry_date)::date and locked_at is not null) then
    raise exception 'The accounting period % is locked', to_char(new.entry_date, 'YYYY-MM') using errcode = '42501';
  end if;
  return new;
end $$;
create trigger journal_entries_guard before insert or update or delete on public.journal_entries
for each row execute function app.journal_entry_guard();

create or replace function app.journal_lines_guard() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'Journal lines cannot be changed or deleted; post a reversing entry instead' using errcode = '42501';
end $$;
create trigger journal_lines_guard before update or delete on public.journal_lines
for each row execute function app.journal_lines_guard();

-- Each entry must balance and have lines; checked at commit so all lines can be inserted first.
create or replace function app.journal_balance_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare d numeric; c numeric; n int;
begin
  select coalesce(sum(debit),0), coalesce(sum(credit),0), count(*) into d, c, n from public.journal_lines where entry_id = new.entry_id;
  if n < 2 or d <> c then
    raise exception 'Journal entry does not balance (debits %, credits %)', d, c using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger journal_lines_balance after insert on public.journal_lines
deferrable initially deferred for each row execute function app.journal_balance_check();

-- Inserts an entry from a JSON array of lines [{account, debit, credit, memo, customer_id, vendor_id, order_id, equipment_id}].
-- Amounts are already CAD. Rounds to cents and puts any rounding cent on the last line of the larger side.
create or replace function app.post_entry(p_date date, p_memo text, p_source text, p_source_id uuid, p_lines jsonb,
  p_currency char(3) default 'CAD', p_rate numeric default 1, p_reverses uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; l jsonb; d numeric := 0; c numeric := 0; diff numeric; last_id bigint;
begin
  insert into public.journal_entries (entry_date, memo, source_type, source_id, currency, fx_rate, reverses_entry_id)
  values (p_date, p_memo, p_source, p_source_id, p_currency, p_rate, p_reverses) returning journal_entries.id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    if round(coalesce((l->>'debit')::numeric, 0), 2) = 0 and round(coalesce((l->>'credit')::numeric, 0), 2) = 0 then continue; end if;
    insert into public.journal_lines (entry_id, account_code, debit, credit, memo, customer_id, vendor_id, order_id, equipment_id)
    values (v_id, l->>'account', round(coalesce((l->>'debit')::numeric, 0), 2), round(coalesce((l->>'credit')::numeric, 0), 2), l->>'memo',
      (l->>'customer_id')::uuid, (l->>'vendor_id')::uuid, (l->>'order_id')::uuid, (l->>'equipment_id')::uuid)
    returning journal_lines.id into last_id;
  end loop;
  select coalesce(sum(debit),0), coalesce(sum(credit),0) into d, c from public.journal_lines where entry_id = v_id;
  diff := d - c;
  if diff <> 0 and abs(diff) <= 0.05 then
    -- Currency conversion rounding: book the cent difference to foreign exchange.
    insert into public.journal_lines (entry_id, account_code, debit, credit, memo)
    values (v_id, app.gl('fx'), greatest(-diff, 0), greatest(diff, 0), 'Rounding');
  end if;
  return v_id;
end $$;

-- Reverses an entry (same lines, debits and credits swapped) on the given date.
create or replace function app.reverse_entry(p_entry uuid, p_date date, p_source text, p_source_id uuid, p_memo text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e public.journal_entries; v_id uuid;
begin
  select * into e from public.journal_entries where journal_entries.id = p_entry;
  if e.id is null then return null; end if;
  insert into public.journal_entries (entry_date, memo, source_type, source_id, currency, fx_rate, reverses_entry_id)
  values (p_date, p_memo, p_source, p_source_id, e.currency, e.fx_rate, e.id) returning journal_entries.id into v_id;
  insert into public.journal_lines (entry_id, account_code, debit, credit, memo, customer_id, vendor_id, order_id, equipment_id)
  select v_id, account_code, credit, debit, memo, customer_id, vendor_id, order_id, equipment_id from public.journal_lines where entry_id = e.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Automatic postings: customer invoices and payments
-- ---------------------------------------------------------------------------
create or replace function app.post_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric; lines jsonb; e uuid; today date := (now() at time zone 'America/Toronto')::date;
begin
  if new.status = 'sent' and old.status = 'draft' then
    r := app.fx_rate(new.currency, new.issue_date);
    select jsonb_agg(x) into lines from (
      select jsonb_build_object('account', app.gl('ar'), 'debit', new.total * r, 'customer_id', new.customer_id, 'memo', new.invoice_number) x
      union all
      select jsonb_build_object('account', case l.line_type when 'base' then app.gl('rev_freight') when 'fuel' then app.gl('rev_fuel') else app.gl('rev_accessorial') end,
               'credit', sum(l.amount) * r, 'customer_id', new.customer_id, 'order_id', l.order_id, 'memo', new.invoice_number)
        from public.invoice_lines l where l.invoice_id = new.id group by l.line_type, l.order_id
      union all
      select jsonb_build_object('account', app.gl('tax_collected'), 'credit', new.tax_amount * r, 'memo', coalesce(new.tax_label, 'Tax') || ' ' || new.invoice_number)
        where new.tax_amount <> 0
    ) s;
    perform app.post_entry(new.issue_date, 'Invoice ' || new.invoice_number, 'invoice', new.id, lines, new.currency, r);
  elsif new.status = 'void' and old.status <> 'draft' and old.status <> 'void' then
    select id into e from public.journal_entries where source_type = 'invoice' and source_id = new.id;
    if e is not null then
      perform app.reverse_entry(e, greatest(today, (select entry_date from public.journal_entries where id = e)), 'invoice_void', new.id,
        'Void invoice ' || new.invoice_number || ': ' || new.void_reason);
    end if;
  end if;
  return null;
end $$;
create trigger invoices_post after update of status on public.invoices for each row execute function app.post_invoice();

create or replace function app.post_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.invoices; inv_rate numeric; pay_rate numeric; bank text; ar_cad numeric; bank_cad numeric;
begin
  select * into inv from public.invoices where id = new.invoice_id;
  select fx_rate into inv_rate from public.journal_entries where source_type = 'invoice' and source_id = inv.id;
  inv_rate := coalesce(inv_rate, app.fx_rate(inv.currency, inv.issue_date));
  pay_rate := app.fx_rate(inv.currency, new.received_on);
  bank := coalesce(new.deposit_account, case inv.currency when 'USD' then app.gl('bank_usd') else app.gl('bank_cad') end);
  ar_cad := round(new.amount * inv_rate, 2);
  bank_cad := round(new.amount * pay_rate, 2);
  perform app.post_entry(new.received_on,
    case when new.amount < 0 then 'Payment reversal ' else 'Payment ' end || inv.invoice_number || coalesce(' · ' || new.reference, ''),
    'payment', new.id, jsonb_build_array(
      jsonb_build_object('account', bank, 'debit', greatest(bank_cad, 0), 'credit', greatest(-bank_cad, 0), 'customer_id', inv.customer_id),
      jsonb_build_object('account', app.gl('ar'), 'credit', greatest(ar_cad, 0), 'debit', greatest(-ar_cad, 0), 'customer_id', inv.customer_id),
      jsonb_build_object('account', app.gl('fx'), 'debit', greatest(ar_cad - bank_cad, 0), 'credit', greatest(bank_cad - ar_cad, 0), 'memo', 'Exchange difference')),
    inv.currency, pay_rate);
  return null;
end $$;
alter table public.payments add column deposit_account text references public.gl_accounts(code);
create trigger payments_post after insert on public.payments for each row execute function app.post_payment();

-- ---------------------------------------------------------------------------
-- Vendors and bills you pay
-- ---------------------------------------------------------------------------
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  kind text not null default 'other' check (kind in ('carrier','fuel','repair','parts','insurance','leasing','office','landlord','government','other')),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  address text,
  gst_hst_number text,
  currency char(3) not null default 'CAD' check (currency in ('CAD','USD')),
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 180),
  default_account text references public.gl_accounts(code),
  notes text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index vendors_name_unique on public.vendors (lower(trim(name))) where active;
alter table public.journal_lines add constraint journal_lines_vendor_fk foreign key (vendor_id) references public.vendors(id);

create type public.bill_status as enum ('draft','approved','partially_paid','paid','void');

create table public.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id),
  bill_number text not null check (length(trim(bill_number)) > 0),   -- the vendor's own invoice number
  bill_date date not null,
  due_date date not null,
  currency char(3) not null check (currency in ('CAD','USD')),
  subtotal numeric(12,2) not null default 0,
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),  -- GST/HST charged by the vendor (input tax credit)
  total numeric(12,2) not null default 0,
  amount_paid numeric(12,2) not null default 0,
  balance numeric(12,2) generated always as (total - amount_paid) stored,
  status public.bill_status not null default 'draft',
  order_id uuid references public.orders(id),         -- carrier bill for a brokered load
  document_id uuid references public.documents(id),   -- scan of the vendor's invoice
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  void_reason text,
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or void_reason is not null),
  check (due_date >= bill_date)
);
-- The same vendor invoice number can only be entered once (duplicate bill protection).
create unique index vendor_bills_no_duplicates on public.vendor_bills (vendor_id, upper(trim(bill_number))) where status <> 'void';
create index vendor_bills_open_idx on public.vendor_bills (due_date) where status in ('approved','partially_paid');

create table public.vendor_bill_lines (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.vendor_bills(id) on delete cascade,
  account_code text not null references public.gl_accounts(code),
  description text not null check (length(trim(description)) > 0),
  amount numeric(12,2) not null check (amount <> 0),
  equipment_id uuid references public.equipment(id),
  order_id uuid references public.orders(id),
  created_at timestamptz not null default now()
);
create index vendor_bill_lines_bill_idx on public.vendor_bill_lines (bill_id);

create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.vendor_bills(id),
  amount numeric(12,2) not null check (amount <> 0),
  paid_on date not null default (now() at time zone 'America/Toronto')::date,
  method text not null default 'eft' check (method in ('eft','cheque','wire','credit_card','cash','other')),
  reference text,
  pay_from_account text references public.gl_accounts(code),
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (amount > 0 or notes is not null)
);
create index bill_payments_bill_idx on public.bill_payments (bill_id);

create or replace function app.bill_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' and (
       new.vendor_id is distinct from old.vendor_id or new.bill_number is distinct from old.bill_number
    or new.bill_date is distinct from old.bill_date or new.currency is distinct from old.currency
    or new.tax_amount is distinct from old.tax_amount or new.due_date is distinct from old.due_date) then
    raise exception 'This bill is approved; void it and enter it again to change it' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'void' and new.status <> 'void' then
    raise exception 'A void bill cannot be reopened' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'approved' and old.status = 'draft' then
    if auth.uid() is not null and not app.has_perm('accounting.approve') then
      raise exception 'You do not have permission to approve bills' using errcode = '42501';
    end if;
    if new.subtotal + new.tax_amount <= 0 then raise exception 'A bill must have a total above zero' using errcode = '23514'; end if;
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  if tg_op = 'UPDATE' and new.status = 'void' and old.status <> 'void' and old.amount_paid <> 0 then
    raise exception 'Reverse the payments on this bill before voiding it' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status in ('partially_paid','paid') and new.status is distinct from old.status and pg_trigger_depth() <= 1 then
    raise exception 'Paid status comes from recorded payments' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.status = 'draft' and old.status <> 'draft' then
    raise exception 'An approved bill cannot go back to draft' using errcode = '42501';
  end if;
  new.total := new.subtotal + new.tax_amount;
  new.updated_at := now();
  return new;
end $$;
create trigger vendor_bills_before before insert or update on public.vendor_bills for each row execute function app.bill_before();

create or replace function app.bill_lines_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare st public.bill_status;
begin
  select status into st from public.vendor_bills where id = coalesce(new.bill_id, old.bill_id);
  if st is not null and st <> 'draft' then raise exception 'Lines can only change while the bill is a draft' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger vendor_bill_lines_guard before insert or update or delete on public.vendor_bill_lines for each row execute function app.bill_lines_guard();

create or replace function app.bill_lines_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare b uuid := coalesce(new.bill_id, old.bill_id);
begin
  update public.vendor_bills set subtotal = coalesce((select sum(amount) from public.vendor_bill_lines where bill_id = b), 0) where id = b;
  return null;
end $$;
create trigger vendor_bill_lines_total after insert or update or delete on public.vendor_bill_lines for each row execute function app.bill_lines_total();

-- Approved bills post: expenses and input tax credits debited, accounts payable credited. Voids reverse.
create or replace function app.post_bill() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric; lines jsonb; e uuid; today date := (now() at time zone 'America/Toronto')::date; vname text;
begin
  select name into vname from public.vendors where id = new.vendor_id;
  if new.status = 'approved' and old.status = 'draft' then
    r := app.fx_rate(new.currency, new.bill_date);
    select jsonb_agg(x) into lines from (
      select jsonb_build_object('account', l.account_code, 'debit', l.amount * r, 'vendor_id', new.vendor_id, 'order_id', l.order_id,
               'equipment_id', l.equipment_id, 'memo', l.description) x
        from public.vendor_bill_lines l where l.bill_id = new.id and l.amount > 0
      union all
      select jsonb_build_object('account', l.account_code, 'credit', -l.amount * r, 'vendor_id', new.vendor_id, 'order_id', l.order_id,
               'equipment_id', l.equipment_id, 'memo', l.description)
        from public.vendor_bill_lines l where l.bill_id = new.id and l.amount < 0
      union all
      select jsonb_build_object('account', app.gl('itc'), 'debit', new.tax_amount * r, 'vendor_id', new.vendor_id, 'memo', 'GST/HST on ' || new.bill_number)
        where new.tax_amount > 0
      union all
      select jsonb_build_object('account', app.gl('ap'), 'credit', new.total * r, 'vendor_id', new.vendor_id, 'memo', vname || ' ' || new.bill_number)
    ) s;
    perform app.post_entry(new.bill_date, 'Bill ' || vname || ' #' || new.bill_number, 'bill', new.id, lines, new.currency, r);
  elsif new.status = 'void' and old.status <> 'draft' and old.status <> 'void' then
    select id into e from public.journal_entries where source_type = 'bill' and source_id = new.id;
    if e is not null then
      perform app.reverse_entry(e, greatest(today, (select entry_date from public.journal_entries where id = e)), 'bill_void', new.id,
        'Void bill ' || vname || ' #' || new.bill_number || ': ' || new.void_reason);
    end if;
  end if;
  return null;
end $$;
create trigger vendor_bills_post after update of status on public.vendor_bills for each row execute function app.post_bill();

create or replace function app.bill_payment_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.vendor_bills;
begin
  select * into b from public.vendor_bills where id = new.bill_id for update;
  if b.status not in ('approved','partially_paid','paid') then
    raise exception 'Only approved bills can be paid' using errcode = '42501';
  end if;
  if b.amount_paid + new.amount > b.total then
    raise exception 'This payment is more than the % % still owing', b.total - b.amount_paid, b.currency using errcode = '23514';
  end if;
  if b.amount_paid + new.amount < 0 then raise exception 'A reversal cannot exceed what was paid' using errcode = '23514'; end if;
  return new;
end $$;
create trigger bill_payments_before before insert on public.bill_payments for each row execute function app.bill_payment_before();

create or replace function app.bill_payment_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.vendor_bills; paid numeric; bill_rate numeric; pay_rate numeric; bank text; ap_cad numeric; bank_cad numeric; vname text;
begin
  select coalesce(sum(amount), 0) into paid from public.bill_payments where bill_id = new.bill_id;
  update public.vendor_bills set amount_paid = paid,
    status = case when paid >= total then 'paid'::public.bill_status when paid > 0 then 'partially_paid' else 'approved' end
  where id = new.bill_id returning * into b;
  select name into vname from public.vendors where id = b.vendor_id;
  select fx_rate into bill_rate from public.journal_entries where source_type = 'bill' and source_id = b.id;
  bill_rate := coalesce(bill_rate, app.fx_rate(b.currency, b.bill_date));
  pay_rate := app.fx_rate(b.currency, new.paid_on);
  bank := coalesce(new.pay_from_account, case b.currency when 'USD' then app.gl('bank_usd') else app.gl('bank_cad') end);
  ap_cad := round(new.amount * bill_rate, 2);
  bank_cad := round(new.amount * pay_rate, 2);
  perform app.post_entry(new.paid_on, case when new.amount < 0 then 'Bill payment reversal ' else 'Bill payment ' end || vname || ' #' || b.bill_number,
    'bill_payment', new.id, jsonb_build_array(
      jsonb_build_object('account', app.gl('ap'), 'debit', greatest(ap_cad, 0), 'credit', greatest(-ap_cad, 0), 'vendor_id', b.vendor_id),
      jsonb_build_object('account', bank, 'credit', greatest(bank_cad, 0), 'debit', greatest(-bank_cad, 0), 'vendor_id', b.vendor_id),
      jsonb_build_object('account', app.gl('fx'), 'debit', greatest(bank_cad - ap_cad, 0), 'credit', greatest(ap_cad - bank_cad, 0), 'memo', 'Exchange difference')),
    b.currency, pay_rate);
  return null;
end $$;
create trigger bill_payments_after after insert on public.bill_payments for each row execute function app.bill_payment_after();
create trigger bill_payments_no_change before update or delete on public.bill_payments for each row execute function app.payments_immutable();

-- Manual journal entry (accounting.approve). Lines: [{account, debit, credit, memo}].
create or replace function public.post_manual_entry(p_date date, p_memo text, p_lines jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm('accounting.approve') then
    raise exception 'You do not have permission to post journal entries' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'A journal entry needs at least two lines' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where not exists (select 1 from public.gl_accounts a where a.code = l->>'account' and a.active)) then
    raise exception 'Unknown or inactive account' using errcode = '22023';
  end if;
  return app.post_entry(p_date, p_memo, 'manual', null, p_lines);
end $$;
revoke execute on function public.post_manual_entry(date, text, jsonb) from public, anon;
grant execute on function public.post_manual_entry(date, text, jsonb) to authenticated;

create or replace function public.reverse_manual_entry(p_entry uuid, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e public.journal_entries;
begin
  if not app.has_perm('accounting.approve') then raise exception 'You do not have permission to reverse journal entries' using errcode = '42501'; end if;
  select * into e from public.journal_entries where id = p_entry;
  if e.id is null or e.source_type <> 'manual' then
    raise exception 'Only manual entries can be reversed here; void the invoice or bill instead' using errcode = '22023';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason' using errcode = '22023'; end if;
  return app.reverse_entry(e.id, p_date, 'manual', null, 'Reversal of #' || e.entry_number || ': ' || p_reason);
end $$;
revoke execute on function public.reverse_manual_entry(uuid, date, text) from public, anon;
grant execute on function public.reverse_manual_entry(uuid, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reports (callers need accounting.view through row-level security on journal tables)
-- ---------------------------------------------------------------------------
create or replace function public.trial_balance(p_from date, p_to date)
returns table (code text, name text, type text, opening numeric, debits numeric, credits numeric, closing numeric)
language sql stable security invoker set search_path = public as $$
  select a.code, a.name, a.type,
    coalesce(sum(l.debit - l.credit) filter (where e.entry_date < p_from), 0),
    coalesce(sum(l.debit) filter (where e.entry_date between p_from and p_to), 0),
    coalesce(sum(l.credit) filter (where e.entry_date between p_from and p_to), 0),
    coalesce(sum(l.debit - l.credit) filter (where e.entry_date <= p_to), 0)
  from public.gl_accounts a
  left join public.journal_lines l on l.account_code = a.code
  left join public.journal_entries e on e.id = l.entry_id
  group by a.code, a.name, a.type
  having count(l.id) > 0 or a.active
  order by a.code
$$;

create or replace function public.ap_aging()
returns table (vendor_id uuid, name text, currency char(3), current_amt numeric, d1_30 numeric, d31_60 numeric, d61_90 numeric, d90_plus numeric, total numeric, next_due date)
language sql stable security invoker set search_path = public as $$
  with t as (select (now() at time zone 'America/Toronto')::date as today)
  select v.id, v.name, b.currency,
    sum(b.balance) filter (where b.due_date >= t.today),
    sum(b.balance) filter (where t.today - b.due_date between 1 and 30),
    sum(b.balance) filter (where t.today - b.due_date between 31 and 60),
    sum(b.balance) filter (where t.today - b.due_date between 61 and 90),
    sum(b.balance) filter (where t.today - b.due_date > 90),
    sum(b.balance), min(b.due_date)
  from public.vendor_bills b join public.vendors v on v.id = b.vendor_id cross join t
  where b.status in ('approved','partially_paid') and b.balance > 0
  group by v.id, v.name, b.currency order by min(b.due_date)
$$;
grant execute on function public.trial_balance(date, date), public.ap_aging() to authenticated;

-- Lock or unlock a month.
create or replace function public.set_period_lock(p_month date, p_locked boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm('accounting.approve') then raise exception 'You do not have permission to lock periods' using errcode = '42501'; end if;
  insert into public.accounting_periods (month, locked_at, locked_by, note)
  values (date_trunc('month', p_month)::date, case when p_locked then now() end, case when p_locked then auth.uid() end, p_note)
  on conflict (month) do update set locked_at = excluded.locked_at, locked_by = excluded.locked_by, note = coalesce(excluded.note, accounting_periods.note);
end $$;
revoke execute on function public.set_period_lock(date, boolean, text) from public, anon;
grant execute on function public.set_period_lock(date, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Invoice emails and payment reminders
-- ---------------------------------------------------------------------------
alter table public.companies
  add column reminders_enabled boolean not null default false,
  add column reminder_days_before int not null default 2 check (reminder_days_before between 0 and 30),
  add column reminder_interval_days int not null default 1 check (reminder_interval_days between 1 and 30),
  add column payment_instructions text;
alter table public.invoices
  add column disputed boolean not null default false,
  add column reminders_paused boolean not null default false,
  add column reminders_paused_reason text,
  add column last_reminder_at timestamptz,
  add column reminder_count int not null default 0;
grant update (disputed, reminders_paused, reminders_paused_reason) on public.invoices to authenticated;

create table public.email_logs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('invoice','reminder','other')),
  invoice_id uuid references public.invoices(id),
  to_addresses text[] not null,
  subject text not null,
  attachments text[] not null default '{}',
  status text not null check (status in ('sent','failed')),
  provider_id text,
  error text,
  sent_on date not null default (now() at time zone 'America/Toronto')::date,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index email_logs_invoice_idx on public.email_logs (invoice_id, created_at desc);
-- At most one reminder per invoice per day, however often the job runs.
create unique index email_logs_one_reminder_a_day on public.email_logs (invoice_id, sent_on) where kind = 'reminder' and status = 'sent';

-- Invoices whose reminder is due now (called by the server's reminder job with the service role).
create or replace function public.invoices_due_for_reminder() returns setof public.invoices
language sql stable security definer set search_path = public as $$
  with co as (select * from public.companies where id = 1), t as (select (now() at time zone 'America/Toronto')::date as today)
  select i.* from public.invoices i, co, t
  where co.reminders_enabled and i.status in ('sent','partially_paid') and i.balance > 0
    and not i.disputed and not i.reminders_paused
    and i.due_date - t.today <= co.reminder_days_before
    and (i.last_reminder_at is null
         or (i.last_reminder_at at time zone 'America/Toronto')::date <= t.today - co.reminder_interval_days)
$$;
revoke execute on function public.invoices_due_for_reminder() from public, anon, authenticated;
grant execute on function public.invoices_due_for_reminder() to service_role;

create or replace function app.email_log_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'reminder' and new.status = 'sent' then
    update public.invoices set last_reminder_at = new.created_at, reminder_count = reminder_count + 1 where id = new.invoice_id;
  end if;
  if new.status = 'failed' then
    perform app.notify('accounting', 'Email failed: ' || new.subject, new.error, case when new.invoice_id is not null then '/accounting/invoices/' || new.invoice_id end,
      'accounting.edit', null, 'warning', 'email-failed-' || coalesce(new.invoice_id::text, new.id::text), 'invoices', new.invoice_id::text);
  end if;
  return null;
end $$;
create trigger email_logs_after after insert on public.email_logs for each row execute function app.email_log_after();

-- ---------------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------------
alter table public.gl_accounts enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.accounting_periods enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;
alter table public.vendors enable row level security;
alter table public.vendor_bills enable row level security;
alter table public.vendor_bill_lines enable row level security;
alter table public.bill_payments enable row level security;
alter table public.email_logs enable row level security;

create policy gl_accounts_read on public.gl_accounts for select to authenticated using (app.has_perm('accounting.view'));
create policy gl_accounts_write on public.gl_accounts for all to authenticated using (app.has_perm('accounting.approve')) with check (app.has_perm('accounting.approve'));
create policy exchange_rates_read on public.exchange_rates for select to authenticated using (app.has_perm('accounting.view'));
create policy exchange_rates_insert on public.exchange_rates for insert to authenticated with check (app.has_perm('accounting.edit'));
create policy periods_read on public.accounting_periods for select to authenticated using (app.has_perm('accounting.view'));
create policy journal_entries_read on public.journal_entries for select to authenticated using (app.has_perm('accounting.view'));
create policy journal_lines_read on public.journal_lines for select to authenticated using (app.has_perm('accounting.view'));
create policy vendors_read on public.vendors for select to authenticated using (app.has_perm('accounting.view') or app.has_perm('brokerage.view'));
create policy vendors_write on public.vendors for all to authenticated using (app.has_perm('accounting.edit')) with check (app.has_perm('accounting.edit'));
create policy vendor_bills_read on public.vendor_bills for select to authenticated using (app.has_perm('accounting.view'));
create policy vendor_bills_insert on public.vendor_bills for insert to authenticated with check (app.has_perm('accounting.edit'));
create policy vendor_bills_update on public.vendor_bills for update to authenticated using (app.has_perm('accounting.edit')) with check (app.has_perm('accounting.edit'));
create policy vendor_bills_delete on public.vendor_bills for delete to authenticated using (app.has_perm('accounting.edit') and status = 'draft');
create policy vendor_bill_lines_read on public.vendor_bill_lines for select to authenticated using (app.has_perm('accounting.view'));
create policy vendor_bill_lines_write on public.vendor_bill_lines for all to authenticated using (app.has_perm('accounting.edit')) with check (app.has_perm('accounting.edit'));
create policy bill_payments_read on public.bill_payments for select to authenticated using (app.has_perm('accounting.view'));
create policy bill_payments_insert on public.bill_payments for insert to authenticated with check (app.has_perm('accounting.edit'));
create policy email_logs_read on public.email_logs for select to authenticated using (app.has_perm('accounting.view'));

revoke all on public.gl_accounts, public.exchange_rates, public.accounting_periods, public.journal_entries, public.journal_lines,
  public.vendors, public.vendor_bills, public.vendor_bill_lines, public.bill_payments, public.email_logs from authenticated;
grant select, insert on public.gl_accounts to authenticated;
grant update (name, active) on public.gl_accounts to authenticated;
grant select, insert on public.exchange_rates to authenticated;
grant select on public.accounting_periods, public.journal_entries, public.journal_lines, public.email_logs to authenticated;
grant select, insert, update on public.vendors to authenticated;
grant select, insert, delete on public.vendor_bills to authenticated;
grant update (vendor_id, bill_number, bill_date, due_date, currency, tax_amount, status, order_id, document_id, void_reason, notes) on public.vendor_bills to authenticated;
grant select, insert, update, delete on public.vendor_bill_lines to authenticated;
grant select, insert on public.bill_payments to authenticated;

create trigger audit_vendors after insert or update or delete on public.vendors for each row execute function app.audit();
create trigger audit_vendor_bills after insert or update or delete on public.vendor_bills for each row execute function app.audit();
create trigger audit_bill_payments after insert on public.bill_payments for each row execute function app.audit();
create trigger audit_exchange_rates after insert on public.exchange_rates for each row execute function app.audit();
create trigger audit_gl_accounts after insert or update on public.gl_accounts for each row execute function app.audit();
create trigger audit_accounting_periods after insert or update on public.accounting_periods for each row execute function app.audit();
