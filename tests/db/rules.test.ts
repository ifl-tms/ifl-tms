import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { asUser, asUserCommit, freshDb, makeUser } from "./helpers";

let db: Client;
let owner: string, dispatcher: string, accountant: string, driverUser: string, customerUser: string, pending: string;
let custA: string, custB: string, driverId: string, driver2Id: string, truck: string, truck2: string, chassis40: string, chassis20: string;

beforeAll(async () => {
  db = await freshDb("ifl_vitest");
  owner = await makeUser(db, "owner@ifl.test"); // first user becomes owner automatically
  dispatcher = await makeUser(db, "dispatch@ifl.test", "dispatcher");
  accountant = await makeUser(db, "acct@ifl.test", "accountant");
  driverUser = await makeUser(db, "driver@ifl.test", "driver");
  customerUser = await makeUser(db, "cust@ifl.test", "customer");
  pending = await makeUser(db, "new@ifl.test");

  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
  custA = (await q(`insert into customers (legal_name, dispatch_email, accounting_email, waiting_free_minutes, waiting_rate_hourly, terminal_waiting_rate_hourly, credit_limit)
     values ('Alpha Imports Inc', 'dispatch@alpha.test', 'ap@alpha.test', 120, 85, 75, 1000) returning id`)).id;
  custB = (await q(`insert into customers (legal_name, dispatch_email, accounting_email) values ('Beta Exports Ltd', 'd@beta.test', 'a@beta.test') returning id`)).id;
  driverId = (await q(`insert into drivers (first_name, last_name, licence_expiry) values ('Harpreet','Singh', current_date + 365) returning id`)).id;
  driver2Id = (await q(`insert into drivers (first_name, last_name, licence_expiry) values ('Old','Licence', current_date - 3) returning id`)).id;
  truck = (await q(`insert into equipment (type, unit_number) values ('truck','T101') returning id`)).id;
  truck2 = (await q(`insert into equipment (type, unit_number, status) values ('truck','T102','in_repair') returning id`)).id;
  chassis40 = (await q(`insert into equipment (type, unit_number, chassis_size) values ('chassis','CH40-1','40') returning id`)).id;
  chassis20 = (await q(`insert into equipment (type, unit_number, chassis_size) values ('chassis','CH20-1','20') returning id`)).id;
  await db.query("update profiles set driver_id = $1 where id = $2", [driverId, driverUser]);
  await db.query("update profiles set customer_id = $1 where id = $2", [custB, customerUser]);
});

afterAll(async () => {
  await db?.end();
});

describe("roles and permissions", () => {
  it("makes the first sign-up the owner and later ones pending", async () => {
    const r = await db.query("select email, role_id from profiles order by created_at");
    expect(r.rows.find((x) => x.email === "owner@ifl.test")?.role_id).toBe("owner");
    expect(r.rows.find((x) => x.email === "new@ifl.test")?.role_id).toBe("pending");
  });

  it("gives the owner every permission and a pending user none", async () => {
    const all = await asUser(db, owner, async () => (await db.query("select count(*)::int n from my_permissions()")).rows[0].n);
    const none = await asUser(db, pending, async () => (await db.query("select count(*)::int n from my_permissions()")).rows[0].n);
    expect(all).toBe(31);
    expect(none).toBe(0);
  });

  it("stops a dispatcher from promoting themselves", async () => {
    await expect(asUser(db, dispatcher, () => db.query("update profiles set role_id = 'owner' where id = $1", [dispatcher]))).rejects.toThrow(/permission/);
  });

  it("stops the owner from removing their own owner access", async () => {
    await expect(asUser(db, owner, () => db.query("update profiles set role_id = 'dispatcher' where id = $1", [owner]))).rejects.toThrow(/owner/);
  });

  it("lets the owner assign roles", async () => {
    await asUser(db, owner, async () => {
      await db.query("update profiles set role_id = 'dispatcher' where id = $1", [pending]);
      const r = await db.query("select role_id from profiles where id = $1", [pending]);
      expect(r.rows[0].role_id).toBe("dispatcher");
    });
  });

  it("hides everything from a pending user", async () => {
    const n = await asUser(db, pending, async () => (await db.query("select count(*)::int n from customers")).rows[0].n);
    expect(n).toBe(0);
  });

  it("keeps the audit log append-only", async () => {
    await expect(db.query("delete from audit_logs")).rejects.toThrow(/cannot be changed/);
  });
});

