import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { asUser, asUserCommit, freshDb, makeUser } from "./helpers";

let db: Client;
let dispatcher: string, accountant: string, customerUser: string;
let custA: string, custB: string;

const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];

async function completedOrder(customer: string, rate = 500, fsc = 10, container: string | null = null) {
  const o = await one(`insert into orders (customer_id, base_rate, fuel_surcharge_pct, container_number, status) values ($1,$2,$3,$4,'completed') returning id, order_number`,
    [customer, rate, fsc, container]);
  return o as { id: string; order_number: string };
}

beforeAll(async () => {
  db = await freshDb("ifl_vitest_p2");
  await makeUser(db, "owner@ifl.test"); // first user becomes owner
  dispatcher = await makeUser(db, "dispatch@ifl.test", "dispatcher");
  accountant = await makeUser(db, "acct@ifl.test", "accountant");
  customerUser = await makeUser(db, "cust@ifl.test", "customer");
  custA = (await one(`insert into customers (legal_name, dispatch_email, accounting_email, payment_terms_days) values ('Alpha Imports Inc','d@a.test','ap@a.test',15) returning id`)).id;
  custB = (await one(`insert into customers (legal_name, dispatch_email, accounting_email, currency) values ('Beta Exports Ltd','d@b.test','ap@b.test','USD') returning id`)).id;
  await db.query("update profiles set customer_id = $1 where id = $2", [custA, customerUser]);
});

afterAll(async () => {
  await db?.end();
});

describe("rail tracking", () => {
  it("matches an event to the open load and makes an upcoming load available", async () => {
    const o = await one(`insert into orders (customer_id, container_number, rail_company, status) values ($1,'TCLU1234567','CN','upcoming') returning id`, [custA]);
    await asUserCommit(db, dispatcher, () =>
      db.query(`insert into rail_events (container_number, event_type, event_at, location, last_free_day) values ('tclu 123456-7','available', now(), 'Brampton', current_date + 3)`));
    const r = await one("select status, rail_status, rail_location, last_free_day = current_date + 3 as lfd from orders where id = $1", [o.id]);
    expect(r).toMatchObject({ status: "available", rail_status: "available", rail_location: "Brampton", lfd: true });
    const n = await one("select count(*)::int n from notifications where dedupe_key = $1", [`rail-available-${o.id}`]);
    expect(n.n).toBe(1);
  });

  it("ignores duplicate events and keeps the newest status when older events arrive late", async () => {
    const o = await one(`insert into orders (customer_id, container_number, status) values ($1,'MSCU7654321','upcoming') returning id`, [custA]);
    await db.query(`insert into rail_events (container_number, event_type, event_at) values ('MSCU7654321','arrived', now())`);
    await expect(db.query(`insert into rail_events (container_number, event_type, event_at) select container_number, event_type, event_at from rail_events where container_number = 'MSCU7654321'`)).rejects.toThrow(/duplicate/);
    await db.query(`insert into rail_events (container_number, event_type, event_at) values ('MSCU7654321','in_transit', now() - interval '1 day')`);
    expect((await one("select rail_status from orders where id = $1", [o.id])).rail_status).toBe("arrived");
  });

  it("keeps unmatched events and links them when the load gets the container", async () => {
    await db.query(`insert into rail_events (container_number, event_type, event_at, hold_reason) values ('CAIU1111111','on_hold', now(), 'Customs')`);
    expect((await one("select order_id from rail_events where container_number = 'CAIU1111111'")).order_id).toBeNull();
    const o = await one(`insert into orders (customer_id, container_number) values ($1,'CAIU1111111') returning id`, [custA]);
    const r = await one("select rail_status, rail_hold_reason from orders where id = $1", [o.id]);
    expect(r).toMatchObject({ rail_status: "on_hold", rail_hold_reason: "Customs" });
  });

  it("does not let an accountant add rail events", async () => {
    await expect(asUser(db, accountant, () => db.query(`insert into rail_events (container_number, event_type, event_at) values ('TCLU1234567','other', now())`))).rejects.toThrow(/row-level security/);
  });
});

