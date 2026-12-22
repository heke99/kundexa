"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAppContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Stoppar en nyckel direkt. API:t läser `revoked_at` vid varje anrop. */
export async function revokeApiKey(form: FormData) {
  const context = await getAppContext();
  if (!isAdmin(context.role)) redirect(`/app/api?error=${encodeURIComponent("Bara ägare och administratörer kan återkalla en nyckel")}`);
  const keyId = z.uuid().safeParse(String(form.get("key_id") ?? ""));
  if (!keyId.success) redirect(`/app/api?error=${encodeURIComponent("Ogiltig nyckel")}`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_api_key", { p_key_id: keyId.data });
  if (error) redirect(`/app/api?error=${encodeURIComponent("Nyckeln kunde inte återkallas. Läs om sidan och försök igen.")}`);
  revalidatePath("/app/api");
  redirect(`/app/api?message=${encodeURIComponent("Nyckeln är återkallad och fungerar inte längre.")}`);
}