describe("orders", () => {
  it("normalises container numbers and numbers orders", async () => {
    const o = await asUser(db, dispatcher, async () =>
      (await db.query(`insert into orders (customer_id, container_number, container_size) values ($1, 'msku 123456-7', '40') returning order_number, container_number`, [custB])).rows[0]);
    expect(o.container_number).toBe("MSKU1234567");
    expect(o.order_number).toMatch(/^IFL-\d+$/);
  });

  it("blocks the same container on two open orders", async () => {
    await asUser(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, container_number) values ($1, 'TCLU7654321')`, [custB]);
      await expect(db.query(`insert into orders (customer_id, container_number) values ($1, 'TCLU7654321')`, [custB])).rejects.toThrow(/orders_open_container_unique/);
    });
  });

  it("blocks a duplicate customer reference", async () => {
    await asUser(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, customer_reference) values ($1, 'PO-1')`, [custB]);
      await expect(db.query(`insert into orders (customer_id, customer_reference) values ($1, ' po-1 ')`, [custB])).rejects.toThrow(/orders_customer_ref_unique/);
    });
  });

  it("refuses an expired licence, a truck in repair and the wrong chassis size", async () => {
    await asUser(db, dispatcher, async () => {
      await db.query("savepoint s");
      await expect(db.query(`insert into orders (customer_id, driver_id, status) values ($1,$2,'assigned')`, [custB, driver2Id])).rejects.toThrow(/licence expired/);
      await db.query("rollback to savepoint s");
      await expect(db.query(`insert into orders (customer_id, truck_id, status) values ($1,$2,'assigned')`, [custB, truck2])).rejects.toThrow(/in repair/);
      await db.query("rollback to savepoint s");
      await expect(db.query(`insert into orders (customer_id, chassis_id, container_size) values ($1,$2,'40')`, [custB, chassis20])).rejects.toThrow(/20 ft/);
    });
  });

  it("prevents one truck or chassis moving two loads at once", async () => {
    await asUser(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, truck_id, chassis_id, container_size, driver_id, status) values ($1,$2,$3,'40',$4,'in_transit')`, [custB, truck, chassis40, driverId]);
      await db.query("savepoint s");
      await expect(db.query(`insert into orders (customer_id, truck_id, status) values ($1,$2,'in_transit')`, [custB, truck])).rejects.toThrow(/already in use/);
      await db.query("rollback to savepoint s");
      await expect(db.query(`insert into orders (customer_id, chassis_id, status, container_size) values ($1,$2,'delivered','40')`, [custB, chassis40])).rejects.toThrow(/already in use/);
      await db.query("rollback to savepoint s");
      await expect(db.query(`insert into orders (customer_id, driver_id, status) values ($1,$2,'at_customer')`, [custB, driverId])).rejects.toThrow(/already moving/);
      await db.query("rollback to savepoint s");
      // Queuing a second load for the same driver is fine.
      await db.query(`insert into orders (customer_id, driver_id, truck_id, status) values ($1,$2,$3,'assigned')`, [custB, driverId, truck]);
    });
  });

  it("calculates fuel surcharge, waiting charges and totals", async () => {
    await asUser(db, owner, async () => {
      const { id } = (await db.query(`insert into orders (customer_id, base_rate, fuel_surcharge_pct) values ($1, 500, 20) returning id`, [custA])).rows[0];
      // 3h05m at delivery: 120 min free, 65 min billable -> rounded up to 75 min = 1.25 h at $85
      await db.query(`update orders set arrived_delivery_at = '2026-12-01 10:00-05', departed_delivery_at = '2026-12-01 13:05-05' where id = $1`, [id]);
      const ch = (await db.query(`select charge_type, quantity::float q, rate::float r, amount::float a, status from load_charges where order_id = $1`, [id])).rows;
      expect(ch).toEqual([{ charge_type: "customer_waiting", q: 1.25, r: 85, a: 106.25, status: "pending" }]);
      let o = (await db.query(`select customer_wait_minutes, fuel_surcharge_amount::float f, pending_charges::float p, total_revenue::float t from orders where id = $1`, [id])).rows[0];
      expect(o).toEqual({ customer_wait_minutes: 185, f: 100, p: 106.25, t: 600 });
      // Pending charges are not revenue until approved.
      // Shorter wait removes the pending auto charge.
      await db.query(`update orders set departed_delivery_at = '2026-12-01 11:30-05' where id = $1`, [id]);
      o = (await db.query(`select pending_charges::float p from orders where id = $1`, [id])).rows[0];
      expect(o.p).toBe(0);
    });
  });

  it("dispatchers cannot see or approve charges", async () => {
    await asUser(db, dispatcher, async () => {
      const { id } = (await db.query(`insert into orders (customer_id, base_rate) values ($1, 400) returning id`, [custB])).rows[0];
      await db.query(`insert into load_charges (order_id, charge_type, quantity, rate) values ($1, 'yard_pull', 1, 150)`, [id]);
      const r = await db.query(`update load_charges set status = 'approved' where order_id = $1`, [id]);
      expect(r.rowCount).toBe(0);
    });
  });

  it("a manager without approval rights is refused", async () => {
    const brokerage = await makeUser(db, "broker@ifl.test", "brokerage_manager");
    await asUser(db, brokerage, async () => {
      const { id } = (await db.query(`insert into orders (customer_id, base_rate) values ($1, 400) returning id`, [custB])).rows[0];
      await db.query(`insert into load_charges (order_id, charge_type, quantity, rate, status) values ($1, 'yard_pull', 1, 150, 'approved')`, [id]);
      const c = (await db.query(`select status from load_charges where order_id = $1`, [id])).rows[0];
      expect(c.status).toBe("pending"); // self-approval on insert is downgraded
      await expect(db.query(`update load_charges set status = 'approved' where order_id = $1`, [id])).rejects.toThrow(/permission to approve/);
    });
  });

  it("approved charges are added to revenue", async () => {
    const id = await asUserCommit(db, dispatcher, async () => {
      const { id } = (await db.query(`insert into orders (customer_id, base_rate) values ($1, 400) returning id`, [custB])).rows[0];
      await db.query(`insert into load_charges (order_id, charge_type, quantity, rate) values ($1, 'yard_pull', 1, 150)`, [id]);
      return id as string;
    });
    await asUser(db, accountant, async () => {
      await db.query(`update load_charges set status = 'approved' where order_id = $1`, [id]);
      const o = (await db.query(`select additional_charges::float a, total_revenue::float t from orders where id = $1`, [id])).rows[0];
      expect(o).toEqual({ a: 150, t: 550 });
      const c = (await db.query(`select decided_by from load_charges where order_id = $1`, [id])).rows[0];
      expect(c.decided_by).toBe(accountant);
    });
  });

  it("completing a load sends it to accounting and records history", async () => {
    await asUser(db, dispatcher, async () => {
      const { id } = (await db.query(`insert into orders (customer_id, base_rate) values ($1, 300) returning id`, [custB])).rows[0];
      await db.query(`update orders set status = 'completed' where id = $1`, [id]);
      const o = (await db.query(`select invoice_status, completed_at is not null done, version from orders where id = $1`, [id])).rows[0];
      expect(o).toEqual({ invoice_status: "ready", done: true, version: 2 });
      const h = (await db.query(`select from_status, to_status from order_status_history where order_id = $1 order by id`, [id])).rows;
      expect(h.map((x) => x.to_status)).toEqual(["to_dispatch", "completed"]);
    });
    const n = await asUser(db, accountant, async () => (await db.query(`select count(*)::int n from notifications where category = 'accounting'`)).rows[0].n);
    expect(n).toBe(0); // rolled back with the order
  });

  it("requires a reason to cancel and never deletes", async () => {
    await asUser(db, dispatcher, async () => {
      const { id } = (await db.query(`insert into orders (customer_id) values ($1) returning id`, [custB])).rows[0];
      await db.query("savepoint s");
      await expect(db.query(`update orders set status = 'cancelled' where id = $1`, [id])).rejects.toThrow(/check/);
      await db.query("rollback to savepoint s");
      const del = await db.query(`delete from orders where id = $1`, [id]);
      expect(del.rowCount).toBe(0);
    });
  });

  it("stops anyone typing a total or order number directly", async () => {
    await asUser(db, owner, async () => {
      const { id } = (await db.query(`insert into orders (customer_id) values ($1) returning id`, [custB])).rows[0];
      await expect(db.query(`update orders set total_revenue = 99999 where id = $1`, [id])).rejects.toThrow(/permission denied/);
    });
  });

  it("warns when a customer goes over their credit limit", async () => {
    await asUser(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, base_rate) values ($1, 1500)`, [custA]);
    });
    await asUserCommit(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, base_rate) values ($1, 1500)`, [custA]);
    });
    const n = await asUser(db, accountant, async () => (await db.query(`select title from notifications where category = 'credit'`)).rows);
    expect(n[0].title).toMatch(/Alpha Imports Inc is over their credit limit/);
    const none = await asUser(db, dispatcher, async () => (await db.query(`select count(*)::int n from notifications where category = 'credit'`)).rows[0].n);
    expect(none).toBe(0); // dispatchers do not have customers.credit
  });
});

describe("data isolation", () => {
  it("drivers see only their own loads", async () => {
    await asUserCommit(db, dispatcher, async () => {
      await db.query(`insert into orders (customer_id, driver_id, truck_id, status, customer_reference) values ($1,$2,$3,'assigned','DRV-OWN')`, [custA, driverId, truck]);
      await db.query(`insert into orders (customer_id, status, customer_reference) values ($1,'to_dispatch','NOT-DRV')`, [custA]);
    });
    const refs = await asUser(db, driverUser, async () => (await db.query(`select customer_reference from orders`)).rows.map((r) => r.customer_reference));
    expect(refs).toContain("DRV-OWN");
    expect(refs).not.toContain("NOT-DRV");
    const cust = await asUser(db, driverUser, async () => (await db.query(`select count(*)::int n from customers`)).rows[0].n);
    expect(cust).toBe(0);
  });

  it("customers see only their own company and orders", async () => {
    const r = await asUser(db, customerUser, async () => ({
      customers: (await db.query(`select legal_name from customers`)).rows.map((x) => x.legal_name),
      orderCustomers: (await db.query(`select distinct customer_id from orders`)).rows.map((x) => x.customer_id),
      rates: (await db.query(`select count(*)::int n from customer_rates`)).rows[0].n,
    }));
    expect(r.customers).toEqual(["Beta Exports Ltd"]);
    expect(r.orderCustomers.every((c: string) => c === custB)).toBe(true);
    expect(r.rates).toBe(0);
  });

  it("dispatchers cannot change credit limits", async () => {
    const r = await asUser(db, dispatcher, () => db.query(`update customers set credit_limit = 99999 where id = $1`, [custA]));
    expect(r.rowCount).toBe(0);
  });

  it("only management can approve credit", async () => {
    await asUser(db, accountant, async () => {
      await db.query(`update customers set credit_status = 'approved' where id = $1`, [custB]);
      const c = (await db.query(`select credit_approved_by from customers where id = $1`, [custB])).rows[0];
      expect(c.credit_approved_by).toBe(accountant);
    });
  });
});
