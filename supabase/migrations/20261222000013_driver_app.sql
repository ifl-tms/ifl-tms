-- IFL-TMS Phase 3: driver app workflow, waiting-update checks, driver ↔ dispatch messaging.
--
-- The 14-step load workflow (Module 13):
--   1 accepted · 2 leaving_for_pickup · 3 arrived_pickup · 4 checked_in_pickup · 5 waiting_pickup (and 6, repeated
--   updates every 30 min) · 7 loaded · 8 leaving_for_delivery · 9 arrived_delivery · 10 unloading (repeated updates)
--   · 11 delivered · 12 leaving_for_empty_return · 13 empty_returned · 14 completed (automatic).
-- Drivers never write to orders directly: every step goes through public.driver_step(), which checks that the load is
-- theirs and the step is the next one allowed, then updates the load, its times and its status.

alter table public.orders
  add column driver_step text,
  add column driver_step_at timestamptz,
  add column driver_accepted_at timestamptz,
  add column driver_eta timestamptz,
  add column waiting_reason text,
  add column waiting_since timestamptz,
  add column last_driver_update_at timestamptz;

create table public.driver_status_updates (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  driver_id uuid not null references public.drivers(id),
  step text not null check (step in ('accepted','leaving_for_pickup','arrived_pickup','checked_in_pickup','waiting_pickup',
    'loaded','leaving_for_delivery','arrived_delivery','unloading','delivered','leaving_for_empty_return','empty_returned','completed')),
  detail text check (detail is null or detail in ('waiting_dock','dock_assigned','loading','unloading','terminal_delay','container_unavailable','other_delay')),
  note text check (length(note) <= 1000),
  eta timestamptz,
  latitude numeric(9,6) check (latitude between -90 and 90),
  longitude numeric(9,6) check (longitude between -180 and 180),
  gps_accuracy_m numeric(8,1),
  recorded_at timestamptz not null default now(),   -- when the driver tapped (may be earlier if sent after being offline)
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) default auth.uid()
);
create index driver_status_updates_order_idx on public.driver_status_updates (order_id, created_at);
create index driver_status_updates_driver_idx on public.driver_status_updates (driver_id, created_at desc);

alter table public.driver_status_updates enable row level security;
create policy driver_status_updates_read on public.driver_status_updates for select to authenticated
  using (app.has_perm('dispatch.view') or driver_id = app.my_driver_id());
grant select on public.driver_status_updates to authenticated;
-- No insert/update grants: rows are written by driver_step() only.

-- Step order and what each step needs.
create or replace function app.driver_step_seq(p text) returns int language sql immutable as $$
  select case p when 'accepted' then 1 when 'leaving_for_pickup' then 2 when 'arrived_pickup' then 3 when 'checked_in_pickup' then 4
    when 'waiting_pickup' then 5 when 'loaded' then 7 when 'leaving_for_delivery' then 8 when 'arrived_delivery' then 9
    when 'unloading' then 10 when 'delivered' then 11 when 'leaving_for_empty_return' then 12 when 'empty_returned' then 13
    when 'completed' then 14 end
$$;

create or replace function app.order_needs_return(o public.orders) returns boolean language sql stable as $$
  select o.empty_return_location_id is not null or o.load_type in ('import','export')
$$;