describe("intake", () => {
  it("lets dispatch queue an item and finds duplicates of a proposed load", async () => {
    const o = await completedOrder(custA, 400, 0, null);
    await db.query("update orders set customer_reference = 'PO-778' where id = $1", [o.id]);
    const dups = await asUser(db, dispatcher, async () => {
      await db.query(`insert into intake_items (source, body_text) values ('paste', 'Please move PO-778')`);
      return (await db.query("select * from intake_duplicates(null, 'po-778', null)")).rows;
    });
    expect(dups.map((d) => d.order_number)).toContain(o.order_number);
  });

  it("needs a reason to reject and stamps the reviewer", async () => {
    const it1 = await one(`insert into intake_items (body_text) values ('x') returning id`);
    await expect(asUser(db, dispatcher, () => db.query("update intake_items set status = 'rejected' where id = $1", [it1.id]))).rejects.toThrow(/check/);
    const r = await asUser(db, dispatcher, async () => {
      await db.query("update intake_items set status = 'rejected', reject_reason = 'Spam' where id = $1", [it1.id]);
      return (await db.query("select reviewed_by from intake_items where id = $1", [it1.id])).rows[0];
    });
    expect(r.reviewed_by).toBe(dispatcher);
  });
});

describe("invoicing", () => {
  it("creates an invoice from completed loads with base, fuel and approved charges only", async () => {
    const o = await completedOrder(custA, 500, 10);
    await db.query("update orders set status = 'delivered' where id = $1", [o.id]); // reopen to add charges
    await db.query(`insert into load_charges (order_id, charge_type, quantity, rate, status) values ($1,'customer_waiting',2,85,'approved'), ($1,'chassis_rental',1,50,'rejected')`, [o.id]);
    await db.query("update orders set status = 'completed' where id = $1", [o.id]);
    const inv = await asUserCommit(db, accountant, async () => {
      const id = (await db.query("select create_invoice(array[$1]::uuid[], 13, 'HST', null) id", [o.id])).rows[0].id;
      return (await db.query("select * from invoices where id = $1", [id])).rows[0];
    });
    expect(Number(inv.subtotal)).toBe(500 + 50 + 170);
    expect(Number(inv.tax_amount)).toBe(93.6);
    expect(Number(inv.total)).toBe(813.6);
    expect(inv.terms_days).toBe(15);
    const lines = (await db.query("select line_type from invoice_lines where invoice_id = $1 order by sort", [inv.id])).rows.map((r) => r.line_type);
    expect(lines).toEqual(["base", "fuel", "charge"]);
    expect((await one("select invoice_status from orders where id = $1", [o.id])).invoice_status).toBe("draft");
  });

  it("refuses mixed customers, loads not ready, and users without accounting access", async () => {
    const a = await completedOrder(custA);
    const b = await completedOrder(custB);
    await expect(asUser(db, accountant, () => db.query("select create_invoice(array[$1,$2]::uuid[])", [a.id, b.id]))).rejects.toThrow(/same customer/);
    await expect(asUser(db, dispatcher, () => db.query("select create_invoice(array[$1]::uuid[])", [a.id]))).rejects.toThrow(/permission/);
    const open = await one(`insert into orders (customer_id, base_rate) values ($1, 100) returning id`, [custA]);
    await expect(asUser(db, accountant, () => db.query("select create_invoice(array[$1]::uuid[])", [open.id]))).rejects.toThrow(/Ready to invoice/);
  });

  it("does not add tax unless it is chosen", async () => {
    const o = await completedOrder(custA, 300, 0);
    const inv = await asUserCommit(db, accountant, async () => {
      const id = (await db.query("select create_invoice(array[$1]::uuid[]) id", [o.id])).rows[0].id;
      return (await db.query("select * from invoices where id = $1", [id])).rows[0];
    });
    expect(Number(inv.tax_amount)).toBe(0);
    expect(Number(inv.total)).toBe(300);
  });

  it("locks a load's rates while it is on an invoice and frees it when the draft is deleted", async () => {
    const o = await completedOrder(custA, 200, 0);
    const id = await asUserCommit(db, accountant, async () => (await db.query("select create_invoice(array[$1]::uuid[]) id", [o.id])).rows[0].id);
    await expect(db.query("update orders set base_rate = 999 where id = $1", [o.id])).rejects.toThrow(/locked/);
    await asUserCommit(db, accountant, () => db.query("delete from invoices where id = $1", [id]));
    expect((await one("select invoice_status from orders where id = $1", [o.id])).invoice_status).toBe("ready");
  });

  it("tracks payments, sets paid status, blocks overpayment and keeps payments unchangeable", async () => {
    const o = await completedOrder(custA, 1000, 0);
    const id = await asUserCommit(db, accountant, async () => (await db.query("select create_invoice(array[$1]::uuid[]) id", [o.id])).rows[0].id);
    await expect(asUser(db, accountant, () => db.query("insert into payments (invoice_id, customer_id, amount) values ($1,$2,100)", [id, custA]))).rejects.toThrow(/sent invoice/);
    await asUserCommit(db, accountant, () => db.query("update invoices set status = 'sent', sent_to = 'ap@a.test' where id = $1", [id]));
    expect((await one("select invoice_status from orders where id = $1", [o.id])).invoice_status).toBe("sent");
    await asUserCommit(db, accountant, () => db.query("insert into payments (invoice_id, customer_id, amount, method) values ($1,$2,400,'cheque')", [id, custA]));
    expect((await one("select status, balance from invoices where id = $1", [id]))).toMatchObject({ status: "partially_paid", balance: "600.00" });
    await expect(asUser(db, accountant, () => db.query("insert into payments (invoice_id, customer_id, amount) values ($1,$2,700)", [id, custA]))).rejects.toThrow(/more than/);
    await asUserCommit(db, accountant, () => db.query("insert into payments (invoice_id, customer_id, amount) values ($1,$2,600)", [id, custA]));
    expect((await one("select status from invoices where id = $1", [id])).status).toBe("paid");
    expect((await one("select invoice_status from orders where id = $1", [o.id])).invoice_status).toBe("paid");
    await expect(db.query("delete from payments where invoice_id = $1", [id])).rejects.toThrow(/cannot be changed/);
    await expect(asUser(db, accountant, () => db.query("update invoices set status = 'paid' where id = $1", [id]))).resolves.toBeTruthy();
  });

  it("stops edits to a sent invoice and paid status set by hand", async () => {
    const o = await completedOrder(custA, 100, 0);
    const id = await asUserCommit(db, accountant, async () => (await db.query("select create_invoice(array[$1]::uuid[]) id", [o.id])).rows[0].id);
    await asUserCommit(db, accountant, () => db.query("update invoices set status = 'sent' where id = $1", [id]));
    await expect(asUser(db, accountant, () => db.query("update invoices set tax_rate = 5, tax_label = 'GST' where id = $1", [id]))).rejects.toThrow(/void it/);
    await expect(asUser(db, accountant, () => db.query("update invoice_lines set unit_price = 1 where invoice_id = $1", [id]))).rejects.toThrow(/draft/);
    await expect(asUser(db, accountant, () => db.query("update invoices set status = 'paid' where id = $1", [id]))).rejects.toThrow(/payments/);
    await asUserCommit(db, accountant, () => db.query("update invoices set status = 'void', void_reason = 'Wrong rate' where id = $1", [id]));
    expect((await one("select invoice_status from orders where id = $1", [o.id])).invoice_status).toBe("ready");
  });

  it("shows a customer only their own sent invoices", async () => {
    const n = await asUser(db, customerUser, async () => (await db.query("select count(*)::int n, count(*) filter (where customer_id <> $1)::int other, count(*) filter (where status = 'draft')::int drafts from invoices", [custA])).rows[0]);
    expect(n.n).toBeGreaterThan(0);
    expect(n.other).toBe(0);
    expect(n.drafts).toBe(0);
  });

  it("ages receivables by due date", async () => {
    const o = await completedOrder(custA, 250, 0);
    const id = await asUserCommit(db, accountant, async () => (await db.query("select create_invoice(array[$1]::uuid[]) id", [o.id])).rows[0].id);
    await asUserCommit(db, accountant, () => db.query("update invoices set issue_date = current_date - 50 where id = $1", [id]));
    await asUserCommit(db, accountant, () => db.query("update invoices set status = 'sent' where id = $1", [id]));
    const r = await asUser(db, accountant, async () => (await db.query("select * from ar_aging() where customer_id = $1", [custA])).rows[0]);
    expect(Number(r.d31_60)).toBe(250);
  });
});

