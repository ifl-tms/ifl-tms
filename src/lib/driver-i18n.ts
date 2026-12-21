// Driver app text in English and Punjabi (Gurmukhi). Keys are shared; every key must exist in both languages.
export type Lang = "en" | "pa";

const en = {
  appName: "IFL Driver",
  home: "Home", loads: "Loads", messages: "Messages", documents: "Documents", signOut: "Sign out", language: "ਪੰਜਾਬੀ",
  currentLoad: "Current load", upcoming: "Upcoming loads", completedToday: "Completed today", noLoads: "No loads assigned right now.",
  noAccount: "This sign-in isn't linked to a driver yet. Ask dispatch to link your account.",
  notifications: "Alerts", noAlerts: "No new alerts.",
  open: "Open", container: "Container", chassis: "Chassis", seal: "Seal", truck: "Truck", size: "Size",
  pickup: "Pickup", delivery: "Delivery", emptyReturn: "Empty return", appointment: "Appointment", lfd: "Last free day",
  pickupNo: "Pickup #", bookingNo: "Booking #", instructions: "Instructions", notes: "Notes", directions: "Directions",
  nextStep: "Next step", timeline: "Updates", step: "Step", of: "of",
  eta: "Your ETA", etaHelp: "When will you get there?", whatsHappening: "What is happening?", noteOptional: "Note (optional)",
  confirmDetails: "Confirm the container, chassis and seal", send: "Send", sending: "Sending…", saved: "Sent to dispatch.",
  queued: "No signal. Saved on this phone and will send automatically.", queuedCount: "waiting to send",
  gpsOn: "Location will be attached if your phone allows it.", safety: "Don't use the app while driving. Update when parked.",
  stillWaiting: "Still waiting (30-min update)", updateDue: "Update due", lastUpdate: "Last update",
  uploadFirst: "Upload the paperwork first", scan: "Scan document", addPage: "Add page", pages: "pages", uploadPdf: "Upload",
  enhance: "Auto-enhance and crop", rotate: "Rotate", remove: "Remove", docType: "Document type", uploaded: "Uploaded.",
  uploadedDocs: "Paperwork on this load", none: "None yet",
  messageDispatch: "Message dispatch", typeMessage: "Type a message…", photo: "Photo", read: "Read", delivered: "Sent",
  myDocuments: "My receipts and photos", myDocumentsHelp: "Fuel receipts, repair receipts, inspections and photos not tied to a load.",
  loadCompleted: "Load completed. Thank you!", back: "Back",
  steps: {
    accepted: "Accept load", leaving_for_pickup: "Leaving for pickup", arrived_pickup: "Arrived at pickup",
    checked_in_pickup: "Checked in", waiting_pickup: "Waiting / dock assigned", loaded: "Loaded",
    leaving_for_delivery: "Leaving for delivery", arrived_delivery: "Arrived at delivery", unloading: "Unloading",
    delivered: "Delivery completed", leaving_for_empty_return: "Leaving for empty return", empty_returned: "Empty returned",
    completed: "Load completed",
  },
  details: {
    waiting_dock: "Waiting for dock", dock_assigned: "Dock assigned", loading: "Loading", unloading: "Unloading",
    terminal_delay: "Terminal delay", container_unavailable: "Container unavailable", other_delay: "Other delay",
  },
  docTypes: {
    bol: "BOL", signed_bol: "Signed BOL", pod: "POD (proof of delivery)", eir: "EIR / interchange", scale_ticket: "Scale ticket",
    fuel_receipt: "Fuel receipt", repair_invoice: "Repair receipt", mto_inspection: "MTO inspection", incident_photo: "Incident photo",
    equipment_photo: "Equipment photo", other: "Other",
  },
  needs: { delivered: "Upload the signed BOL or POD before completing delivery.", empty_returned: "Upload the EIR from the return before finishing." },
};

type Dict = typeof en;

