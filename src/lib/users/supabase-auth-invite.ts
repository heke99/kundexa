import type { User } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export async function sendSupabaseAuthInvite(input: {
  email: string;
  fullName: string;
}): Promise<User> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(input.email, {
    data: {
      full_name: input.fullName,
      provisioned_by_kundexa: true,
    },
  });
  if (error || !data.user) throw error ?? new Error("auth_user_invite_failed");
  return data.user;
}

/** `invite`: ny aktiveringslänk. `password`: kod för att välja lösenord. `null`: kontot är redan i bruk. */
export type AccessMail = "invite" | "password" | null;

/**
 * Hjälper den som har ett konto men aldrig har kommit in.
 *
 * Den som inte öppnat sin länk får en ny. Den som öppnat den men aldrig valt
 * lösenord kan inte få en ny inbjudan av Auth, och får i stället koden som
 * väljer lösenord. Ett konto som någon redan använder rörs inte.
 */
export async function sendAccessMail(user: User, fullName: string): Promise<AccessMail> {
  if (!user.email) throw new Error("auth_user_email_missing");
  if (!user.email_confirmed_at) {
    await sendSupabaseAuthInvite({ email: user.email, fullName });
    return "invite";
  }
  const admin = createAdminClient();
  const { data: state, error: stateError } = await admin.rpc("get_user_security_state_for_provisioning", { p_user_id: user.id }).maybeSingle();
  if (stateError) throw new Error(`security_state_read_failed:${stateError.code ?? "unknown"}`);
  if (!(state as { must_change_password?: boolean } | null)?.must_change_password) return null;
  const { error } = await admin.auth.resetPasswordForEmail(user.email, {
    redirectTo: new URL("/reset-password", serverEnv().NEXT_PUBLIC_APP_URL).toString(),
  });
  if (error) throw error;
  return "password";
}
