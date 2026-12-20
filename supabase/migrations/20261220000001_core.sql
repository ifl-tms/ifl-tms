-- IFL-TMS core: company profile, users, roles, permissions, audit trail, notifications.
-- Timestamps are stored as timestamptz (UTC). The business timezone is America/Toronto.

create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to authenticated, anon, service_role;

-- ---------------------------------------------------------------------------
-- Company profile and settings (single row)
-- ---------------------------------------------------------------------------
create table public.companies (
  id smallint primary key default 1 check (id = 1),
  legal_name text not null,
  short_name text not null,
  email text,
  phone text,
  address_line1 text,
  city text,
  province text,
  postal_code text,
  country text not null default 'CA',
  timezone text not null default 'America/Toronto',
  base_currency char(3) not null default 'CAD' check (base_currency in ('CAD','USD')),
  gst_hst_number text,
  cvor_number text,
  -- Terminal free time before terminal waiting is billable (minutes).
  terminal_free_minutes int not null default 120 check (terminal_free_minutes >= 0),
  -- Waiting time is billed in increments of this many minutes (rounded up).
  waiting_increment_minutes int not null default 15 check (waiting_increment_minutes between 1 and 60),
  driver_update_interval_minutes int not null default 30 check (driver_update_interval_minutes between 5 and 240),
  invoice_escalation_hours int not null default 24 check (invoice_escalation_hours between 1 and 168),
  modules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.companies (legal_name, short_name, email, phone, address_line1, city, province, country)
values ('I FREIGHT LOGISTICS LTD', 'IFL', 'ifreightlog@gmail.com', '905-769-2003', '10335 Hwy 50', 'Vaughan', 'ON', 'CA');

-- ---------------------------------------------------------------------------
-- Roles and permissions
-- ---------------------------------------------------------------------------
create table public.roles (
  id text primary key check (id ~ '^[a-z_]+$'),
  name text not null,
  description text,
  is_system boolean not null default false,
  is_staff boolean not null default true,
  sort_order int not null default 100
);

create table public.permissions (
  code text primary key check (code ~ '^[a-z_]+\.[a-z_]+$'),
  module text not null,
  description text not null
);

create table public.role_permissions (
  role_id text not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission_code)
);

insert into public.roles (id, name, description, is_system, is_staff, sort_order) values
  ('owner', 'Owner', 'Full access to everything', true, true, 1),
  ('administrator', 'Administrator', 'Manages users, settings and all departments', true, true, 2),
  ('dispatch_manager', 'Dispatch manager', 'Runs dispatch, approves charges', true, true, 10),
  ('dispatcher', 'Dispatcher', 'Books and dispatches loads', true, true, 11),
  ('brokerage_manager', 'Brokerage manager', 'Subcontracts loads to outside carriers', true, true, 20),
  ('accountant', 'Accountant', 'Invoicing, receivables, payables and reports', true, true, 30),
  ('payroll_admin', 'Payroll administrator', 'Driver payroll and settlements', true, true, 31),
  ('safety_manager', 'Safety manager', 'Safety, compliance and driver files', true, true, 40),
  ('fleet_manager', 'Fleet manager', 'Trucks, trailers, chassis and maintenance', true, true, 41),
  ('yard_manager', 'Yard manager', 'Container yard and storage', true, true, 50),
  ('mechanic', 'Mechanic', 'Repair and maintenance records', true, true, 51),
  ('driver', 'Driver', 'Own assigned loads and personal records only', true, false, 60),
  ('customer', 'Customer', 'Own company orders, invoices and documents only', true, false, 70),
  ('carrier', 'External carrier', 'Own brokered loads only', true, false, 71),
  ('pending', 'Pending approval', 'Signed up, waiting for the owner to assign a role', true, false, 99);

