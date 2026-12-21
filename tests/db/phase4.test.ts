import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { asUser, asUserCommit, freshDb, makeUser } from "./helpers";

let db: Client;
let owner: string, accountant: string, dispatcher: string;
let cust: string, custUsd: string, vendor: string;

const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
const asAcct = <T,>(sql: string, p: unknown[] = [], who = () => accountant) => asUserCommit(db, who(), () => db.query(sql, p)).then((r) => r.rows[0] as T);
const balance = async (code: string) => Number((await one(`select coalesce(sum(debit - credit), 0) b from journal_lines where account_code = $1`, [code])).b);
const ledgerBalanced = async () => (await one(`select sum(debit) = sum(credit) ok from journal_lines`)).ok;

async function sentInvoice(customer: string, rate: number, tax = 0) {
  const o = await one(`insert into orders (customer_id, base_rate, fuel_surcharge_pct, status, currency) select $1, $2, 10, 'completed', currency from customers where id = $1 returning id`, [customer, rate]);
  const inv = await asAcct<{ id: string }>(`select public.create_invoice(array[$1]::uuid[], $2, $3) id`, [o.id, tax, tax ? "HST 13%" : null]);
  await asAcct(`update invoices set status = 'sent' where id = $1`, [inv.id]);
  return inv.id;
}

beforeAll(async () => {
  db = await freshDb("ifl_vitest_p4");
  owner = await makeUser(db, "owner@ifl.test");
  accountant = await makeUser(db, "acct@ifl.test", "accountant");
  dispatcher = await makeUser(db, "dispatch@ifl.test", "dispatcher");
  cust = (await one(`insert into customers (legal_name, dispatch_email, accounting_email) values ('Alpha','d@a.test','ap@a.test') returning id`)).id;
  custUsd = (await one(`insert into customers (legal_name, dispatch_email, accounting_email, currency) values ('Beta US','d@b.test','ap@b.test','USD') returning id`)).id;
  vendor = (await one(`insert into vendors (name, kind, default_account) values ('Petro Fuel', 'fuel', '5100') returning id`)).id;
});
afterAll(async () => { await db?.end(); });

