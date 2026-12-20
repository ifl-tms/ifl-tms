import type { FieldSpec } from "@/components/simple-form";

const PROV: [string, string][] = ["ON", "QC", "MB", "SK", "AB", "BC", "NB", "NS", "PE", "NL", "YT", "NT", "NU", "NY", "MI", "OH", "PA", "IL", "IN"].map((p) => [p, p]);

export const DRIVER_FIELDS: FieldSpec[] = [
  { name: "first_name", label: "First name", required: true },
  { name: "last_name", label: "Last name", required: true },
  { name: "code", label: "Driver code" },
  { name: "status", label: "Status", type: "select", required: true, options: [["active", "Active"], ["on_leave", "On leave"], ["inactive", "Inactive"], ["terminated", "Terminated"]] },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "email", label: "Email", type: "email" },
  { name: "employment_type", label: "Employment", type: "select", required: true, options: [["employee", "Employee"], ["contractor", "Independent contractor"]] },
  { name: "pay_method", label: "Pay method", type: "select", required: true, options: [["per_move", "Per move"], ["hourly", "Hourly"], ["per_trip", "Per trip"], ["per_mile", "Per mile"], ["salary", "Fixed salary"], ["combination", "Combination"]] },
  { name: "licence_number", label: "Licence #" },
  { name: "licence_class", label: "Licence class" },
  { name: "licence_province", label: "Licence province", type: "select", options: PROV },
  { name: "licence_expiry", label: "Licence expiry", type: "date" },
  { name: "medical_expiry", label: "Medical expiry", type: "date" },
  { name: "hire_date", label: "Hire / start date", type: "date" },
  { name: "samsara_driver_id", label: "Samsara driver ID" },
  { name: "notes", label: "Notes", type: "textarea", span: 4 },
];

export const EQUIPMENT_FIELDS: FieldSpec[] = [
  { name: "type", label: "Type", type: "select", required: true, options: [["truck", "Truck"], ["chassis", "Chassis"], ["trailer", "Trailer"], ["container_handler", "Container handler"], ["forklift", "Forklift"], ["other", "Other"]] },
  { name: "unit_number", label: "Unit #", required: true },
  { name: "status", label: "Status", type: "select", required: true, options: [["active", "Active"], ["in_repair", "In repair"], ["out_of_service", "Out of service"], ["inactive", "Inactive"], ["sold", "Sold"]] },
  { name: "chassis_size", label: "Chassis / trailer size", type: "select", options: [["20", "20 ft"], ["40", "40 ft"], ["45", "45 ft (also 40)"], ["53", "53 ft"]] },
  { name: "vin", label: "VIN" },
  { name: "make", label: "Make" },
  { name: "model", label: "Model" },
  { name: "year", label: "Year", type: "number" },
  { name: "plate", label: "Licence plate" },
  { name: "plate_province", label: "Plate province", type: "select", options: PROV },
  { name: "ownership", label: "Ownership", type: "select", required: true, options: [["owned", "Owned"], ["leased", "Leased"], ["rented", "Rented"], ["owner_operator", "Owner-operator"], ["pool", "Pool"]] },
  { name: "owner_name", label: "Owner / lessor" },
  { name: "registration_expiry", label: "Registration expiry", type: "date" },
  { name: "annual_inspection_expiry", label: "Annual inspection expiry", type: "date" },
  { name: "insurance_expiry", label: "Insurance expiry", type: "date" },
  { name: "purchase_date", label: "Purchase date", type: "date" },
  { name: "purchase_cost", label: "Purchase cost", type: "number", step: "0.01" },
  { name: "odometer_km", label: "Odometer (km)", type: "number", step: "0.1" },
  { name: "engine_hours", label: "Engine hours", type: "number", step: "0.1" },
  { name: "samsara_vehicle_id", label: "Samsara vehicle ID" },
  { name: "notes", label: "Notes", type: "textarea", span: 4 },
];

export function locationFields(customers: { id: string; legal_name: string }[]): FieldSpec[] {
  return [
    { name: "name", label: "Name", required: true, span: 2 },
    { name: "kind", label: "Kind", type: "select", required: true, options: [["customer", "Customer site"], ["rail_terminal", "Rail terminal"], ["port", "Port"], ["empty_depot", "Empty depot"], ["yard", "Yard"], ["warehouse", "Warehouse"], ["other", "Other"]] },
    { name: "rail_company", label: "Rail company", type: "select", options: [["CN", "CN"], ["CPKC", "CPKC"]] },
    { name: "customer_id", label: "Customer (if a customer site)", type: "select", options: customers.map((c) => [c.id, c.legal_name]), span: 2 },
    { name: "address_line1", label: "Address", span: 2 },
    { name: "city", label: "City" },
    { name: "province", label: "Province / state", type: "select", options: PROV },
    { name: "postal_code", label: "Postal code" },
    { name: "country", label: "Country", type: "select", options: [["CA", "Canada"], ["US", "United States"]] },
    { name: "latitude", label: "Latitude", type: "number", step: "0.000001" },
    { name: "longitude", label: "Longitude", type: "number", step: "0.000001" },
    { name: "contact_phone", label: "Phone", type: "tel" },
    { name: "hours", label: "Hours" },
    { name: "notes", label: "Notes", type: "textarea", span: 4 },
  ];
}