create or replace function public.driver_step(
  p_order uuid, p_step text, p_detail text default null, p_note text default null, p_eta timestamptz default null,
  p_lat numeric default null, p_lng numeric default null, p_accuracy numeric default null, p_recorded_at timestamptz default null,
  p_container text default null, p_chassis text default null, p_seal text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := app.my_driver_id();
  o public.orders;
  cur int; nxt int := app.driver_step_seq(p_step);
  v_at timestamptz := least(coalesce(p_recorded_at, now()), now());
  new_status public.order_status;
  has_doc boolean; cont text; ch_id uuid; ch_unit text; issues text[] := '{}';
begin
  if me is null then raise exception 'Only a signed-in driver can update a load' using errcode = '42501'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found or o.driver_id is distinct from me then raise exception 'This load is not assigned to you' using errcode = '42501'; end if;
  if o.status in ('completed','cancelled','on_hold') then
    raise exception 'This load is %; ask dispatch', replace(o.status::text, '_', ' ') using errcode = 'P0001';
  end if;
  if nxt is null or p_step = 'completed' then raise exception 'Unknown step %', p_step using errcode = '22023'; end if;
  if v_at < now() - interval '12 hours' then raise exception 'Update time is too far in the past' using errcode = '22023'; end if;
  cur := coalesce(app.driver_step_seq(o.driver_step), 0);

  -- Waiting and unloading updates repeat; every other step must be the next one (5 may be skipped, so may 10).
  if p_step in ('waiting_pickup','unloading') and cur = nxt then
    null;
  elsif not (nxt = cur + 1
          or (cur = 4 and nxt = 7) or (cur = 3 and nxt = 5) or (cur = 3 and nxt = 7)     -- straight to loaded / waiting
          or (cur = 9 and nxt = 11)                                                     -- delivered without an unloading wait
          or (cur = 5 and nxt = 7) or (cur = 10 and nxt = 11)) then
    raise exception 'Next step should be % (you sent %)',
      case cur when 0 then 'accept the load' when 1 then 'leaving for pickup' when 2 then 'arrived at pickup' when 3 then 'checked in'
        when 4 then 'waiting / loaded' when 5 then 'loaded' when 7 then 'leaving for delivery' when 8 then 'arrived at delivery'
        when 9 then 'unloading / delivered' when 10 then 'delivered' when 11 then 'leaving for empty return' when 12 then 'empty returned' else 'none' end,
      replace(p_step, '_', ' ') using errcode = 'P0001';
  end if;
  if p_step in ('leaving_for_pickup','leaving_for_delivery','leaving_for_empty_return') and p_eta is null then
    raise exception 'Enter your ETA' using errcode = '22023';
  end if;
  if p_step in ('waiting_pickup','unloading') and p_detail is null then
    raise exception 'Choose what is happening' using errcode = '22023';
  end if;
  if p_step in ('leaving_for_empty_return','empty_returned') and not app.order_needs_return(o) then
    raise exception 'This load has no empty return' using errcode = 'P0001';
  end if;

  -- Paperwork that must be uploaded before the step is accepted.
  if p_step = 'delivered' then
    select exists (select 1 from public.documents where order_id = o.id and doc_type in ('pod','signed_bol')) into has_doc;
    if not has_doc then raise exception 'Upload the signed BOL or POD first' using errcode = 'P0001'; end if;
  elsif p_step = 'empty_returned' then
    select exists (select 1 from public.documents where order_id = o.id and doc_type = 'eir'
                   and created_at > coalesce(o.departed_delivery_at, o.created_at)) into has_doc;
    if not has_doc then raise exception 'Upload the EIR from the return first' using errcode = 'P0001'; end if;
  end if;

  -- Loaded: the driver confirms container, chassis and seal. Blanks on the load are filled in; differences are
  -- reported to dispatch instead of silently overwriting what dispatch entered.
  if p_step = 'loaded' then
    cont := nullif(upper(regexp_replace(coalesce(p_container, ''), '[^A-Za-z0-9]', '', 'g')), '');
    if o.load_type <> 'trailer' and cont is null and o.container_number is null then
      raise exception 'Enter the container number' using errcode = '22023';
    end if;
    if cont is not null and o.container_number is not null and cont <> o.container_number then
      issues := issues || ('container ' || cont || ' (load says ' || o.container_number || ')');
    end if;
    if p_chassis is not null and trim(p_chassis) <> '' then
      select id, unit_number into ch_id, ch_unit from public.equipment where type = 'chassis' and upper(trim(unit_number)) = upper(trim(p_chassis));
      if ch_id is null then issues := issues || ('chassis ' || trim(p_chassis) || ' is not in the fleet list');
      elsif o.chassis_id is not null and o.chassis_id <> ch_id then issues := issues || ('chassis ' || ch_unit || ' (load has a different chassis)');
      end if;
    end if;
    if p_seal is not null and trim(p_seal) <> '' and o.seal_number is not null and upper(trim(p_seal)) <> upper(o.seal_number) then
      issues := issues || ('seal ' || trim(p_seal) || ' (load says ' || o.seal_number || ')');
    end if;
  end if;

  new_status := case p_step
    when 'accepted' then case when o.status in ('upcoming','available','to_dispatch') then 'assigned'::public.order_status else o.status end
    when 'leaving_for_pickup' then 'in_transit'
    when 'arrived_pickup' then 'at_terminal'
    when 'checked_in_pickup' then 'at_terminal'
    when 'waiting_pickup' then 'at_terminal'
    when 'loaded' then 'at_terminal'
    when 'leaving_for_delivery' then 'in_transit'
    when 'arrived_delivery' then 'at_customer'
    when 'unloading' then 'at_customer'
    when 'delivered' then case when app.order_needs_return(o) then 'delivered'::public.order_status else 'completed'::public.order_status end
    when 'leaving_for_empty_return' then 'empty_return_pending'
    when 'empty_returned' then 'completed'
  end;

  update public.orders set
    status = new_status,
    driver_step = case when new_status = 'completed' then 'completed' else p_step end,
    driver_step_at = v_at,
    last_driver_update_at = now(),
    driver_accepted_at = case when p_step = 'accepted' then v_at else driver_accepted_at end,
    driver_eta = case when p_eta is not null then p_eta when p_step in ('arrived_pickup','arrived_delivery','empty_returned') then null else driver_eta end,
    waiting_reason = case when p_step in ('waiting_pickup','unloading') then p_detail when p_step in ('arrived_pickup','checked_in_pickup','arrived_delivery') then waiting_reason else null end,
    waiting_since = case when p_step in ('arrived_pickup','arrived_delivery') then v_at
                         when p_step in ('checked_in_pickup','waiting_pickup','unloading') then coalesce(waiting_since, v_at) else null end,
    arrived_pickup_at = case when p_step = 'arrived_pickup' then v_at else arrived_pickup_at end,
    departed_pickup_at = case when p_step = 'leaving_for_delivery' then v_at else departed_pickup_at end,
    arrived_delivery_at = case when p_step = 'arrived_delivery' then v_at else arrived_delivery_at end,
    departed_delivery_at = case when p_step = 'delivered' then v_at else departed_delivery_at end,
    empty_returned_at = case when p_step = 'empty_returned' then v_at else empty_returned_at end,
    container_number = case when p_step = 'loaded' and o.container_number is null then cont else container_number end,
    seal_number = case when p_step = 'loaded' and o.seal_number is null and nullif(trim(p_seal), '') is not null then upper(trim(p_seal)) else seal_number end,
    chassis_id = case when p_step = 'loaded' and o.chassis_id is null and ch_id is not null then ch_id else chassis_id end
  where id = o.id;

  insert into public.driver_status_updates (order_id, driver_id, step, detail, note, eta, latitude, longitude, gps_accuracy_m, recorded_at)
  values (o.id, me, p_step, p_detail, nullif(trim(p_note), ''), p_eta, p_lat, p_lng, p_accuracy, v_at);

  -- Tell dispatch about anything they need to act on.
  if array_length(issues, 1) > 0 then
    perform app.notify('dispatch', 'Driver reported different details: ' || o.order_number, array_to_string(issues, '; '),
      '/orders/' || o.id, 'dispatch.edit', null, 'warning', 'driver-mismatch-' || o.id, 'orders', o.id::text);
  end if;
  if p_step in ('waiting_pickup','unloading') and p_detail in ('terminal_delay','container_unavailable','other_delay') then
    perform app.notify('dispatch', 'Delay on ' || o.order_number || ': ' || replace(p_detail, '_', ' '),
      coalesce(nullif(trim(p_note), ''), 'Reported by the driver.'), '/orders/' || o.id, 'dispatch.edit', null, 'warning',
      'driver-delay-' || o.id || '-' || p_detail, 'orders', o.id::text);
  end if;
  -- A fresh update clears any open "missed update" alert for this load.
  update public.notifications set resolved_at = now()
   where resolved_at is null and dedupe_key like 'driver-missed-' || o.id || '%';

  return jsonb_build_object('status', new_status, 'step', case when new_status = 'completed' then 'completed' else p_step end,
                            'issues', to_jsonb(issues));
end $$;
revoke execute on function public.driver_step(uuid, text, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text, text) from public, anon;
grant execute on function public.driver_step(uuid, text, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text, text) to authenticated;

-- When dispatch assigns (or reassigns) a driver, the driver gets a notification and the workflow restarts.
create or replace function app.order_driver_assigned() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if new.driver_id is not null and (tg_op = 'INSERT' or new.driver_id is distinct from old.driver_id)
     and new.status not in ('completed','cancelled') then
    for p in select id from public.profiles where driver_id = new.driver_id and active and role_id = 'driver' loop
      perform app.notify('driver', 'New load ' || new.order_number, coalesce('Container ' || new.container_number, 'Open the app to review and accept.'),
        '/driver/loads/' || new.id, null, p.id, 'info', 'driver-assigned-' || new.id || '-' || new.driver_id, 'orders', new.id::text);
    end loop;
  end if;
  return null;
end $$;
create trigger orders_driver_assigned after insert or update of driver_id on public.orders
for each row execute function app.order_driver_assigned();

create or replace function app.order_driver_reset() returns trigger language plpgsql as $$
begin
  if new.driver_id is distinct from old.driver_id then
    new.driver_step := null; new.driver_step_at := null; new.driver_accepted_at := null; new.driver_eta := null;
    new.waiting_reason := null; new.waiting_since := null;
  end if;
  return new;
end $$;
create trigger orders_driver_reset before update of driver_id on public.orders
for each row execute function app.order_driver_reset();

-- Missed waiting updates: while a driver is waiting, checked in, loading or unloading, an update is due every
-- companies.driver_update_interval_minutes (30 by default). The driver gets a reminder; dispatch is told.
create or replace function public.run_driver_checks() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  every int; r record; p record; n int := 0; slot bigint;
begin
  if auth.uid() is not null and not app.has_perm('settings.manage') then
    raise exception 'You do not have permission to run driver checks' using errcode = '42501';
  end if;
  select driver_update_interval_minutes into every from public.companies where id = 1;
  every := coalesce(every, 30);
  for r in select o.id, o.order_number, o.driver_id, o.last_driver_update_at, o.waiting_reason, d.first_name || ' ' || d.last_name as driver
           from public.orders o join public.drivers d on d.id = o.driver_id
           where o.status in ('at_terminal','at_customer')
             and o.driver_step in ('arrived_pickup','checked_in_pickup','waiting_pickup','arrived_delivery','unloading')
             and o.last_driver_update_at < now() - make_interval(mins => every) loop
    slot := floor(extract(epoch from (now() - r.last_driver_update_at)) / (every * 60));
    for p in select id from public.profiles where driver_id = r.driver_id and active and role_id = 'driver' loop
      perform app.notify('driver', 'Update needed: ' || r.order_number, 'Tap "Still waiting" or the next step when it is safe to do so.',
        '/driver/loads/' || r.id, null, p.id, 'warning', 'driver-missed-' || r.id || '-driver-' || slot, 'orders', r.id::text);
    end loop;
    perform app.notify('dispatch', 'No driver update: ' || r.order_number,
      r.driver || ' last updated ' || to_char(r.last_driver_update_at at time zone 'America/Toronto', 'HH24:MI') || ' (' || slot * every || '+ min).',
      '/orders/' || r.id, 'dispatch.edit', null, case when slot >= 2 then 'critical' else 'warning' end,
      'driver-missed-' || r.id || '-dispatch', 'orders', r.id::text, true);
    n := n + 1;
  end loop;
  return jsonb_build_object('missed_updates', n);
end $$;
revoke execute on function public.run_driver_checks() from public, anon;
grant execute on function public.run_driver_checks() to authenticated, service_role;

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available; run public.run_driver_checks() from another scheduler';
    return;
  end;
  perform cron.schedule('ifl-driver-checks', '*/5 * * * *', 'select public.run_driver_checks()');
end $$;

-- ---------------------------------------------------------------------------
-- Messaging: one conversation per driver, each message optionally about a load.
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  from_driver boolean not null,
  sender_id uuid not null references public.profiles(id) default auth.uid(),
  body text check (body is null or length(body) between 1 and 4000),
  document_id uuid references public.documents(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (body is not null or document_id is not null)
);
create index messages_driver_idx on public.messages (driver_id, created_at desc);
create index messages_unread_idx on public.messages (driver_id, from_driver) where read_at is null;

alter table public.messages enable row level security;
create policy messages_read on public.messages for select to authenticated
  using (app.has_perm('dispatch.view') or driver_id = app.my_driver_id());
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = auth.uid() and (
    (from_driver and driver_id = app.my_driver_id()
       and (order_id is null or exists (select 1 from public.orders o where o.id = order_id and o.driver_id = app.my_driver_id())))
    or (not from_driver and app.has_perm('dispatch.edit'))));
