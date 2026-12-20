export const PERMISSIONS = [
  "dashboard.view", "dashboard.financials",
  "customers.view", "customers.edit", "customers.credit",
  "dispatch.view", "dispatch.edit", "dispatch.rates", "dispatch.columns", "charges.approve",
  "fleet.view", "fleet.edit", "drivers.view", "drivers.edit", "locations.edit",
  "documents.view", "documents.upload",
  "accounting.view", "accounting.edit", "payroll.view", "payroll.edit",
  "safety.view", "safety.edit", "yard.view", "yard.edit", "brokerage.view", "brokerage.edit",
  "settings.manage", "users.manage", "roles.manage", "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