insert into public.permissions (code, module, description) values
  ('dashboard.view', 'Dashboard', 'See the operations dashboard'),
  ('dashboard.financials', 'Dashboard', 'See revenue, profit and other financial figures'),
  ('customers.view', 'Customers', 'See customers'),
  ('customers.edit', 'Customers', 'Add and edit customers, contacts and rates'),
  ('customers.credit', 'Customers', 'Approve or reject credit and change credit limits'),
  ('dispatch.view', 'Dispatch', 'See the dispatch board and orders'),
  ('dispatch.edit', 'Dispatch', 'Create, edit, assign and update orders'),
  ('dispatch.rates', 'Dispatch', 'See and edit rates and revenue on orders'),
  ('dispatch.columns', 'Dispatch', 'Change the shared dispatch board columns'),
  ('charges.approve', 'Dispatch', 'Approve or reject additional load charges'),
  ('fleet.view', 'Fleet', 'See trucks, trailers, chassis and equipment'),
  ('fleet.edit', 'Fleet', 'Add and edit equipment'),
  ('drivers.view', 'Drivers', 'See driver list and contact details'),
  ('drivers.edit', 'Drivers', 'Add and edit drivers'),
  ('locations.edit', 'Dispatch', 'Add and edit terminals and locations'),
  ('documents.view', 'Documents', 'See load and company documents'),
  ('documents.upload', 'Documents', 'Upload documents'),
  ('accounting.view', 'Accounting', 'See invoices, payments and reports'),
  ('accounting.edit', 'Accounting', 'Prepare and send invoices, record payments'),
  ('payroll.view', 'Payroll', 'See payroll'),
  ('payroll.edit', 'Payroll', 'Prepare and approve payroll'),
  ('safety.view', 'Safety', 'See safety and compliance records'),
  ('safety.edit', 'Safety', 'Edit safety and compliance records'),
  ('yard.view', 'Yard', 'See container yard inventory'),
  ('yard.edit', 'Yard', 'Gate containers in and out'),
  ('brokerage.view', 'Brokerage', 'See brokered loads and carriers'),
  ('brokerage.edit', 'Brokerage', 'Manage carriers and brokered loads'),
  ('settings.manage', 'Administration', 'Change company settings, charge types and automation'),
  ('users.manage', 'Administration', 'Invite users and change their roles'),
  ('roles.manage', 'Administration', 'Change what each role can do'),
  ('audit.view', 'Administration', 'See the audit log and employee activity');

-- Default role permissions. The owner always has every permission (see app.has_perm).
insert into public.role_permissions (role_id, permission_code)
select 'administrator', code from public.permissions;

insert into public.role_permissions (role_id, permission_code)
select r, p from (values
  ('dispatch_manager', array['dashboard.view','customers.view','customers.edit','dispatch.view','dispatch.edit','dispatch.rates','dispatch.columns','charges.approve','fleet.view','drivers.view','locations.edit','documents.view','documents.upload','brokerage.view']),
  ('dispatcher', array['dashboard.view','customers.view','dispatch.view','dispatch.edit','fleet.view','drivers.view','locations.edit','documents.view','documents.upload']),
  ('brokerage_manager', array['dashboard.view','customers.view','dispatch.view','dispatch.edit','dispatch.rates','documents.view','documents.upload','brokerage.view','brokerage.edit']),
  ('accountant', array['dashboard.view','dashboard.financials','customers.view','customers.edit','customers.credit','dispatch.view','dispatch.rates','charges.approve','documents.view','documents.upload','accounting.view','accounting.edit','brokerage.view']),
  ('payroll_admin', array['dashboard.view','drivers.view','dispatch.view','documents.view','payroll.view','payroll.edit']),
  ('safety_manager', array['dashboard.view','drivers.view','drivers.edit','fleet.view','fleet.edit','documents.view','documents.upload','safety.view','safety.edit']),
  ('fleet_manager', array['dashboard.view','fleet.view','fleet.edit','drivers.view','documents.view','documents.upload','safety.view']),
  ('yard_manager', array['dashboard.view','customers.view','yard.view','yard.edit','documents.view','documents.upload']),
  ('mechanic', array['fleet.view','documents.upload'])
) as t(r, perms), unnest(perms) as p;

