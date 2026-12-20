-- IFL-TMS Phase 2d: scheduled checks (every 15 minutes through pg_cron where available).
-- Each alert has a dedupe key, so running the checks again never repeats an open alert.

create table public.automation_runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  result jsonb,
  error text
);
alter table public.automation_runs enable row level security;
create policy automation_runs_read on public.automation_runs for select to authenticated using (app.has_perm('settings.manage'));
grant select on public.automation_runs to authenticated;

create or replace function public.run_scheduled_checks() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  co public.companies;
  today date := (now() at time zone 'America/Toronto')::date;
  r record; n_inv int := 0; n_draft int := 0; n_due int := 0; n_past int := 0; n_lfd int := 0; n_exp int := 0;
  run_id bigint; res jsonb; d int;
begin
  if auth.uid() is not null and not app.has_perm('settings.manage') then
    raise exception 'You do not have permission to run scheduled checks' using errcode = '42501';
  end if;
  insert into public.automation_runs (job) values ('scheduled_checks') returning id into run_id;
  select * into co from public.companies where id = 1;

  -- 1. Completed loads not invoiced within the escalation window.
  for r in select id, order_number, completed_at from public.orders
           where invoice_status = 'ready' and status = 'completed'
             and completed_at < now() - make_interval(hours => co.invoice_escalation_hours) loop
    perform app.notify('accounting', 'Not invoiced: ' || r.order_number,
      'Completed ' || to_char(r.completed_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') || ' and still not invoiced after '
        || co.invoice_escalation_hours || ' hours.',
      '/accounting?tab=ready', 'accounting.edit', null, 'critical', 'invoice-overdue-' || r.id, 'orders', r.id::text, true);
    n_inv := n_inv + 1;
  end loop;

  -- 2. Draft invoices not sent within the escalation window.
  for r in select id, invoice_number from public.invoices
           where status = 'draft' and created_at < now() - make_interval(hours => co.invoice_escalation_hours) loop
    perform app.notify('accounting', 'Invoice not sent: ' || r.invoice_number,
      'This draft is older than ' || co.invoice_escalation_hours || ' hours.',
      '/accounting/invoices/' || r.id, 'accounting.edit', null, 'warning', 'invoice-draft-' || r.id, 'invoices', r.id::text, true);
    n_draft := n_draft + 1;
  end loop;

  -- 3. Payment reminders two days before the due date, and past-due alerts.
  for r in select i.id, i.invoice_number, i.due_date, i.balance, i.currency, c.legal_name, c.accounting_email
           from public.invoices i join public.customers c on c.id = i.customer_id
           where i.status in ('sent','partially_paid') and i.balance > 0 and i.due_date = today + 2 loop
    perform app.notify('accounting', 'Due in 2 days: ' || r.invoice_number,
      r.legal_name || ' owes ' || r.balance || ' ' || r.currency || ' on ' || r.due_date || '. Send a reminder to ' || r.accounting_email || '.',
      '/accounting/invoices/' || r.id, 'accounting.edit', null, 'info', 'invoice-due-soon-' || r.id, 'invoices', r.id::text);
    n_due := n_due + 1;
  end loop;
  for r in select i.id, i.invoice_number, i.due_date, i.balance, i.currency, c.legal_name
           from public.invoices i join public.customers c on c.id = i.customer_id
           where i.status in ('sent','partially_paid') and i.balance > 0 and i.due_date < today loop
    perform app.notify('accounting', 'Past due: ' || r.invoice_number,
      r.legal_name || ' · ' || r.balance || ' ' || r.currency || ' was due ' || r.due_date || '.',
      '/accounting/invoices/' || r.id, 'accounting.view', null, 'warning', 'invoice-past-due-' || r.id, 'invoices', r.id::text, true);
    n_past := n_past + 1;
  end loop;

  -- 4. Last free day today or tomorrow on containers not yet picked up.
  for r in select id, order_number, container_number, last_free_day from public.orders
           where status not in ('completed','cancelled','delivered','empty_return_pending') and departed_pickup_at is null
             and last_free_day between today and today + 1 loop
    perform app.notify('rail', 'Last free day ' || case when r.last_free_day = today then 'TODAY' else 'tomorrow' end || ': ' || coalesce(r.container_number, r.order_number),
      r.order_number || ' must be picked up by ' || r.last_free_day || ' to avoid storage.',
      '/orders/' || r.id, 'dispatch.view', null, case when r.last_free_day = today then 'critical' else 'warning' end,
      'lfd-' || r.id || '-' || r.last_free_day, 'orders', r.id::text);
    n_lfd := n_lfd + 1;
  end loop;

  -- 5. Driver and equipment expiry reminders at 90/60/30/15/7/1 days and on expiry.
  for r in select id, first_name || ' ' || last_name as name, 'Licence' as what, licence_expiry as exp from public.drivers where status = 'active' and licence_expiry is not null
           union all select id, first_name || ' ' || last_name, 'Medical', medical_expiry from public.drivers where status = 'active' and medical_expiry is not null loop
    d := r.exp - today;
    if d in (90,60,30,15,7,1) or d <= 0 then
      perform app.notify('safety', r.what || (case when d <= 0 then ' expired: ' else ' expires in ' || d || ' days: ' end) || r.name,
        r.what || ' expiry ' || r.exp || '.', '/drivers/' || r.id, 'safety.view', null,
        case when d <= 7 then 'critical' when d <= 30 then 'warning' else 'info' end,
        'expiry-driver-' || lower(r.what) || '-' || r.id || '-' || r.exp || '-' || case when d <= 0 then 0 else d end, 'drivers', r.id::text, d <= 0);
      n_exp := n_exp + 1;
    end if;
  end loop;
  for r in select id, unit_number as name, 'Registration' as what, registration_expiry as exp from public.equipment where status = 'active' and registration_expiry is not null
           union all select id, unit_number, 'Annual inspection', annual_inspection_expiry from public.equipment where status = 'active' and annual_inspection_expiry is not null
           union all select id, unit_number, 'Insurance', insurance_expiry from public.equipment where status = 'active' and insurance_expiry is not null loop
    d := r.exp - today;
    if d in (90,60,30,15,7,1) or d <= 0 then
      perform app.notify('safety', r.what || (case when d <= 0 then ' expired: unit ' else ' expires in ' || d || ' days: unit ' end) || r.name,
        r.what || ' expiry ' || r.exp || '.', '/fleet/' || r.id, 'fleet.view', null,
        case when d <= 7 then 'critical' when d <= 30 then 'warning' else 'info' end,
        'expiry-equip-' || replace(lower(r.what), ' ', '_') || '-' || r.id || '-' || r.exp || '-' || case when d <= 0 then 0 else d end, 'equipment', r.id::text, d <= 0);
      n_exp := n_exp + 1;
    end if;
  end loop;

  res := jsonb_build_object('not_invoiced', n_inv, 'drafts_unsent', n_draft, 'due_soon', n_due, 'past_due', n_past,
                            'last_free_day', n_lfd, 'expiries', n_exp);
  update public.automation_runs set finished_at = now(), ok = true, result = res where id = run_id;
  return res;
end $$;
revoke execute on function public.run_scheduled_checks() from public, anon;
grant execute on function public.run_scheduled_checks() to authenticated, service_role;

-- Schedule with pg_cron when the extension is available (it is on Supabase).
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available; run public.run_scheduled_checks() from another scheduler';
    return;
  end;
  perform cron.schedule('ifl-scheduled-checks', '*/15 * * * *', 'select public.run_scheduled_checks()');
end $$;
