import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { asUser, asUserCommit, freshDb, makeUser } from "./helpers";

let db: Client;
let dispatcher: string, driverUser: string, otherDriverUser: string;
let cust: string, drv: string, drv2: string, chassis: string;

const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
const step = (user: string, order: string, s: string, extra: Record<string, unknown> = {}) =>
  asUserCommit(db, user, () => db.query(
    `select public.driver_step($1, $2, p_detail => $3, p_eta => $4, p_container => $5, p_chassis => $6, p_seal => $7, p_lat => $8, p_lng => $9) r`,
    [order, s, extra.detail ?? null, extra.eta ?? null, extra.container ?? null, extra.chassis ?? null, extra.seal ?? null, extra.lat ?? null, extra.lng ?? null]))
    .then((r) => r.rows[0].r);
const addDoc = (user: string, order: string, type: string) => asUserCommit(db, user, () =>
  db.query(`insert into documents (doc_type, storage_path, file_name, order_id) values ($1, $2, 'x.jpg', $3)`, [type, `orders/${order}/${Math.random()}.jpg`, order]));

beforeAll(async () => {
  db = await freshDb("ifl_vitest_p3");
  await makeUser(db, "owner@ifl.test");
  dispatcher = await makeUser(db, "dispatch@ifl.test", "dispatcher");
  driverUser = await makeUser(db, "driver@ifl.test", "driver");
  otherDriverUser = await makeUser(db, "driver2@ifl.test", "driver");
  cust = (await one(`insert into customers (legal_name, dispatch_email, accounting_email) values ('Alpha','d@a.test','ap@a.test') returning id`)).id;
  drv = (await one(`insert into drivers (first_name, last_name) values ('Jas','Singh') returning id`)).id;
  drv2 = (await one(`insert into drivers (first_name, last_name) values ('Raj','Gill') returning id`)).id;
  chassis = (await one(`insert into equipment (type, unit_number, chassis_size) values ('chassis','CH-1','40') returning id`)).id;
  await db.query("update profiles set driver_id = $1 where id = $2", [drv, driverUser]);
  await db.query("update profiles set driver_id = $1 where id = $2", [drv2, otherDriverUser]);
});

afterAll(async () => { await db?.end(); });