-- Only the reader marks messages read: drivers mark dispatch's messages, dispatch marks the driver's.
create policy messages_mark_read on public.messages for update to authenticated
  using ((not from_driver and driver_id = app.my_driver_id()) or (from_driver and app.has_perm('dispatch.view')))
  with check ((not from_driver and driver_id = app.my_driver_id()) or (from_driver and app.has_perm('dispatch.view')));
grant select, insert on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

create or replace function app.message_guard() returns trigger language plpgsql as $$
begin
  if old.read_at is not null then new.read_at := old.read_at; end if;  -- read receipts can't be undone
  if new.read_at is not null then new.read_at := least(new.read_at, now()); end if;
  return new;
end $$;
create trigger messages_guard before update on public.messages for each row execute function app.message_guard();

create or replace function app.message_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare d record; p record;
begin
  select first_name || ' ' || last_name as name into d from public.drivers where id = new.driver_id;
  if new.from_driver then
    perform app.notify('message', 'Message from ' || d.name, left(coalesce(new.body, 'Sent a file'), 140),
      '/messages?driver=' || new.driver_id, 'dispatch.view', null, 'info', 'msg-dispatch-' || new.driver_id, 'drivers', new.driver_id::text);
  else
    for p in select id from public.profiles where driver_id = new.driver_id and active and role_id = 'driver' loop
      perform app.notify('message', 'Message from dispatch', left(coalesce(new.body, 'Sent a file'), 140),
        '/driver/messages', null, p.id, 'info', 'msg-driver-' || new.driver_id, 'drivers', new.driver_id::text);
    end loop;
  end if;
  return null;
end $$;
create trigger messages_notify after insert on public.messages for each row execute function app.message_notify();

-- Drivers may file their own receipts and photos that aren't tied to a load.
create policy documents_insert_driver_own on public.documents for insert to authenticated with check (
  app.my_driver_id() is not null and driver_id = app.my_driver_id() and order_id is null
  and doc_type in ('fuel_receipt','repair_invoice','mto_inspection','incident_photo','equipment_photo','scale_ticket','other'));

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.driver_status_updates;
  end if;
end $$;
