-- IFL-TMS: integration plumbing for automatic rail EDI and Samsara truck tracking.

-- Where a rail import came from.
alter table public.rail_import_batches
  add column channel text not null default 'csv_upload' check (channel in ('csv_upload','edi_upload','edi_inbound'));

-- Samsara link and latest telematics on trucks.
-- (samsara_vehicle_id, odometer_km and engine_hours already exist from the dispatch tables.)
alter table public.equipment add column telematics_updated_at timestamptz;
create unique index equipment_samsara_unique on public.equipment (samsara_vehicle_id) where samsara_vehicle_id is not null;

-- Latest known position of each Samsara vehicle (one row per vehicle, replaced on every sync).
create table public.vehicle_locations (
  samsara_vehicle_id text primary key,
  equipment_id uuid unique references public.equipment(id) on delete set null,
  vehicle_name text,
  latitude numeric(9,6) not null,
  longitude numeric(9,6) not null,
  heading_degrees numeric(5,1),
  speed_kmh numeric(6,1),
  location_text text,
  engine_state text,
  located_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index vehicle_locations_equipment_idx on public.vehicle_locations (equipment_id);

-- Every sync with an outside system, for the connections page and troubleshooting.
create table public.integration_runs (
  id bigint generated always as identity primary key,
  integration text not null check (integration in ('samsara','rail_edi','cn_api','cpkc_api')),
  trigger text not null default 'schedule' check (trigger in ('schedule','manual','inbound')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  summary jsonb,
  error text
);
create index integration_runs_idx on public.integration_runs (integration, started_at desc);

alter table public.vehicle_locations enable row level security;
alter table public.integration_runs enable row level security;
create policy vehicle_locations_read on public.vehicle_locations for select to authenticated
  using (app.has_perm('fleet.view') or app.has_perm('dispatch.view'));
create policy integration_runs_read on public.integration_runs for select to authenticated
  using (app.has_perm('settings.manage') or app.has_perm('fleet.view') or app.has_perm('dispatch.view'));
grant select on public.vehicle_locations, public.integration_runs to authenticated;
-- Writes come only from the server with the service role (Samsara token and EDI token stay on the server).

-- Keep only 30 days of run history.
create or replace function app.prune_integration_runs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.02 then delete from public.integration_runs where started_at < now() - interval '30 days'; end if;
  return null;
end $$;
create trigger integration_runs_prune after insert on public.integration_runs for each statement execute function app.prune_integration_runs();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.vehicle_locations;
  end if;
end $$;