describe("driver workflow", () => {
  it("notifies the driver on assignment and runs the 14 steps to completion and accounting", async () => {
    const o = await one(`insert into orders (customer_id, load_type, container_size, container_number, status) values ($1,'import','40','TCLU1234567','to_dispatch') returning id`, [cust]);
    await db.query("update orders set driver_id = $1 where id = $2", [drv, o.id]);
    const n = await one("select count(*)::int n from notifications where recipient_id = $1 and dedupe_key like 'driver-assigned-%'", [driverUser]);
    expect(n.n).toBe(1);

    const eta = new Date(Date.now() + 3600_000).toISOString();
    expect((await step(driverUser, o.id, "accepted")).status).toBe("assigned");
    await expect(step(driverUser, o.id, "arrived_pickup")).rejects.toThrow(/Next step should be leaving for pickup/);
    await expect(step(driverUser, o.id, "leaving_for_pickup")).rejects.toThrow(/ETA/);
    expect((await step(driverUser, o.id, "leaving_for_pickup", { eta })).status).toBe("in_transit");
    expect((await step(driverUser, o.id, "arrived_pickup", { lat: 43.7, lng: -79.7 })).status).toBe("at_terminal");
    await step(driverUser, o.id, "checked_in_pickup");
    await expect(step(driverUser, o.id, "waiting_pickup")).rejects.toThrow(/Choose/);
    await step(driverUser, o.id, "waiting_pickup", { detail: "waiting_dock" });
    await step(driverUser, o.id, "waiting_pickup", { detail: "loading" }); // repeated 30-minute update
    const r = await step(driverUser, o.id, "loaded", { container: "TCLU 123456-7", chassis: "ch-1", seal: "S99" });
    expect(r.issues).toEqual([]);
    let row = await one("select chassis_id, seal_number, arrived_pickup_at is not null a from orders where id = $1", [o.id]);
    expect(row).toMatchObject({ chassis_id: chassis, seal_number: "S99", a: true });
    await step(driverUser, o.id, "leaving_for_delivery", { eta });
    await step(driverUser, o.id, "arrived_delivery");
    await step(driverUser, o.id, "unloading", { detail: "unloading" });
    await expect(step(driverUser, o.id, "delivered")).rejects.toThrow(/POD/);
    await addDoc(driverUser, o.id, "pod");
    expect((await step(driverUser, o.id, "delivered")).status).toBe("delivered");
    await step(driverUser, o.id, "leaving_for_empty_return", { eta });
    await expect(step(driverUser, o.id, "empty_returned")).rejects.toThrow(/EIR/);
    await addDoc(driverUser, o.id, "eir");
    const done = await step(driverUser, o.id, "empty_returned");
    expect(done).toMatchObject({ status: "completed", step: "completed" });
    row = await one("select status, invoice_status, driver_step, terminal_wait_minutes is not null tw, customer_wait_minutes is not null cw, empty_returned_at is not null er, documents_status from orders where id = $1", [o.id]);
    expect(row).toMatchObject({ status: "completed", invoice_status: "ready", driver_step: "completed", tw: true, cw: true, er: true, documents_status: "complete" });
    const hist = await one("select count(*)::int n from driver_status_updates where order_id = $1", [o.id]);
    expect(hist.n).toBe(13);
    await expect(step(driverUser, o.id, "accepted")).rejects.toThrow(/completed/);
  });

  it("completes a domestic load at delivery and reports mismatched details instead of overwriting", async () => {
    const o = await one(`insert into orders (customer_id, load_type, container_number, seal_number, status, driver_id) values ($1,'domestic','MSKU7654321','A1','assigned',$2) returning id`, [cust, drv]);
    const eta = new Date(Date.now() + 3600_000).toISOString();
    for (const s of ["accepted", "leaving_for_pickup", "arrived_pickup"]) await step(driverUser, o.id, s, { eta });
    const r = await step(driverUser, o.id, "loaded", { container: "TGHU9876543", seal: "B2", chassis: "NOPE" });
    expect(r.issues).toHaveLength(3);
    const row = await one("select container_number, seal_number from orders where id = $1", [o.id]);
    expect(row).toMatchObject({ container_number: "MSKU7654321", seal_number: "A1" });
    const n = await one("select count(*)::int n from notifications where dedupe_key = $1", [`driver-mismatch-${o.id}`]);
    expect(n.n).toBe(1);
    await step(driverUser, o.id, "leaving_for_delivery", { eta });
    await step(driverUser, o.id, "arrived_delivery");
    await addDoc(driverUser, o.id, "signed_bol");
    expect((await step(driverUser, o.id, "delivered")).status).toBe("completed");
  });

  it("refuses other drivers, staff and direct writes", async () => {
    const o = await one(`insert into orders (customer_id, status, driver_id) values ($1,'assigned',$2) returning id`, [cust, drv]);
    await expect(step(otherDriverUser, o.id, "accepted")).rejects.toThrow(/not assigned to you/);
    await expect(step(dispatcher, o.id, "accepted")).rejects.toThrow(/signed-in driver/);
    const upd = await asUser(db, driverUser, () => db.query("update orders set status = 'completed' where id = $1", [o.id]));
    expect(upd.rowCount).toBe(0); // row-level security: drivers can't change loads directly
    await expect(asUser(db, driverUser, () => db.query("insert into driver_status_updates (order_id, driver_id, step) values ($1,$2,'accepted')", [o.id, drv]))).rejects.toThrow(/permission denied/);
    const seen = await asUser(db, otherDriverUser, () => db.query("select count(*)::int n from orders where id = $1", [o.id]));
    expect(seen.rows[0].n).toBe(0);
  });

  it("resets the workflow when dispatch reassigns the load", async () => {
    const o = await one(`insert into orders (customer_id, status, driver_id) values ($1,'assigned',$2) returning id`, [cust, drv]);
    await step(driverUser, o.id, "accepted");
    await db.query("update orders set driver_id = $1 where id = $2", [drv2, o.id]);
    const row = await one("select driver_step, driver_accepted_at from orders where id = $1", [o.id]);
    expect(row).toMatchObject({ driver_step: null, driver_accepted_at: null });
  });

  it("raises missed-update alerts after 30 minutes of waiting and clears them on the next update", async () => {
    const o = await one(`insert into orders (customer_id, status, driver_id) values ($1,'assigned',$2) returning id`, [cust, drv]);
    const eta = new Date(Date.now() + 3600_000).toISOString();
    for (const s of ["accepted", "leaving_for_pickup", "arrived_pickup"]) await step(driverUser, o.id, s, { eta });
    expect((await one("select public.run_driver_checks() r")).r.missed_updates).toBe(0);
    await db.query("update orders set last_driver_update_at = now() - interval '35 minutes' where id = $1", [o.id]);
    expect((await one("select public.run_driver_checks() r")).r.missed_updates).toBe(1);
    await one("select public.run_driver_checks() r"); // same slot: no duplicate alerts
    const n = await one("select count(*) filter (where recipient_id = $2)::int drv, count(*) filter (where recipient_permission = 'dispatch.edit')::int disp from notifications where dedupe_key like 'driver-missed-' || $1 || '%' and resolved_at is null", [o.id, driverUser]);
    expect(n).toEqual({ drv: 1, disp: 1 });
    await step(driverUser, o.id, "checked_in_pickup");
    const open = await one("select count(*)::int n from notifications where dedupe_key like 'driver-missed-' || $1 || '%' and resolved_at is null", [o.id]);
    expect(open.n).toBe(0);
    await expect(asUser(db, dispatcher, () => db.query("select public.run_driver_checks()"))).rejects.toThrow(/permission/);
  });
});