const pa: Dict = {
  appName: "IFL ਡਰਾਈਵਰ",
  home: "ਮੁੱਖ ਪੰਨਾ", loads: "ਲੋਡ", messages: "ਸੁਨੇਹੇ", documents: "ਕਾਗਜ਼ਾਤ", signOut: "ਸਾਈਨ ਆਉਟ", language: "English",
  currentLoad: "ਮੌਜੂਦਾ ਲੋਡ", upcoming: "ਆਉਣ ਵਾਲੇ ਲੋਡ", completedToday: "ਅੱਜ ਪੂਰੇ ਹੋਏ", noLoads: "ਇਸ ਵੇਲੇ ਕੋਈ ਲੋਡ ਨਹੀਂ ਦਿੱਤਾ ਗਿਆ।",
  noAccount: "ਇਹ ਖਾਤਾ ਅਜੇ ਕਿਸੇ ਡਰਾਈਵਰ ਨਾਲ ਨਹੀਂ ਜੁੜਿਆ। ਡਿਸਪੈਚ ਨੂੰ ਖਾਤਾ ਜੋੜਨ ਲਈ ਕਹੋ।",
  notifications: "ਸੂਚਨਾਵਾਂ", noAlerts: "ਕੋਈ ਨਵੀਂ ਸੂਚਨਾ ਨਹੀਂ।",
  open: "ਖੋਲ੍ਹੋ", container: "ਕੰਟੇਨਰ", chassis: "ਚੈਸੀ", seal: "ਸੀਲ", truck: "ਟਰੱਕ", size: "ਸਾਈਜ਼",
  pickup: "ਪਿਕਅੱਪ", delivery: "ਡਿਲਿਵਰੀ", emptyReturn: "ਖਾਲੀ ਵਾਪਸੀ", appointment: "ਅਪੌਇੰਟਮੈਂਟ", lfd: "ਆਖਰੀ ਮੁਫ਼ਤ ਦਿਨ",
  pickupNo: "ਪਿਕਅੱਪ #", bookingNo: "ਬੁਕਿੰਗ #", instructions: "ਹਦਾਇਤਾਂ", notes: "ਨੋਟ", directions: "ਰਸਤਾ",
  nextStep: "ਅਗਲਾ ਕਦਮ", timeline: "ਅੱਪਡੇਟ", step: "ਕਦਮ", of: "ਵਿੱਚੋਂ",
  eta: "ਤੁਹਾਡਾ ETA", etaHelp: "ਤੁਸੀਂ ਕਦੋਂ ਪਹੁੰਚੋਗੇ?", whatsHappening: "ਕੀ ਹੋ ਰਿਹਾ ਹੈ?", noteOptional: "ਨੋਟ (ਜੇ ਚਾਹੋ)",
  confirmDetails: "ਕੰਟੇਨਰ, ਚੈਸੀ ਅਤੇ ਸੀਲ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ", send: "ਭੇਜੋ", sending: "ਭੇਜ ਰਹੇ ਹਾਂ…", saved: "ਡਿਸਪੈਚ ਨੂੰ ਭੇਜ ਦਿੱਤਾ।",
  queued: "ਸਿਗਨਲ ਨਹੀਂ ਹੈ। ਫ਼ੋਨ ਵਿੱਚ ਸੰਭਾਲ ਲਿਆ, ਸਿਗਨਲ ਆਉਣ ’ਤੇ ਆਪੇ ਭੇਜਿਆ ਜਾਵੇਗਾ।", queuedCount: "ਭੇਜਣੇ ਬਾਕੀ",
  gpsOn: "ਜੇ ਫ਼ੋਨ ਇਜਾਜ਼ਤ ਦੇਵੇ ਤਾਂ ਲੋਕੇਸ਼ਨ ਨਾਲ ਜੁੜ ਜਾਵੇਗੀ।", safety: "ਗੱਡੀ ਚਲਾਉਂਦੇ ਸਮੇਂ ਐਪ ਨਾ ਵਰਤੋ। ਰੁਕ ਕੇ ਅੱਪਡੇਟ ਕਰੋ।",
  stillWaiting: "ਅਜੇ ਉਡੀਕ ਕਰ ਰਹੇ ਹਾਂ (30 ਮਿੰਟ ਅੱਪਡੇਟ)", updateDue: "ਅੱਪਡੇਟ ਦਾ ਸਮਾਂ", lastUpdate: "ਆਖਰੀ ਅੱਪਡੇਟ",
  uploadFirst: "ਪਹਿਲਾਂ ਕਾਗਜ਼ ਅੱਪਲੋਡ ਕਰੋ", scan: "ਕਾਗਜ਼ ਸਕੈਨ ਕਰੋ", addPage: "ਪੰਨਾ ਜੋੜੋ", pages: "ਪੰਨੇ", uploadPdf: "ਅੱਪਲੋਡ ਕਰੋ",
  enhance: "ਆਪੇ ਸਾਫ਼ ਅਤੇ ਕ੍ਰੌਪ ਕਰੋ", rotate: "ਘੁਮਾਓ", remove: "ਹਟਾਓ", docType: "ਕਾਗਜ਼ ਦੀ ਕਿਸਮ", uploaded: "ਅੱਪਲੋਡ ਹੋ ਗਿਆ।",
  uploadedDocs: "ਇਸ ਲੋਡ ਦੇ ਕਾਗਜ਼", none: "ਅਜੇ ਕੋਈ ਨਹੀਂ",
  messageDispatch: "ਡਿਸਪੈਚ ਨੂੰ ਸੁਨੇਹਾ", typeMessage: "ਸੁਨੇਹਾ ਲਿਖੋ…", photo: "ਫ਼ੋਟੋ", read: "ਪੜ੍ਹ ਲਿਆ", delivered: "ਭੇਜਿਆ",
  myDocuments: "ਮੇਰੀਆਂ ਰਸੀਦਾਂ ਅਤੇ ਫ਼ੋਟੋਆਂ", myDocumentsHelp: "ਫਿਊਲ ਰਸੀਦਾਂ, ਰਿਪੇਅਰ ਰਸੀਦਾਂ, ਇੰਸਪੈਕਸ਼ਨ ਅਤੇ ਫ਼ੋਟੋਆਂ ਜੋ ਕਿਸੇ ਲੋਡ ਨਾਲ ਨਹੀਂ ਜੁੜੀਆਂ।",
  loadCompleted: "ਲੋਡ ਪੂਰਾ ਹੋ ਗਿਆ। ਧੰਨਵਾਦ!", back: "ਪਿੱਛੇ",
  steps: {
    accepted: "ਲੋਡ ਸਵੀਕਾਰ ਕਰੋ", leaving_for_pickup: "ਪਿਕਅੱਪ ਲਈ ਚੱਲ ਪਏ", arrived_pickup: "ਪਿਕਅੱਪ ’ਤੇ ਪਹੁੰਚ ਗਏ",
    checked_in_pickup: "ਚੈੱਕ-ਇਨ ਹੋ ਗਿਆ", waiting_pickup: "ਉਡੀਕ / ਡੌਕ ਮਿਲ ਗਿਆ", loaded: "ਲੋਡ ਹੋ ਗਿਆ",
    leaving_for_delivery: "ਡਿਲਿਵਰੀ ਲਈ ਚੱਲ ਪਏ", arrived_delivery: "ਡਿਲਿਵਰੀ ’ਤੇ ਪਹੁੰਚ ਗਏ", unloading: "ਅਨਲੋਡਿੰਗ",
    delivered: "ਡਿਲਿਵਰੀ ਪੂਰੀ", leaving_for_empty_return: "ਖਾਲੀ ਵਾਪਸੀ ਲਈ ਚੱਲ ਪਏ", empty_returned: "ਖਾਲੀ ਵਾਪਸ ਕਰ ਦਿੱਤਾ",
    completed: "ਲੋਡ ਪੂਰਾ",
  },
  details: {
    waiting_dock: "ਡੌਕ ਦੀ ਉਡੀਕ", dock_assigned: "ਡੌਕ ਮਿਲ ਗਿਆ", loading: "ਲੋਡਿੰਗ", unloading: "ਅਨਲੋਡਿੰਗ",
    terminal_delay: "ਟਰਮੀਨਲ ’ਤੇ ਦੇਰੀ", container_unavailable: "ਕੰਟੇਨਰ ਉਪਲਬਧ ਨਹੀਂ", other_delay: "ਹੋਰ ਦੇਰੀ",
  },
  docTypes: {
    bol: "BOL", signed_bol: "ਦਸਤਖ਼ਤ ਵਾਲਾ BOL", pod: "POD (ਡਿਲਿਵਰੀ ਦਾ ਸਬੂਤ)", eir: "EIR / ਇੰਟਰਚੇਂਜ", scale_ticket: "ਸਕੇਲ ਟਿਕਟ",
    fuel_receipt: "ਫਿਊਲ ਰਸੀਦ", repair_invoice: "ਰਿਪੇਅਰ ਰਸੀਦ", mto_inspection: "MTO ਇੰਸਪੈਕਸ਼ਨ", incident_photo: "ਘਟਨਾ ਦੀ ਫ਼ੋਟੋ",
    equipment_photo: "ਸਾਮਾਨ ਦੀ ਫ਼ੋਟੋ", other: "ਹੋਰ",
  },
  needs: { delivered: "ਡਿਲਿਵਰੀ ਪੂਰੀ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਦਸਤਖ਼ਤ ਵਾਲਾ BOL ਜਾਂ POD ਅੱਪਲੋਡ ਕਰੋ।", empty_returned: "ਖ਼ਤਮ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਵਾਪਸੀ ਦਾ EIR ਅੱਪਲੋਡ ਕਰੋ।" },
};

