export type Option = { id: string; label: string; hint?: string };
export type RefOptions = {
  customer: Option[];
  driver: Option[];
  truck: Option[];
  chassis: Option[];
  trailer: Option[];
  location: Option[];
  dispatcher: Option[];
};