describe("messaging", () => {
  it("lets driver and dispatch talk, keeps drivers apart, and records read receipts once", async () => {
    const o = await one(`insert into orders (customer_id, status, driver_id) values ($1,'assigned',$2) returning id`, [cust, drv]);
    await asUserCommit(db, driverUser, () => db.query("insert into messages (driver_id, order_id, from_driver, body) values ($1,$2,true,'At the gate')", [drv, o.id]));
    await expect(asUser(db, driverUser, () => db.query("insert into messages (driver_id, from_driver, body) values ($1,true,'x')", [drv2]))).rejects.toThrow(/row-level security/);
    await expect(asUser(db, driverUser, () => db.query("insert into messages (driver_id, from_driver, body) values ($1,false,'pretend dispatch')", [drv]))).rejects.toThrow(/row-level security/);
    await asUserCommit(db, dispatcher, () => db.query("insert into messages (driver_id, from_driver, body) values ($1,false,'Door 4')", [drv]));
    const other = await asUser(db, otherDriverUser, () => db.query("select count(*)::int n from messages"));
    expect(other.rows[0].n).toBe(0);
    // The driver can't mark their own message read, only dispatch's.
    await asUserCommit(db, driverUser, () => db.query("update messages set read_at = now() where driver_id = $1", [drv]));
    const rows = (await db.query("select from_driver, read_at is not null r from messages where driver_id = $1 order by created_at", [drv])).rows;
    expect(rows).toEqual([{ from_driver: true, r: false }, { from_driver: false, r: true }]);
    await expect(asUser(db, driverUser, () => db.query("update messages set body = 'edited' where driver_id = $1", [drv]))).rejects.toThrow(/permission denied/);
    const n = await one("select count(*)::int n from notifications where dedupe_key in ($1, $2)", [`msg-dispatch-${drv}`, `msg-driver-${drv}`]);
    expect(n.n).toBe(2);
  });

  it("lets drivers file their own receipts but not other drivers' or load-free contracts", async () => {
    await asUserCommit(db, driverUser, () => db.query("insert into documents (doc_type, storage_path, file_name, driver_id) values ('fuel_receipt','drivers/a.jpg','a.jpg',$1)", [drv]));
    await expect(asUser(db, driverUser, () => db.query("insert into documents (doc_type, storage_path, file_name, driver_id) values ('fuel_receipt','drivers/b.jpg','b.jpg',$1)", [drv2]))).rejects.toThrow(/row-level security/);
    await expect(asUser(db, driverUser, () => db.query("insert into documents (doc_type, storage_path, file_name, driver_id) values ('contract','drivers/c.pdf','c.pdf',$1)", [drv]))).rejects.toThrow(/row-level security/);
  });
});