describe("scheduled checks", () => {
  it("escalates loads not invoiced within 24 hours, once", async () => {
    const o = await completedOrder(custA, 100, 0);
    await db.query("update orders set completed_at = now() - interval '30 hours' where id = $1", [o.id]);
    await db.query("select run_scheduled_checks()");
    await db.query("select run_scheduled_checks()");
    const n = await one("select count(*)::int n, max(severity) sev from notifications where dedupe_key = $1", [`invoice-overdue-${o.id}`]);
    expect(n).toMatchObject({ n: 1, sev: "critical" });
    await asUserCommit(db, accountant, () => db.query("select create_invoice(array[$1]::uuid[])", [o.id]));
    expect((await one("select resolved_at is not null r from notifications where dedupe_key = $1", [`invoice-overdue-${o.id}`])).r).toBe(true);
  });

  it("warns about last free day and is limited to settings managers when run by a person", async () => {
    const o = await one(`insert into orders (customer_id, container_number, last_free_day) values ($1,'OOLU2222222', (now() at time zone 'America/Toronto')::date) returning id`, [custA]);
    await db.query("select run_scheduled_checks()");
    expect((await one("select severity from notifications where entity_id = $1 and category = 'rail'", [o.id])).severity).toBe("critical");
    await expect(asUser(db, dispatcher, () => db.query("select run_scheduled_checks()"))).rejects.toThrow(/permission/);
  });
});

