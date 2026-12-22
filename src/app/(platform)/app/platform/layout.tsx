import { Sidebar } from "@/components/app-shell/sidebar";
import { Topbar, type TenantOption } from "@/components/app-shell/topbar";
import { getPlatformContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * The platform pages have their own frame, separate from the tenant workspace.
 * The two used to share one, and a platform account without a tenant is sent
 * from `/app` to `/app/platform`: the browser kept the shared frame, which only
 * held that redirect, and followed it forever on a blank page.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const platform = await getPlatformContext();
  const supabase = await createClient();
  const { data: tenantOptions } = await supabase.rpc("list_current_user_tenants");
  const tenants = (tenantOptions ?? []) as TenantOption[];
  return <div className="app-shell">
    <Sidebar platformRole={platform.platformRole} platformMode hasActiveTenant={tenants.some((tenant) => tenant.is_active)} />
    <main className="app-main">
      <Topbar tenantName="Kundexa Plattform" email={platform.email} tenants={tenants} platformMode />
      <div className="page-content">{children}</div>
    </main>
  </div>;
}
