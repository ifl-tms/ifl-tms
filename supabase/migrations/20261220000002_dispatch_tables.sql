-- IFL-TMS Phase 1/2: customers, locations, drivers, equipment, orders, charges, documents.

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.load_type as enum ('import','export','domestic','trailer');
create type public.rail_company as enum ('CN','CPKC');
create type public.container_size as enum ('20','40','45','53');
create type public.order_status as enum (
  'upcoming',             -- advance booking, container not yet at the rail terminal
  'available',            -- container available for pickup
  'to_dispatch',          -- ready to be assigned
  'assigned',             -- driver/equipment assigned
  'in_transit',           -- moving
  'at_terminal',          -- waiting at terminal / rail ramp / port
  'at_customer',          -- waiting / loading / unloading at customer
  'delivered',            -- delivered, empty or loaded container not yet returned
  'empty_return_pending', -- empty needs to go back
  'completed',            -- all operational steps done
  'on_hold',
  'cancelled'
);
create type public.invoice_status as enum ('not_ready','ready','draft','sent','partially_paid','paid','disputed','exception');
create type public.documents_status as enum ('missing','partial','complete');
create type public.charge_status as enum ('pending','approved','rejected');
create type public.credit_status as enum ('not_requested','sent','pending_review','approved','rejected','on_hold');
create type public.equipment_type as enum ('truck','trailer','chassis','container_handler','forklift','other');
create type public.equipment_status as enum ('active','in_repair','out_of_service','inactive','sold');

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  code text unique check (code ~ '^[A-Z0-9-]{2,20}$'),
  legal_name text not null check (length(trim(legal_name)) > 0),
  dba_name text,
  billing_address_line1 text,
  billing_address_line2 text,
  billing_city text,
  billing_province text,
  billing_postal_code text,
  billing_country text not null default 'CA',
  phone text,
  dispatch_email text not null check (dispatch_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  accounting_email text not null check (accounting_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  website text,
  currency char(3) not null default 'CAD' check (currency in ('CAD','USD')),
  payment_terms_days int not null default 30 check (payment_terms_days between 0 and 180),
  credit_limit numeric(12,2) check (credit_limit is null or credit_limit >= 0),
  credit_status public.credit_status not null default 'not_requested',
  credit_approved_by uuid references public.profiles(id),
  credit_approved_at timestamptz,
  credit_notes text,
  -- Contract terms
  fuel_surcharge_pct numeric(6,3) not null default 0 check (fuel_surcharge_pct between 0 and 100),
  waiting_free_minutes int not null default 120 check (waiting_free_minutes >= 0),
  waiting_rate_hourly numeric(10,2) not null default 0 check (waiting_rate_hourly >= 0),
  terminal_waiting_rate_hourly numeric(10,2) not null default 0 check (terminal_waiting_rate_hourly >= 0),
  -- Which documents this customer wants attached to invoices by default
  invoice_attachments text[] not null default array['pod']::text[],
  gst_hst_number text,
  tax_exempt boolean not null default false,
  notes text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_name_idx on public.customers (lower(legal_name));
create unique index customers_legal_name_unique on public.customers (lower(trim(legal_name))) where active;

create table public.customer_contacts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  name text not null,
  title text,
  email text,
  phone text,
  is_dispatch boolean not null default false,
  is_accounting boolean not null default false,
  receives_status_updates boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);
create index customer_contacts_customer_idx on public.customer_contacts(customer_id);

-- ---------------------------------------------------------------------------
-- Locations: rail terminals, ports, customer sites, yards
-- ---------------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'customer' check (kind in ('rail_terminal','port','customer','yard','warehouse','empty_depot','other')),
  rail_company public.rail_company,
  customer_id uuid references public.customers(id) on delete set null,
  address_line1 text,
  city text,
  province text,
  postal_code text,
  country text not null default 'CA',
  latitude numeric(9,6),
  longitude numeric(9,6),
  contact_phone text,
  hours text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index locations_customer_idx on public.locations(customer_id);
create unique index locations_name_unique on public.locations (lower(name), coalesce(city,'')) where active;

insert into public.locations (name, kind, rail_company, address_line1, city, province) values
  ('CN Brampton Intermodal Terminal', 'rail_terminal', 'CN', null, 'Brampton', 'ON'),
  ('CPKC Vaughan Intermodal Terminal', 'rail_terminal', 'CPKC', null, 'Vaughan', 'ON'),
  ('IFL Yard – 10335 Hwy 50', 'yard', null, '10335 Hwy 50', 'Vaughan', 'ON');

-- Customer-specific lane rates
create table public.customer_rates (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  description text,
  load_type public.load_type,
  container_size public.container_size,
  origin_location_id uuid references public.locations(id),
  destination_location_id uuid references public.locations(id),
  base_rate numeric(10,2) not null check (base_rate >= 0),
  currency char(3) not null default 'CAD' check (currency in ('CAD','USD')),
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create index customer_rates_customer_idx on public.customer_rates(customer_id);

-- ---------------------------------------------------------------------------
-- Charge types (accessorials) – configurable by the owner
-- ---------------------------------------------------------------------------
create table public.charge_types (
  code text primary key check (code ~ '^[a-z_]+$'),
  name text not null,
  unit text not null default 'flat' check (unit in ('flat','hour','day','percent','each')),
  default_rate numeric(10,2) not null default 0,
  taxable boolean not null default true,
  requires_approval boolean not null default true,
  active boolean not null default true,
  sort_order int not null default 100
);

insert into public.charge_types (code, name, unit, default_rate, sort_order) values
  ('yard_pull', 'Yard pull', 'flat', 0, 10),
  ('container_drop', 'Container drop', 'flat', 0, 20),
  ('terminal_waiting', 'Terminal waiting', 'hour', 0, 30),
  ('customer_waiting', 'Customer waiting', 'hour', 0, 40),
  ('detention', 'Detention', 'day', 0, 50),
  ('demurrage', 'Demurrage', 'day', 0, 60),
  ('pre_pull', 'Pre-pull', 'flat', 0, 70),
  ('storage', 'Storage', 'day', 0, 80),
  ('chassis_rental', 'Chassis rental', 'day', 0, 90),
  ('overweight', 'Overweight', 'flat', 0, 100),
  ('extra_stop', 'Extra stop', 'each', 0, 110),
  ('redelivery', 'Redelivery', 'flat', 0, 120),
  ('reefer', 'Reefer', 'flat', 0, 130),
  ('layover', 'Layover', 'day', 0, 150),
  ('dry_run', 'Dry run', 'flat', 0, 160),
  ('other', 'Other', 'flat', 0, 999);

-- ---------------------------------------------------------------------------
-- Drivers
-- ---------------------------------------------------------------------------
create table public.drivers (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  first_name text not null,
  last_name text not null,
  phone text,
  email text,
  employment_type text not null default 'employee' check (employment_type in ('employee','contractor')),
  pay_method text not null default 'per_move' check (pay_method in ('hourly','per_move','per_trip','per_mile','salary','combination')),
  licence_number text,
  licence_province text default 'ON',
  licence_class text default 'AZ',
  licence_expiry date,
  medical_expiry date,
  hire_date date,
  status text not null default 'active' check (status in ('active','inactive','on_leave','terminated')),
  samsara_driver_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drivers_name_idx on public.drivers (lower(last_name), lower(first_name));

alter table public.profiles add constraint profiles_driver_fk foreign key (driver_id) references public.drivers(id) on delete set null;
alter table public.profiles add constraint profiles_customer_fk foreign key (customer_id) references public.customers(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Equipment: trucks, trailers, chassis, handlers, forklifts
-- ---------------------------------------------------------------------------
create table public.equipment (
  id uuid primary key default gen_random_uuid(),
  type public.equipment_type not null,
  unit_number text not null check (length(trim(unit_number)) > 0),
  vin text,
  make text,
  model text,
  year int check (year is null or year between 1950 and 2100),
  plate text,
  plate_province text default 'ON',
  ownership text not null default 'owned' check (ownership in ('owned','leased','rented','owner_operator','pool')),
  owner_name text,
  chassis_size public.container_size,
  purchase_date date,
  purchase_cost numeric(12,2),
  registration_expiry date,
  annual_inspection_expiry date,
  insurance_expiry date,
  odometer_km numeric(12,1),
  engine_hours numeric(10,1),
  status public.equipment_status not null default 'active',
  samsara_vehicle_id text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index equipment_unit_unique on public.equipment (type, upper(trim(unit_number)));
create unique index equipment_vin_unique on public.equipment (upper(vin)) where vin is not null and vin <> '';

-- ---------------------------------------------------------------------------
-- Orders (loads)
-- ---------------------------------------------------------------------------
create sequence public.order_number_seq start 1001;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default ('IFL-' || nextval('public.order_number_seq')::text),
  customer_id uuid not null references public.customers(id),
  customer_reference text,
  carrier_confirmation_number text,
  load_type public.load_type not null default 'import',
  rail_company public.rail_company,
  container_number text check (container_number is null or container_number ~ '^[A-Z]{4}[0-9]{6,7}$'),
  container_size public.container_size,
  container_type text default 'dry' check (container_type in ('dry','high_cube','reefer','flat_rack','open_top','tank','other')),
  pickup_number text,
  booking_number text,
  seal_number text,
  vessel text,
  weight_kg numeric(10,1) check (weight_kg is null or weight_kg >= 0),
  is_overweight boolean not null default false,
  is_hazmat boolean not null default false,
  commodity text,
  -- Locations
  pickup_location_id uuid references public.locations(id),
  delivery_location_id uuid references public.locations(id),
  empty_return_location_id uuid references public.locations(id),
  -- Appointments
  pickup_appointment timestamptz,
  delivery_appointment timestamptz,
  empty_return_appointment timestamptz,
  estimated_arrival timestamptz,
  last_free_day date,
  -- Actual times
  arrived_pickup_at timestamptz,
  departed_pickup_at timestamptz,
  arrived_delivery_at timestamptz,
  departed_delivery_at timestamptz,
  empty_returned_at timestamptz,
  completed_at timestamptz,
  -- Calculated waiting time (minutes), maintained by trigger
  terminal_wait_minutes int,
  customer_wait_minutes int,
  -- Assignment
  driver_id uuid references public.drivers(id),
  truck_id uuid references public.equipment(id),
  chassis_id uuid references public.equipment(id),
  trailer_id uuid references public.equipment(id),
  dispatcher_id uuid references public.profiles(id),
  -- Money
  currency char(3) not null default 'CAD' check (currency in ('CAD','USD')),
  base_rate numeric(10,2) check (base_rate is null or base_rate >= 0),
  fuel_surcharge_pct numeric(6,3) check (fuel_surcharge_pct is null or fuel_surcharge_pct between 0 and 100),
  fuel_surcharge_amount numeric(10,2) not null default 0,
  additional_charges numeric(10,2) not null default 0,   -- approved charges only
  pending_charges numeric(10,2) not null default 0,      -- awaiting approval
  total_revenue numeric(12,2) not null default 0,
  -- Status
  status public.order_status not null default 'to_dispatch',
  status_changed_at timestamptz not null default now(),
  documents_status public.documents_status not null default 'missing',
  invoice_status public.invoice_status not null default 'not_ready',
  hold_reason text,
  cancel_reason text,
  notes text,
  special_instructions text,
  custom_fields jsonb not null default '{}'::jsonb, -- owner-defined extra board columns
  source text not null default 'manual' check (source in ('manual','email_ai','import','duplicate','portal','api')),
  duplicated_from uuid references public.orders(id),
  version int not null default 1,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (truck_id is null or truck_id <> coalesce(chassis_id, '00000000-0000-0000-0000-000000000000'::uuid)),
  check (status <> 'cancelled' or cancel_reason is not null),
  check (departed_pickup_at is null or arrived_pickup_at is null or departed_pickup_at >= arrived_pickup_at),
  check (departed_delivery_at is null or arrived_delivery_at is null or departed_delivery_at >= arrived_delivery_at)
);

create index orders_status_idx on public.orders(status);
create index orders_customer_idx on public.orders(customer_id);
create index orders_driver_idx on public.orders(driver_id) where driver_id is not null;
create index orders_container_idx on public.orders(container_number);
create index orders_invoice_status_idx on public.orders(invoice_status);
create index orders_created_idx on public.orders(created_at desc);
create index orders_pickup_appt_idx on public.orders(pickup_appointment);
-- Duplicate prevention: the same container cannot be on two open orders, and the
-- same customer reference / carrier confirmation cannot be booked twice.
create unique index orders_open_container_unique on public.orders(container_number)
  where container_number is not null and status not in ('completed','cancelled');
create unique index orders_customer_ref_unique on public.orders(customer_id, upper(trim(customer_reference)))
  where customer_reference is not null and customer_reference <> '' and status <> 'cancelled';
create unique index orders_carrier_conf_unique on public.orders(customer_id, upper(trim(carrier_confirmation_number)))
  where carrier_confirmation_number is not null and carrier_confirmation_number <> '' and status <> 'cancelled';

-- Extra stops
create table public.order_stops (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  seq int not null,
  stop_type text not null check (stop_type in ('pickup','delivery','drop','hook','empty_return','other')),
  location_id uuid references public.locations(id),
  appointment timestamptz,
  arrived_at timestamptz,
  departed_at timestamptz,
  notes text,
  unique (order_id, seq)
);

-- Additional charges
create table public.load_charges (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  charge_type text not null references public.charge_types(code),
  description text,
  quantity numeric(10,2) not null default 1 check (quantity >= 0),
  rate numeric(10,2) not null default 0 check (rate >= 0),
  amount numeric(12,2) generated always as (round(quantity * rate, 2)) stored,
  status public.charge_status not null default 'pending',
  auto_calculated boolean not null default false,
  evidence_document_id uuid,
  evidence_note text,
  requested_by uuid references public.profiles(id) default auth.uid(),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index load_charges_order_idx on public.load_charges(order_id);
create unique index load_charges_auto_unique on public.load_charges(order_id, charge_type) where auto_calculated;

-- Status history (complete load history)
create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  source text not null default 'web',
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history(order_id, changed_at);

-- Documents (files live in the private "documents" storage bucket)
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('bol','signed_bol','pod','eir','carrier_confirmation','rate_confirmation','scale_ticket',
    'fuel_receipt','repair_invoice','mto_inspection','incident_photo','equipment_photo','credit_application','insurance',
    'licence','abstract','contract','invoice','other')),
  title text,
  storage_path text not null unique,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  driver_id uuid references public.drivers(id) on delete set null,
  equipment_id uuid references public.equipment(id) on delete set null,
  expires_on date,
  uploaded_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index documents_order_idx on public.documents(order_id);
create index documents_customer_idx on public.documents(customer_id);
alter table public.load_charges add constraint load_charges_evidence_fk foreign key (evidence_document_id) references public.documents(id) on delete set null;

-- Saved dispatch board views and the shared column layout
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  board text not null default 'dispatch',
  name text not null,
  owner_id uuid references public.profiles(id) on delete cascade default auth.uid(),
  is_shared boolean not null default false,
  is_default boolean not null default false,
  config jsonb not null default '{}'::jsonb, -- {columns:[{key,label,width,hidden}], sort, filters, tab}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index saved_views_one_default on public.saved_views(board) where is_default;

