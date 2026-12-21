-- IFL-TMS Phase 2b: carrier confirmation / load email intake with AI extraction and a review queue.
-- Incoming text and files are untrusted. Extraction only proposes values; a person reviews every
-- item and creates the order. Nothing is booked automatically.

create type public.intake_status as enum ('new','needs_review','approved','rejected','failed','duplicate');

create table public.intake_items (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'paste' check (source in ('paste','upload','email')),
  subject text,
  from_address text,
  body_text text,
  document_id uuid references public.documents(id) on delete set null,
  status public.intake_status not null default 'new',
  extracted jsonb,                 -- proposed order fields; null when a value was not found
  field_confidence jsonb,          -- 0..1 per field
  overall_confidence numeric(4,3) check (overall_confidence is null or overall_confidence between 0 and 1),
  warnings text[] not null default '{}',
  model text,
  error text,
  matched_customer_id uuid references public.customers(id) on delete set null,
  duplicate_of_order_id uuid references public.orders(id) on delete set null,
  created_order_id uuid references public.orders(id) on delete set null,
  reject_reason text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'rejected' or reject_reason is not null)
);
create index intake_status_idx on public.intake_items (status, created_at desc);

alter table public.documents drop constraint if exists documents_doc_type_check;
alter table public.documents add constraint documents_doc_type_check check (doc_type in ('bol','signed_bol','pod','eir',
  'carrier_confirmation','rate_confirmation','scale_ticket','fuel_receipt','repair_invoice','mto_inspection','incident_photo',
  'equipment_photo','credit_application','insurance','licence','abstract','contract','invoice','intake','other'));

create or replace function app.intake_review_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('approved','rejected','duplicate') then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger intake_review_stamp before update on public.intake_items for each row execute function app.intake_review_stamp();
create trigger audit_intake after insert or update on public.intake_items for each row execute function app.audit();

alter table public.intake_items enable row level security;
create policy intake_read on public.intake_items for select to authenticated using (app.has_perm('dispatch.view'));
create policy intake_insert on public.intake_items for insert to authenticated with check (app.has_perm('dispatch.edit'));
create policy intake_update on public.intake_items for update to authenticated
  using (app.has_perm('dispatch.edit')) with check (app.has_perm('dispatch.edit'));
grant select, insert, update on public.intake_items to authenticated;

-- Possible duplicates of a proposed load: same container on an open load, or same customer reference / carrier confirmation.
create or replace function public.intake_duplicates(p_container text, p_customer_ref text, p_conf text)
returns table (id uuid, order_number text, reason text)
language sql stable security invoker set search_path = public as $$
  select o.id, o.order_number, 'Container already on an open load' from public.orders o
   where p_container is not null and o.container_number = upper(regexp_replace(p_container, '[^A-Za-z0-9]', '', 'g'))
     and o.status not in ('completed','cancelled')
  union
  select o.id, o.order_number, 'Same customer reference' from public.orders o
   where p_customer_ref is not null and length(trim(p_customer_ref)) > 0 and lower(o.customer_reference) = lower(trim(p_customer_ref))
     and o.status <> 'cancelled'
  union
  select o.id, o.order_number, 'Same carrier confirmation #' from public.orders o
   where p_conf is not null and length(trim(p_conf)) > 0 and lower(o.carrier_confirmation_number) = lower(trim(p_conf))
     and o.status <> 'cancelled'
$$;
revoke execute on function public.intake_duplicates(text, text, text) from public, anon;
grant execute on function public.intake_duplicates(text, text, text) to authenticated;
