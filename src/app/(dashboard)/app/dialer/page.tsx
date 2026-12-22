import { can } from "@/lib/permissions";
import { ok } from "@/lib/supabase/read";
import Link from "next/link";
import { Clock3, ListFilter, PhoneCall, Plus } from "@/components/icons";
import { createManualProspect } from "@/app/actions/customers";
import { claimCallback } from "@/app/actions/callbacks";
import { createClient } from "@/lib/supabase/server";
import { getAppContext } from "@/lib/auth";
import { manualContractDispositions } from "@/lib/contracts/manual-dispositions";
import { countSellableProducts } from "@/lib/contracts/sellable-products";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DialerPanel } from "@/components/dialer-panel";
import { Badge } from "@/components/ui/badge";
import { Field, SelectField } from "@/components/ui/form-field";
import { formatDate } from "@/lib/utils";

export default async function DialerPage({ searchParams }: { searchParams: Promise<{ customer?: string; callback?: string; error?: string }> }) {
  const params = await searchParams;
  const [supabase, context] = await Promise.all([createClient(), getAppContext()]);
  const now = new Date().toISOString();
  const contractDispositionKeys = (await manualContractDispositions(supabase, context.tenantId)).map((item) => item.key);
  const sellableProducts = await countSellableProducts(supabase);
  // Listor som inte syns för säljarna. En importerad lista är ett utkast tills
  // någon aktiverar den, och det syntes ingenstans i dialern varför den saknades.
  const mayManageLists = can(context.role, "lists.manage");
  const { data: hiddenLists } = mayManageLists
    ? await ok(supabase.from("customer_lists").select("id,name,status").in("status", ["draft", "paused"]).order("updated_at", { ascending: false }).limit(6))
    : { data: [] as Array<{ id: string; name: string; status: string }> };
  const [{ data: selectedCustomer }, { data: lists }, { data: callbacks }, { data: callerIdData }] = await Promise.all([
    params.customer
      ? supabase.from("customers").select("id,display_name,phone_e164,do_not_call").eq("id", params.customer).not("phone_e164", "is", null).is("deleted_at", null).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ok(supabase.from("customer_lists").select("id,name,dialing_mode,priority,status").eq("status", "active").order("priority", { ascending: false })),
    ok(supabase.from("activities").select("id,customer_id,list_id,callback_scope,assigned_user_id,due_at,title,customers(display_name,phone_e164)").eq("type", "callback").or(`status.eq.open,and(status.eq.in_progress,claim_expires_at.lt.${now})`).or(`callback_scope.eq.global,assigned_user_id.eq.${context.userId}`).lte("due_at", now).order("due_at").limit(20)),
    ok(supabase.from("phone_numbers").select("id,number_e164").eq("status","active").eq("supports_voice",true).order("number_e164")),
  ]);
  return <>
    <PageHeader title="Ringa" description="Börja ringa från en tilldelad lista eller välj en kund. Dina återkomster finns här nedanför." action={<Link href="#ringlistor" className="button button-primary">Börja ringa</Link>} />
    <nav className="tabs" aria-label="Ringarbetsyta"><Link className="tab active" href="/app/dialer">Ringa</Link><Link className="tab" href="/app/calls">Mina samtal</Link><Link className="tab" href="/app/lists">Ringlistor</Link><Link className="tab" href="/app/contracts?attention=waiting">Avtal att följa upp</Link></nav>
    {params.error ? <p className="form-error">{params.error}</p> : null}
    <div id="ringlistor" className="grid grid-3" style={{ marginBottom: 18 }}>
      {lists?.map((list) => <Link key={list.id} href={`/app/dialer/lists/${list.id}`} className="list-launch-card"><span className="stat-icon"><ListFilter size={18} /></span><div><strong>{list.name}</strong><p>{list.dialing_mode === "automatic" ? "Automatisk sekventiell ringning" : "Manuell ringning"}</p></div><Badge className="badge-success">Starta</Badge></Link>)}
      {hiddenLists?.length ? <div className="notice warning" style={{ gridColumn: "1 / -1" }}>
        Syns inte för säljarna: {hiddenLists.map((list, index) => <span key={list.id}>{index ? ", " : ""}<Link href={`/app/lists/${list.id}`}><strong>{list.name}</strong></Link> ({list.status === "draft" ? "utkast" : "pausad"})</span>)}. Öppna listan, sätt den som aktiv och dela den med ett team eller en kampanj.
      </div> : null}
      {!lists?.length ? <div className="notice">Inga listor att ringa just nu. En lista syns här när den är aktiv, inom ringtiden och delad med ditt team eller dig. Fråga din teamledare om du saknar en.</div> : null}
    </div>
    <div className="dialer-grid">
      <div className="phone-panel"><DialerPanel customers={selectedCustomer ? [selectedCustomer] : []} initialCustomer={selectedCustomer?.id} callbackActivityId={params.callback} callerIdOptions={(callerIdData ?? []) as Array<{ id: string; number_e164: string }>} mayManageIntegrations={can(context.role, "integrations.manage")} contractDispositions={contractDispositionKeys} sellableProducts={sellableProducts} mayManageProducts={can(context.role, "products.manage")} /></div>
      <div className="grid">
        {/* Kundkortet öppnas här när ett samtal startar (DialerPanel). */}
        <div id="dialer-live-slot" className="live-card-slot" />
        <Card><CardHeader><h2><Plus size={17} /> Ring ett nytt nummer</h2></CardHeader><CardContent>
          <p className="muted">Kundkortet öppnas, eller skapas om numret är nytt. Du ringer därifrån.</p>
          <form action={createManualProspect} className="form-grid">
            <Field label="Namn eller nummer" name="display_name" placeholder="Nytt prospekt" />
            <Field label="Telefonnummer" name="phone" type="tel" required placeholder="070 123 45 67" />
            {/* Kundtypen avgör kontaktpolicyn: en privatperson kräver rättslig grund,
                så fel typ här stoppar samtalet. Därför ett val, inte ett dolt förval. */}
            <SelectField label="Typ" name="customer_type" defaultValue="company">
              <option value="company">Företag</option>
              <option value="person">Privatperson</option>
            </SelectField>
            <button className="button button-secondary" style={{ alignSelf: "end" }}>Matcha och öppna</button>
          </form>
        </CardContent></Card>
        <Card><CardHeader><h2><Clock3 size={17} /> Förfallna återkomster</h2><Badge className={callbacks?.length ? "badge-warning" : ""}>{callbacks?.length ?? 0}</Badge></CardHeader><CardContent>{callbacks?.map((callback) => {
          const customer = Array.isArray(callback.customers) ? callback.customers[0] : callback.customers;
          const line = <><span className="activity-dot"><PhoneCall size={14} /></span><div><strong>{customer?.display_name ?? callback.title}</strong><p>{callback.callback_scope === "global" ? "Gemensam teamkö" : "Min återkomst"} · {customer?.phone_e164 ?? "telefon saknas"}</p></div><time>{formatDate(callback.due_at)}</time></>;
          // En global återkomst tas först, så att två säljare inte ringer samma kund.
          // Samtalet kopplas sedan till återkomsten, som annars stod kvar som förfallen.
          if (!callback.list_id && callback.assigned_user_id !== context.userId) {
            return <form action={claimCallback} key={callback.id}><input type="hidden" name="callback_id" value={callback.id} /><button className="activity-line activity-line-button">{line}</button></form>;
          }
          const href = callback.list_id ? `/app/dialer/lists/${callback.list_id}` : `/app/dialer?customer=${callback.customer_id}&callback=${callback.id}`;
          return <Link className="activity-line" href={href} key={callback.id}>{line}</Link>;
        })}{!callbacks?.length ? <p className="muted">Inga förfallna återkomster.</p> : null}</CardContent></Card>
        {/* "Senaste samtal" låg här och upprepade Mina samtal i menyn. */}
      </div>
    </div>
  </>;
}