export const DICT: Record<Lang, Dict> = { en, pa };
export type DriverDict = Dict;
export const asLang = (v: string | null | undefined): Lang => (v === "pa" ? "pa" : "en");

export const STEP_ORDER = ["accepted", "leaving_for_pickup", "arrived_pickup", "checked_in_pickup", "waiting_pickup", "loaded",
  "leaving_for_delivery", "arrived_delivery", "unloading", "delivered", "leaving_for_empty_return", "empty_returned", "completed"] as const;
export type DriverStep = (typeof STEP_ORDER)[number];
/** Step number as shown to drivers (1–14; repeated waiting updates are step 6). */
export const STEP_NUMBER: Record<DriverStep, number> = {
  accepted: 1, leaving_for_pickup: 2, arrived_pickup: 3, checked_in_pickup: 4, waiting_pickup: 5, loaded: 7,
  leaving_for_delivery: 8, arrived_delivery: 9, unloading: 10, delivered: 11, leaving_for_empty_return: 12, empty_returned: 13, completed: 14,
};
export const PICKUP_DETAILS = ["waiting_dock", "dock_assigned", "loading", "terminal_delay", "container_unavailable", "other_delay"] as const;
export const DELIVERY_DETAILS = ["waiting_dock", "dock_assigned", "unloading", "other_delay"] as const;

/** What the driver can do next, mirroring the rules in public.driver_step(). */
export function nextSteps(current: string | null, needsReturn: boolean): DriverStep[] {
  switch (current) {
    case null: case "": return ["accepted"];
    case "accepted": return ["leaving_for_pickup"];
    case "leaving_for_pickup": return ["arrived_pickup"];
    case "arrived_pickup": return ["checked_in_pickup", "waiting_pickup", "loaded"];
    case "checked_in_pickup": return ["waiting_pickup", "loaded"];
    case "waiting_pickup": return ["waiting_pickup", "loaded"];
    case "loaded": return ["leaving_for_delivery"];
    case "leaving_for_delivery": return ["arrived_delivery"];
    case "arrived_delivery": return ["unloading", "delivered"];
    case "unloading": return ["unloading", "delivered"];
    case "delivered": return needsReturn ? ["leaving_for_empty_return"] : [];
    case "leaving_for_empty_return": return ["empty_returned"];
    default: return [];
  }
}