-- ---------------------------------------------------------------------------
-- User profiles (one per Supabase Auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text,
  role_id text not null default 'pending' references public.roles(id),
  active boolean not null default true,
  driver_id uuid,      -- set for driver logins (FK added in dispatch migration)
  customer_id uuid,    -- set for customer portal logins
  carrier_id uuid,     -- set for external carrier logins
  preferred_language text not null default 'en' check (preferred_language in ('en','pa')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_role_idx on public.profiles(role_id);

-- ---------------------------------------------------------------------------
-- Permission helpers used by row-level security and the app
-- ---------------------------------------------------------------------------
create or replace function app.current_role_id() returns text
language sql stable security definer set search_path = public as $$
  select role_id from public.profiles where id = auth.uid() and active
$$;

create or replace function app.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles pr
    where pr.id = auth.uid() and pr.active
      and (pr.role_id = 'owner'
           or exists (select 1 from public.role_permissions rp
                      where rp.role_id = pr.role_id and rp.permission_code = p))
  )
$$;

create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles pr join public.roles r on r.id = pr.role_id
                 where pr.id = auth.uid() and pr.active and r.is_staff)
$$;

create or replace function app.my_driver_id() returns uuid
language sql stable security definer set search_path = public as $$
  select driver_id from public.profiles where id = auth.uid() and active and role_id = 'driver'
$$;

create or replace function app.my_customer_id() returns uuid
language sql stable security definer set search_path = public as $$
  select customer_id from public.profiles where id = auth.uid() and active and role_id = 'customer'
$$;

-- Public wrapper so the app can ask "what can I do?" in one call.
create or replace function public.my_permissions() returns setof text
language sql stable security definer set search_path = public as $$
  select p.code from public.permissions p
  where app.has_perm(p.code)
$$;

grant execute on all functions in schema app to authenticated, service_role;
grant execute on function public.my_permissions() to authenticated;

-- New sign-ups get a profile. The very first user becomes the owner; everyone
-- after that waits as "pending" until the owner assigns a role.
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role_id)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when not exists (select 1 from public.profiles) then 'owner' else 'pending' end
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function app.handle_new_user();

-- Keep updated_at fresh.
create or replace function app.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
for each row execute function app.touch_updated_at();
create trigger companies_touch before update on public.companies
for each row execute function app.touch_updated_at();

-- Only users.manage may change role/active, and nobody but the owner can
-- create another owner or change the owner's row.
create or replace function app.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- service role / migrations
  if (new.role_id is distinct from old.role_id or new.active is distinct from old.active
      or new.driver_id is distinct from old.driver_id or new.customer_id is distinct from old.customer_id
      or new.carrier_id is distinct from old.carrier_id) then
    if not app.has_perm('users.manage') then
      raise exception 'You do not have permission to change roles or access' using errcode = '42501';
    end if;
    if (new.role_id = 'owner' or old.role_id = 'owner') and app.current_role_id() <> 'owner' then
      raise exception 'Only the owner can grant or remove owner access' using errcode = '42501';
    end if;
    if old.id = auth.uid() and old.role_id = 'owner' and new.role_id <> 'owner' then
      raise exception 'The owner cannot remove their own owner access' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger profiles_guard before update on public.profiles
for each row execute function app.guard_profile_update();

-- ---------------------------------------------------------------------------
-- Audit log: every insert/update/delete on audited tables, append-only.
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text,
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  changed_fields text[],
  old_data jsonb,
  new_data jsonb,
  actor_id uuid,
  actor_email text,
  at timestamptz not null default now()
);
create index audit_logs_table_record_idx on public.audit_logs(table_name, record_id);
create index audit_logs_at_idx on public.audit_logs(at desc);
create index audit_logs_actor_idx on public.audit_logs(actor_id);

