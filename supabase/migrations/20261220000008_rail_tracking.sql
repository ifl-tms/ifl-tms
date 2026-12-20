-- IFL-TMS Phase 2a: CN / CPKC rail tracking.
-- There is no live CN or CPKC connection: events come from manual entry, CSV files
-- exported from the railways' customer portals, or (later) EDI 315/322 files.
-- Nothing here logs in to, scrapes, or bypasses a railway website.

create type public.rail_event_type as enum (
  'in_transit',     -- on the train / moving toward the ramp
  'arrived',        -- arrived at the rail terminal, not yet grounded/available
  'available',      -- grounded and released for pickup
  'on_hold',        -- customs / railway / freight hold
  'hold_released',  -- a hold was cleared
  'lfd_set',        -- last free day published or changed
  'outgated',       -- left the terminal (picked up)
  'ingated',        -- empty / export ingated at terminal
  'other'
);

alter table public.orders
  add column rail_status public.rail_event_type,
  add column rail_location text,
  add column rail_updated_at timestamptz,
  add column rail_hold_reason text;

create table public.rail_import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  rail_company public.rail_company,
  rows_total int not null default 0,
  rows_matched int not null default 0,
  rows_unmatched int not null default 0,
  rows_duplicate int not null default 0,
  rows_error int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.rail_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  container_number text not null check (container_number ~ '^[A-Z]{4}[0-9]{6,7}$'),
  rail_company public.rail_company,
  event_type public.rail_event_type not null,
  event_at timestamptz not null,
  location text,
  eta timestamptz,
  last_free_day date,
  hold_reason text,
  notes text,
  source text not null default 'manual' check (source in ('manual','csv','edi')),
  batch_id uuid references public.rail_import_batches(id) on delete set null,
  raw jsonb,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index rail_events_dedupe on public.rail_events (container_number, event_type, event_at);
create index rail_events_order_idx on public.rail_events (order_id, event_at desc);
create index rail_events_unmatched_idx on public.rail_events (container_number) where order_id is null;

-- Normalise and match the event to the open load carrying that container.
create or replace function app.rail_event_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.container_number := upper(regexp_replace(coalesce(new.container_number, ''), '[^A-Za-z0-9]', '', 'g'));
  if new.order_id is null then
    select id into new.order_id from public.orders
    where container_number = new.container_number and status not in ('completed','cancelled')
    order by created_at desc limit 1;
  end if;
  if new.rail_company is null and new.order_id is not null then
    select rail_company into new.rail_company from public.orders where id = new.order_id;
  end if;
  return new;
end $$;
create trigger rail_events_before before insert or update of order_id, container_number on public.rail_events
for each row execute function app.rail_event_before();

-- Roll the newest event up onto the load, move "upcoming" loads to "available", and alert dispatch.
create or replace function app.rail_event_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.orders;
begin
  if new.order_id is null then return new; end if;
  select * into o from public.orders where id = new.order_id;
  if o.id is null then return new; end if;

  if o.rail_updated_at is null or new.event_at >= o.rail_updated_at then
    update public.orders set
      rail_status = new.event_type,
      rail_location = coalesce(new.location, rail_location),
      rail_updated_at = new.event_at,
      rail_hold_reason = case when new.event_type = 'on_hold' then coalesce(new.hold_reason, 'Hold (no reason given)')
                              when new.event_type in ('hold_released','available','outgated') then null
                              else rail_hold_reason end,
      status = case when new.event_type = 'available' and status = 'upcoming' then 'available'::public.order_status else status end
    where id = o.id;
  end if;

  if new.last_free_day is not null and new.last_free_day is distinct from o.last_free_day then
    update public.orders set last_free_day = new.last_free_day where id = o.id;
  end if;
  if new.eta is not null and new.eta is distinct from o.estimated_arrival then
    update public.orders set estimated_arrival = new.eta where id = o.id;
  end if;

  if new.event_type = 'available' then
    perform app.notify('rail', 'Container available: ' || new.container_number,
      o.order_number || coalesce(' at ' || new.location, '') || coalesce('. Last free day ' || coalesce(new.last_free_day, o.last_free_day)::text, ''),
      '/orders/' || o.id, 'dispatch.view', null, 'info', 'rail-available-' || o.id, 'orders', o.id::text);
  elsif new.event_type = 'on_hold' then
    perform app.notify('rail', 'Rail hold: ' || new.container_number,
      o.order_number || ': ' || coalesce(new.hold_reason, 'no reason given'),
      '/orders/' || o.id, 'dispatch.view', null, 'warning', 'rail-hold-' || o.id || '-' || new.event_at, 'orders', o.id::text);
  end if;
  return new;
end $$;
create trigger rail_events_after after insert or update of order_id on public.rail_events
for each row execute function app.rail_event_after();

create trigger audit_rail_events after insert or update or delete on public.rail_events
for each row execute function app.audit();

alter table public.rail_events enable row level security;
alter table public.rail_import_batches enable row level security;

create policy rail_events_read on public.rail_events for select to authenticated using (app.has_perm('dispatch.view'));
create policy rail_events_insert on public.rail_events for insert to authenticated with check (app.has_perm('dispatch.edit'));
-- Only linking an unmatched event to a load may change later; events are otherwise kept as received.
create policy rail_events_update on public.rail_events for update to authenticated
  using (app.has_perm('dispatch.edit')) with check (app.has_perm('dispatch.edit'));
create policy rail_events_delete on public.rail_events for delete to authenticated
  using (app.has_perm('dispatch.edit') and source = 'manual' and created_by = auth.uid());

create policy rail_batches_read on public.rail_import_batches for select to authenticated using (app.has_perm('dispatch.view'));
create policy rail_batches_insert on public.rail_import_batches for insert to authenticated with check (app.has_perm('dispatch.edit'));
create policy rail_batches_update on public.rail_import_batches for update to authenticated
  using (app.has_perm('dispatch.edit') and created_by = auth.uid()) with check (app.has_perm('dispatch.edit'));

grant select, insert, delete on public.rail_events to authenticated;
grant update (order_id) on public.rail_events to authenticated;
grant select, insert, update on public.rail_import_batches to authenticated;

-- When a load gets its container number later, pick up events that arrived before it was booked.
create or replace function app.order_claim_rail_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.container_number is not null and (tg_op = 'INSERT' or new.container_number is distinct from old.container_number)
     and new.status not in ('completed','cancelled') then
    update public.rail_events set order_id = new.id
    where order_id is null and container_number = new.container_number and event_at > now() - interval '60 days';
  end if;
  return new;
end $$;
create trigger orders_claim_rail_events after insert or update of container_number on public.orders
for each row execute function app.order_claim_rail_events();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.rail_events;
  end if;
end $$;
