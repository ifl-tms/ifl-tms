-- Pin search_path on the Phase 3 helper functions (Supabase security advisor).
alter function app.message_guard() set search_path = public;
alter function app.order_driver_reset() set search_path = public;
alter function app.order_needs_return(public.orders) set search_path = public;
alter function app.driver_step_seq(text) set search_path = public;