describe("general ledger", () => {
  it("posts a sent invoice to receivables, revenue and tax, and a payment to the bank", async () => {
    const inv = await sentInvoice(cust, 1000, 13);
    const e = await one(`select count(*)::int n from journal_entries where source_type = 'invoice' and source_id = $1`, [inv]);
    expect(e.n).toBe(1);
    expect(await balance("1100")).toBe(1243);       // 1000 + 100 fuel + 143 HST
    expect(await balance("4000")).toBe(-1000);
    expect(await balance("4010")).toBe(-100);
    expect(await balance("2100")).toBe(-143);
    await asAcct(`insert into payments (invoice_id, amount, reference) values ($1, 1243, 'EFT 1')`, [inv]);
    expect(await balance("1100")).toBe(0);
    expect(await balance("1000")).toBe(1243);
    expect(await ledgerBalanced()).toBe(true);
  });

  it("reverses a voided invoice and never posts the same invoice twice", async () => {
    const inv = await sentInvoice(cust, 500);
    await asAcct(`update invoices set status = 'void', void_reason = 'Wrong customer' where id = $1`, [inv]);
    const r = await one(`select count(*)::int n from journal_entries where source_id = $1`, [inv]);
    expect(r.n).toBe(2);
    expect(Number((await one(`select coalesce(sum(debit - credit),0) b from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = $1 and l.account_code = '1100'`, [inv])).b)).toBe(0);
    await expect(db.query(`select app.post_entry(current_date, 'again', 'invoice', $1, '[{"account":"1100","debit":1},{"account":"4000","credit":1}]')`, [inv])).rejects.toThrow(/duplicate key/);
  });

  it("needs an exchange rate for US dollar invoices and books the exchange difference on payment", async () => {
    const o = await one(`insert into orders (customer_id, base_rate, status, currency) values ($1, 1000, 'completed', 'USD') returning id`, [custUsd]);
    const inv = (await asAcct<{ id: string }>(`select public.create_invoice(array[$1]::uuid[]) id`, [o.id])).id;
    await expect(asAcct(`update invoices set status = 'sent' where id = $1`, [inv])).rejects.toThrow(/No USD exchange rate/);
    await asAcct(`insert into exchange_rates (rate_date, currency, cad_per_unit) values (current_date - 1, 'USD', 1.35)`);
    await asAcct(`update invoices set status = 'sent' where id = $1`, [inv]);
    const ar = await one(`select sum(debit) d from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = $1 and account_code = '1100'`, [inv]);
    expect(Number(ar.d)).toBe(1350);
    await asAcct(`insert into exchange_rates (rate_date, currency, cad_per_unit) values (current_date, 'USD', 1.40)`);
    await asAcct(`insert into payments (invoice_id, amount) values ($1, 1000)`, [inv]);
    const pay = await one(`select sum(l.debit) filter (where account_code = '1010') bank, sum(l.credit) filter (where account_code = '6000') fx from journal_lines l
      join journal_entries e on e.id = l.entry_id where e.source_type = 'payment' and e.currency = 'USD'`);
    expect(Number(pay.bank)).toBe(1400);
    expect(Number(pay.fx)).toBe(50);   // gain
    expect(await ledgerBalanced()).toBe(true);
  });

  it("rejects unbalanced or edited entries and entries in a locked month", async () => {
    await expect(db.query(`select app.post_entry(current_date, 'bad', 'manual', null, '[{"account":"1000","debit":10},{"account":"5900","credit":9}]')`)).rejects.toThrow(/does not balance/);
    await expect(db.query(`update journal_lines set debit = debit + 1 where id = (select min(id) from journal_lines)`)).rejects.toThrow(/cannot be changed/);
    await expect(db.query(`delete from journal_entries where id = (select id from journal_entries limit 1)`)).rejects.toThrow(/cannot be changed/);
    await expect(asAcct(`select public.set_period_lock(current_date, true)`)).rejects.toThrow(/permission/);
    await asAcct(`select public.set_period_lock((current_date - interval '40 days')::date, true)`, [], () => owner);
    await expect(asAcct(`select public.post_manual_entry((current_date - interval '40 days')::date, 'late', '[{"account":"5900","debit":5},{"account":"1000","credit":5}]')`, [], () => owner))
      .rejects.toThrow(/locked/);
    const ok = await asAcct<{ id: string }>(`select public.post_manual_entry(current_date, 'Bank fee', '[{"account":"5900","debit":5},{"account":"1000","credit":5}]') id`, [], () => owner);
    await asAcct(`select public.reverse_manual_entry($1, current_date, 'Charged in error')`, [ok.id], () => owner);
    await expect(asAcct(`select public.reverse_manual_entry($1, current_date, 'twice')`, [ok.id], () => owner)).rejects.toThrow(/duplicate key/);
    await asAcct(`select public.set_period_lock((current_date - interval '40 days')::date, false)`, [], () => owner);
  });

  it("keeps the ledger hidden from dispatch and read-only for accounting", async () => {
    const r = await asUser(db, dispatcher, () => db.query(`select count(*)::int n from journal_lines`));
    expect(r.rows[0].n).toBe(0);
    await expect(asUser(db, accountant, () => db.query(`insert into journal_entries (entry_date, memo, source_type) values (current_date, 'x', 'manual')`))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, accountant, () => db.query(`select public.post_manual_entry(current_date, 'x', '[{"account":"5900","debit":1},{"account":"1000","credit":1}]')`))).rejects.toThrow(/permission/);
    const tb = await asUser(db, accountant, () => db.query(`select sum(closing) total from public.trial_balance(current_date - 365, current_date)`));
    expect(Number(tb.rows[0].total)).toBe(0);
  });
});

