import { getSession } from "@/lib/supabase/server";
import { Chat, type ChatMessage } from "@/components/chat";
import { DICT, asLang } from "@/lib/driver-i18n";

export const metadata = { title: "Messages" };

export default async function DriverMessages() {
  const s = await getSession();
  const t = DICT[asLang(s.profile.preferred_language)];
  const { data } = await s.sb.from("messages").select("id,from_driver,body,document_id,read_at,created_at,order:orders(order_number)")
    .eq("driver_id", s.profile.driver_id!).order("created_at", { ascending: false }).limit(200);
  const messages: ChatMessage[] = (data ?? []).reverse().map((m) => ({ ...m, order_number: (m.order as unknown as { order_number: string } | null)?.order_number ?? null }));
  return (
    <div className="space-y-2">
      <h1 className="text-lg font-bold">{t.messages}</h1>
      <Chat side="driver" driverId={s.profile.driver_id!} initial={messages}
        labels={{ typeMessage: t.typeMessage, send: t.send, sending: t.sending, read: t.read, delivered: t.delivered, queued: t.queued, file: t.documents }} />
    </div>
  );
}
