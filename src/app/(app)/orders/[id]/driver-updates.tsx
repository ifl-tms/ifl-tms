"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";

/** Refreshes the order page when the driver sends an update from the app. */
export function LiveDriverUpdates({ orderId }: { orderId: string }) {
  const router = useRouter();
  useEffect(() => {
    const ch = browserClient().channel(`driver-updates-${orderId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "driver_status_updates", filter: `order_id=eq.${orderId}` }, () => router.refresh())
      .subscribe();
    return () => { browserClient().removeChannel(ch); };
  }, [orderId, router]);
  return null;
}