describe("integrations", () => {
  it("lets dispatch read truck positions but only the server write them", async () => {
    const t = await one(`insert into equipment (type, unit_number, samsara_vehicle_id) values ('truck','T-900','sv-900') returning id`);
    await db.query(`insert into vehicle_locations (samsara_vehicle_id, equipment_id, latitude, longitude, located_at) values ('sv-900',$1,43.8,-79.5, now())`, [t.id]);
    const seen = await asUser(db, dispatcher, () => db.query("select count(*)::int n from vehicle_locations"));
    expect(seen.rows[0].n).toBe(1);
    await expect(asUser(db, dispatcher, () => db.query(`update vehicle_locations set latitude = 0`))).rejects.toThrow(/permission denied/);
    const cust = await asUser(db, customerUser, () => db.query("select count(*)::int n from vehicle_locations"));
    expect(cust.rows[0].n).toBe(0);
  });

  it("records the channel of a rail import", async () => {
    const b = await asUserCommit(db, dispatcher, () => db.query(`insert into rail_import_batches (file_name, channel) values ('x.edi','edi_upload') returning channel`));
    expect(b.rows[0].channel).toBe("edi_upload");
    await expect(db.query(`insert into rail_import_batches (file_name, channel) values ('x','ftp')`)).rejects.toThrow(/check/);
  });
});