describe("bills you pay", () => {
  it("needs approval before posting or paying, blocks duplicates, and pays down payables", async () => {
    const b = await asAcct<{ id: string }>(`insert into vendor_bills (vendor_id, bill_number, bill_date, due_date, currency, tax_amount) values ($1, 'F-100', current_date, current_date + 15, 'CAD', 13) returning id`, [vendor]);
    await asAcct(`insert into vendor_bill_lines (bill_id, account_code, description, amount) values ($1, '5100', 'Diesel', 100)`, [b.id]);
    await expect(asAcct(`insert into vendor_bills (vendor_id, bill_number, bill_date, due_date, currency) values ($1, 'f-100 ', current_date, current_date, 'CAD')`, [vendor])).rejects.toThrow(/vendor_bills_no_duplicates/);
    await expect(asAcct(`insert into bill_payments (bill_id, amount) values ($1, 50)`, [b.id])).rejects.toThrow(/Only approved/);
    await expect(asAcct(`update vendor_bills set status = 'approved' where id = $1`, [b.id])).rejects.toThrow(/permission to approve/);
    const before = await balance("2000");
    await asAcct(`update vendor_bills set status = 'approved' where id = $1`, [b.id], () => owner);
    expect(await balance("2000") - before).toBe(-113);
    expect(await balance("1300")).toBe(13);
    await expect(asAcct(`insert into vendor_bill_lines (bill_id, account_code, description, amount) values ($1, '5100', 'more', 5)`, [b.id])).rejects.toThrow(/draft/);
    await expect(asAcct(`insert into bill_payments (bill_id, amount) values ($1, 200)`, [b.id])).rejects.toThrow(/more than/);
    await asAcct(`insert into bill_payments (bill_id, amount, reference) values ($1, 113, 'CHQ 55')`, [b.id]);
    const row = await one(`select status, balance from vendor_bills where id = $1`, [b.id]);
    expect(row).toMatchObject({ status: "paid", balance: "0.00" });
    expect(await balance("2000") - before).toBe(0);
    await expect(asAcct(`update bill_payments set amount = 1 where bill_id = $1`, [b.id])).rejects.toThrow(/permission denied|cannot be changed/);
    expect(await ledgerBalanced()).toBe(true);
  });

  it("ages payables and keeps bills from dispatch", async () => {
    const b = await asAcct<{ id: string }>(`insert into vendor_bills (vendor_id, bill_number, bill_date, due_date, currency) values ($1, 'F-200', current_date - 40, current_date - 10, 'CAD') returning id`, [vendor]);
    await asAcct(`insert into vendor_bill_lines (bill_id, account_code, description, amount) values ($1, '5100', 'Diesel', 250)`, [b.id]);
    await asAcct(`update vendor_bills set status = 'approved' where id = $1`, [b.id], () => owner);
    const ag = await asUser(db, accountant, () => db.query(`select d1_30, total from public.ap_aging()`));
    expect(ag.rows[0]).toMatchObject({ d1_30: "250.00", total: "250.00" });
    const seen = await asUser(db, dispatcher, () => db.query(`select count(*)::int n from vendor_bills`));
    expect(seen.rows[0].n).toBe(0);
  });
});

describe("payment reminders", () => {
  it("only lists invoices when reminders are on, due within 2 days, unpaid, not disputed, and not already reminded today", async () => {
    const o = await one(`insert into orders (customer_id, base_rate, status) values ($1, 300, 'completed') returning id`, [cust]);
    const inv = (await asAcct<{ id: string }>(`select public.create_invoice(array[$1]::uuid[]) id`, [o.id])).id;
    await asAcct(`update invoices set issue_date = current_date - 29 where id = $1`, [inv]);   // 30-day terms: due tomorrow
    await asAcct(`update invoices set status = 'sent' where id = $1`, [inv]);
    const due = async () => (await db.query(`select id from public.invoices_due_for_reminder()`)).rows.map((r) => r.id);
    expect(await due()).not.toContain(inv);
    await db.query(`update companies set reminders_enabled = true`);
    expect(await due()).toContain(inv);
    await db.query(`insert into email_logs (kind, invoice_id, to_addresses, subject, status) values ('reminder', $1, '{ap@a.test}', 'Reminder', 'sent')`, [inv]);
    expect(await due()).not.toContain(inv);
    await expect(db.query(`insert into email_logs (kind, invoice_id, to_addresses, subject, status) values ('reminder', $1, '{ap@a.test}', 'Reminder', 'sent')`, [inv])).rejects.toThrow(/one_reminder_a_day/);
    await db.query(`update invoices set last_reminder_at = now() - interval '1 day 1 hour' where id = $1`, [inv]);
    expect(await due()).toContain(inv);
    await asAcct(`update invoices set disputed = true where id = $1`, [inv]);
    expect(await due()).not.toContain(inv);
    await expect(asUser(db, accountant, () => db.query(`select * from public.invoices_due_for_reminder()`))).rejects.toThrow(/permission denied/);
  });
});