create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(k) into changed from jsonb_object_keys(n) k
    where k not in ('updated_at','version') and (o->k) is distinct from (n->k);
    if changed is null then return new; end if;
  end if;
  insert into public.audit_logs (table_name, record_id, action, changed_fields, old_data, new_data, actor_id, actor_email)
  values (tg_table_name, coalesce(n->>'id', o->>'id', n->>'code', o->>'code'), tg_op, changed, o, n,
          auth.uid(), (select email from public.profiles where id = auth.uid()));
  return coalesce(new, old);
end $$;

create or replace function app.block_audit_changes() returns trigger language plpgsql as $$
begin
  raise exception 'Audit records cannot be changed or deleted' using errcode = '42501';
end $$;
create trigger audit_logs_immutable before update or delete on public.audit_logs
for each row execute function app.block_audit_changes();

create trigger audit_profiles after insert or update or delete on public.profiles
for each row execute function app.audit();
create trigger audit_role_permissions after insert or update or delete on public.role_permissions
for each row execute function app.audit();
create trigger audit_companies after update on public.companies
for each row execute function app.audit();

-- ---------------------------------------------------------------------------
-- Notifications (in-app notification centre) and tasks
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles(id) on delete cascade, -- null = everyone with the role/permission
  recipient_permission text references public.permissions(code),
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  category text not null,
  title text not null,
  body text,
  link text,
  entity_table text,
  entity_id text,
  dedupe_key text,
  persistent boolean not null default false, -- stays until resolved, not just read
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index notifications_dedupe_idx on public.notifications(dedupe_key) where dedupe_key is not null and resolved_at is null;
create index notifications_recipient_idx on public.notifications(recipient_id, created_at desc);

create table public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, profile_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  department text not null,
  assigned_to uuid references public.profiles(id),
  due_at timestamptz,
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  entity_table text,
  entity_id text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index tasks_open_idx on public.tasks(status, due_at);

-- Helper to raise a notification without duplicates.
create or replace function app.notify(
  p_category text, p_title text, p_body text, p_link text,
  p_permission text default null, p_recipient uuid default null,
  p_severity text default 'info', p_dedupe text default null,
  p_entity_table text default null, p_entity_id text default null, p_persistent boolean default false
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (category, title, body, link, recipient_permission, recipient_id,
                                    severity, dedupe_key, entity_table, entity_id, persistent)
  values (p_category, p_title, p_body, p_link, p_permission, p_recipient, p_severity, p_dedupe,
          p_entity_table, p_entity_id, p_persistent)
  on conflict (dedupe_key) where dedupe_key is not null and resolved_at is null do nothing;
end $$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;
alter table public.tasks enable row level security;

create policy companies_read on public.companies for select to authenticated using (true);
create policy companies_update on public.companies for update to authenticated
  using (app.has_perm('settings.manage')) with check (app.has_perm('settings.manage'));

create policy roles_read on public.roles for select to authenticated using (true);
create policy roles_write on public.roles for all to authenticated
  using (app.has_perm('roles.manage')) with check (app.has_perm('roles.manage') and not is_system);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (app.has_perm('roles.manage') and role_id <> 'owner')
  with check (app.has_perm('roles.manage') and role_id <> 'owner');

create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or app.is_staff());
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid() or app.has_perm('users.manage'))
  with check (id = auth.uid() or app.has_perm('users.manage'));

create policy audit_read on public.audit_logs for select to authenticated using (app.has_perm('audit.view'));

create policy notifications_read on public.notifications for select to authenticated
  using (recipient_id = auth.uid()
         or (recipient_id is null and recipient_permission is not null and app.has_perm(recipient_permission))
         or (recipient_id is null and recipient_permission is null and app.is_staff()));
create policy notifications_resolve on public.notifications for update to authenticated
  using (recipient_id = auth.uid() or (recipient_permission is not null and app.has_perm(recipient_permission)))
  with check (true);

create policy notification_reads_own on public.notification_reads for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy tasks_read on public.tasks for select to authenticated
  using (assigned_to = auth.uid() or app.is_staff());
create policy tasks_write on public.tasks for all to authenticated
  using (app.is_staff()) with check (app.is_staff());

grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;
revoke delete on public.profiles from authenticated;
