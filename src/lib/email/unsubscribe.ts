import { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

/** Tackar nej till e-postreklam från företaget som skickade meddelandet. Företagets namn, eller null om länken inte gäller. */
export async function unsubscribeMarketingEmail(messageId: string): Promise<string | null> {
  if (!z.uuid().safeParse(messageId).success) return null;
  const { data, error } = await createAdminClient().rpc("unsubscribe_marketing_email", { p_message_id: messageId });
  if (error) throw new Error(`unsubscribe_failed:${error.code ?? "unknown"}`);
  return data;
}

/** Vem som skickade reklammejlet, utan att ändra något. */
export async function marketingEmailSender(messageId: string): Promise<string | null> {
  if (!z.uuid().safeParse(messageId).success) return null;
  const { data, error } = await createAdminClient().from("email_messages").select("tenants(name,legal_name)")
    .eq("id", messageId).eq("direction", "outbound").not("customer_id", "is", null)
    .in("purpose", ["direct_marketing", "automation_marketing"]).maybeSingle();
  if (error) throw new Error(`unsubscribe_read_failed:${error.code ?? "unknown"}`);
  const tenant = Array.isArray(data?.tenants) ? data.tenants[0] : data?.tenants;
  return tenant ? tenant.legal_name?.trim() || tenant.name : null;
}
