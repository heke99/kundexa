"use server";

import { redirect } from "next/navigation";
import { unsubscribeMarketingEmail } from "@/lib/email/unsubscribe";

export async function unsubscribe(form: FormData) {
  const id = String(form.get("id") ?? "");
  const sender = await unsubscribeMarketingEmail(id);
  redirect(`/avregistrera/${encodeURIComponent(id)}${sender ? "?klart=1" : ""}`);
}
