import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Logo } from "@/components/logo";
import { signOut } from "@/app/actions/auth";

type TenantLifecycle = { name: string; status: string; onboarding_status: string | null };

const isOpen = (tenant: TenantLifecycle) => ["trial", "active"].includes(tenant.status);

export default async function OnboardingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: securityRows, error: securityError } = await supabase.rpc("current_user_security_state");
  // The login page sends a signed-in user back here, so a failed read is thrown
  // to the error page instead of being sent there.
  if (securityError) throw new Error("onboarding_security_state_unavailable");
  const securityState = Array.isArray(securityRows) ? securityRows[0] : securityRows;
  if (securityState?.must_change_password) redirect("/change-password");

  // A failed read here is not "you have no membership". Treating it as one told
  // a platform owner that their account was waiting for an organisation and left
  // them there. The security check above already sets the precedent: say the
  // check could not be made, rather than reporting its most pessimistic answer.
  const { data: platformMembership, error: platformMembershipError } = await supabase.from("platform_memberships").select("role").eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (platformMembershipError) throw new Error("onboarding_platform_role_unavailable");
  if (platformMembership) redirect("/app/platform");

  const { data: memberships, error: membershipError } = await supabase
    .from("tenant_memberships")
    .select("tenant_id,tenants(name,status,onboarding_status)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at");
  if (membershipError) throw new Error("onboarding_membership_unavailable");

  const companies = (memberships ?? []).flatMap((membership) => {
    const tenant = (Array.isArray(membership.tenants) ? membership.tenants[0] : membership.tenants) as TenantLifecycle | null;
    return tenant ? [{ id: membership.tenant_id, ...tenant }] : [];
  });
  const ready = companies.find((company) => isOpen(company) && company.onboarding_status === "active");
  if (ready) {
    const { error: switchError } = await supabase.rpc("switch_active_tenant", { p_tenant_id: ready.id });
    if (switchError) throw new Error("onboarding_switch_failed");
    redirect("/app");
  }

  const waitingForTenantCompletion = companies.some(isOpen);
  const paused = waitingForTenantCompletion ? undefined : companies[0];
  if (paused) return <main className="auth-page">
    <section className="auth-brand"><Logo /><div><h1>{paused.name} är stängt i Kundexa just nu.</h1><p>Kunder, samtal och avtal finns kvar men går inte att öppna medan kontot är pausat.</p></div></section>
    <section className="auth-form-wrap"><div className="auth-form"><h2>Företagets konto är pausat eller avslutat</h2><p>Kontakta er administratör eller Kundexa. När kontot är öppet igen fungerar din inloggning som vanligt.</p><form action={signOut}><button className="button button-secondary">Logga ut</button></form></div></section>
  </main>;
  return <main className="auth-page">
    <section className="auth-brand"><Logo /><div><h1>{waitingForTenantCompletion ? "Organisationen slutför sin grundkonfiguration." : "Ditt konto väntar på en organisation."}</h1><p>Kundexa använder plattformsstyrd B2B-onboarding. Tenant, juridiskt bolag, Huvudteam och grundinställningar skapas i ett sammanhängande flöde.</p></div><small>Ingen separat självregistrering skapar en parallell tenant.</small></section>
    <section className="auth-form-wrap"><div className="auth-form"><h2>{waitingForTenantCompletion ? "Onboarding pågår" : "Ingen aktiv tenant"}</h2><p>{waitingForTenantCompletion ? "Kontot är kopplat till organisationen, men dess obligatoriska grundstatus är inte aktiv ännu. Kundexa öppnar inte CRM/Dialer förrän den databaskontrollen är klar." : "Kontakta Kundexa eller er administratör om du väntar på åtkomst. Om du nyligen blivit skapad, kontrollera att du loggar in med rätt e-postadress."}</p><form action={signOut}><button className="button button-secondary">Logga ut</button></form></div></section>
  </main>;
}
