import { ok } from "@/lib/supabase/read";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListFilter, PhoneCall, Settings, Users } from "@/components/icons";
import { addCustomersToList, materializeSegmentToList, requeueListMembers, setCustomerListSellers, setCustomerListSharing, updateCustomerList, updateCustomerListSellerAssignment, upsertListDisposition } from "@/app/actions/lists";
import { createClient } from "@/lib/supabase/server";
import { getAppContext } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Field, SelectField, TextareaField } from "@/components/ui/form-field";
import { Badge } from "@/components/ui/badge";
import { CustomerMultiSearchSelect } from "@/components/customer-multi-search-select";
import { dispositionLabel, listStatusLabel, memberStateLabel, outcomeGroupLabel, roleLabel } from "@/lib/ui/labels";
import { formatDate } from "@/lib/utils";
import { CallerIdPicker } from "@/components/caller-id-picker";
import { isoToZonedLocalDateTime } from "@/lib/domain/time";

// Knapparna på sidan väntar in arbete med många kunder.
export const maxDuration = 60;

export default async function ListDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string; saved?: string; imported?: string; member_page?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const context = await getAppContext();
  const supabase = await createClient();
  const memberPage = Math.max(1, Number.parseInt(query.member_page ?? "1", 10) || 1);
  const memberPageSize = 100;
  const memberOffset = (memberPage - 1) * memberPageSize;
  // Kandidatstatus och medlemsantal aggregeras i databasen i stället för att hämta alla rader.
  const [{ data: list }, { data: mayManage }, { data: members }, { data: assignments }, { data: memberships }, { data: teamMembers }, { data: dispositions }, { data: segments }, { data: candidateCounts }, { data: listOverview }, { data: sellerWorkloadData }, { data: phoneNumbers }, { data: telephonyPolicy }, { data: teams }, { data: requeueCandidates }, { data: shares }, { data: campaigns }, { data: campaignTeams }] = await Promise.all([
    ok(supabase.from("customer_lists").select("*").eq("id", id).single()),
    ok(supabase.rpc("can_manage_customer_list", { p_list_id: id })),
    ok(supabase.from("customer_list_members").select("id,customer_id,assigned_user_id,state,attempts,outcome,next_attempt_at,customers(display_name,phone_e164,city,do_not_call)").eq("list_id", id).order("priority", { ascending: false }).order("id").range(memberOffset, memberOffset + memberPageSize)),
    ok(supabase.from("customer_list_seller_assignments").select("user_id,status,weight,daily_capacity,starts_at,ends_at").eq("list_id", id)),
    ok(supabase.from("tenant_memberships").select("user_id,role,status,profiles:user_id(full_name)").eq("status", "active").in("role", ["owner", "admin", "team_lead", "sales"])),
    ok(supabase.from("team_members").select("team_id,user_id,role")),
    ok(supabase.from("list_dispositions").select("key,label,outcome_group,terminal,retry_after_minutes,requires_callback,requires_order").eq("list_id", id).eq("active", true).order("sort_order")),
    ok(supabase.from("segments").select("id,name,segment_type,last_refreshed_at").eq("active", true).order("name")),
    ok(supabase.rpc("customer_list_candidate_counts", { p_list_id: id })),
    ok(supabase.rpc("customer_list_overview", { p_list_id: id })),
    ok(supabase.rpc("customer_list_seller_workload", { p_list_id: id })),
    ok(supabase.from("phone_numbers").select("id,number_e164").eq("status", "active").eq("supports_voice", true).order("number_e164")),
    ok(supabase.from("telephony_policies").select("default_caller_id_phone_number_id").maybeSingle()),
    // Alla team, inte bara aktiva: ett pausat team som listan redan delats med
    // måste synas, annars försvann delningen tyst nästa gång formuläret sparades.
    ok(supabase.from("teams").select("id,name,status,caller_id_phone_number_id").neq("status", "archived").order("name")),
    // Vad en omläggning skulle hämta tillbaka, innan någon trycker på något.
    // Spärrade poster räknas aldrig med — det avgörs i RPC:n, inte här.
    supabase.rpc("customer_list_requeue_candidates", { p_list_id: id }),
    ok(supabase.from("customer_list_team_shares").select("team_id").eq("list_id", id)),
    ok(supabase.from("campaigns").select("id,name,status").in("status", ["draft", "active", "paused"]).order("name")),
    ok(supabase.from("campaign_teams").select("campaign_id,team_id")),
  ]);
  if (!list) notFound();
  const memberStats = (listOverview?.[0] ?? { total_members: members?.length ?? 0, open_members: 0, active_sellers: 0 }) as { total_members: number; open_members: number; active_sellers: number };
  const policyCounts = (candidateCounts ?? { approved: 0, pendingNix: 0, blocked: 0, pending: 0 }) as { approved: number; pendingNix: number; blocked: number; pending: number };
  const selectedSellers = new Set((assignments ?? []).filter((item) => item.status === "active").map((item) => item.user_id));
  // Säljare som får listan genom något av dess team: listans eget, de delade och
  // kampanjens. Bara de kan tilldelas och pausas en och en. Utan team alls kan
  // alla aktiva säljare tilldelas.
  const listCampaignTeamIds = new Set((campaignTeams ?? []).filter((row) => row.campaign_id === list.campaign_id).map((row) => row.team_id));
  const accessTeamIds = new Set([...(list.team_id ? [list.team_id] : []), ...(shares ?? []).map((share) => share.team_id), ...listCampaignTeamIds]);
  const teamUserIds = accessTeamIds.size ? new Set((teamMembers ?? []).filter((item) => accessTeamIds.has(item.team_id)).map((item) => item.user_id)) : null;
  const availableSellers = (memberships ?? []).filter((member) => !teamUserIds || teamUserIds.has(member.user_id));
  const sellerNames = new Map(availableSellers.map((member) => { const profile=Array.isArray(member.profiles)?member.profiles[0]:member.profiles; return [member.user_id,profile?.full_name??member.user_id]; }));
  const sellerWorkload = new Map<string, number>(((sellerWorkloadData ?? []) as Array<{ user_id: string; remaining: number }>).map((row) => [row.user_id, Number(row.remaining)]));
  const memberRows = (members ?? []).slice(0, memberPageSize);
  const settings = list.settings && typeof list.settings === "object" && !Array.isArray(list.settings) ? list.settings as Record<string, unknown> : {};
  const allowedDays = new Set(list.allowed_days ?? [1, 2, 3, 4, 5]);
  // Numret som gäller när listan inte har något eget, så att "Inget valt" kan
  // säga vad det faktiskt betyder i stället för att se ut som att ingen ringer.
  // En teamledare delar bara till team hen leder; ägare och administratörer till alla.
  const isAdmin = ["owner", "admin"].includes(context.role);
  const ledTeamIds = new Set((teamMembers ?? []).filter((item) => item.user_id === context.userId && item.role === "manager").map((item) => item.team_id));
  const sharedTeamIds = new Set((shares ?? []).map((share) => share.team_id));
  const shareableTeams = (teams ?? []).filter((team) => sharedTeamIds.has(team.id) || (team.status === "active" && (isAdmin || ledTeamIds.has(team.id))));
  const teamNames = new Map((teams ?? []).map((team) => [team.id, team.name]));
  const campaignTeamNames = new Map((campaigns ?? []).map((campaign) => [campaign.id,
    (campaignTeams ?? []).filter((row) => row.campaign_id === campaign.id).map((row) => teamNames.get(row.team_id) ?? "okänt team")]));
  const listTeamName = (teams ?? []).find((team) => team.id === list.team_id)?.name ?? null;
  const listTeamNumberId = (teams ?? []).find((team) => team.id === list.team_id)?.caller_id_phone_number_id ?? null;
  const listTeamNumber = (phoneNumbers ?? []).find((number) => number.id === listTeamNumberId)?.number_e164 ?? null;
  const tenantDefaultNumber = (phoneNumbers ?? [])
    .find((number) => number.id === telephonyPolicy?.default_caller_id_phone_number_id)?.number_e164 ?? null;

  return <>
    <Link href="/app/lists" className="muted back-link"><ArrowLeft size={15} /> Till listor</Link>
    <PageHeader title={list.name} description={list.dialing_mode === "automatic" ? "Automatisk uppringning" : "Manuell ringning"} action={list.status === "active" ? <Link className="button button-primary" href={`/app/dialer/lists/${id}`}><PhoneCall size={16} /> Öppna ringsession</Link> : <Badge>{listStatusLabel(list.status)}</Badge>} />
    {query.error ? <p className="form-error">{query.error}</p> : null}
    {query.saved ? <div className="notice" style={{ marginBottom: 16 }}>Listan är uppdaterad och synkroniserad med säljarvyn.</div> : null}
    {query.message ? <div className="notice success" style={{ marginBottom: 16 }}>{query.message}</div> : null}
    {query.imported ? <div className="notice" style={{ marginBottom: 16 }}>Prospekteringen är synkroniserad: {query.imported}</div> : null}
    <div className="grid grid-4" style={{ marginBottom: 18 }}>
      <Card><CardContent><strong>{Number(memberStats.total_members)}</strong><div className="muted">Prospekt totalt</div></CardContent></Card>
      <Card><CardContent><strong>{Number(memberStats.open_members)}</strong><div className="muted">Kvar att bearbeta</div></CardContent></Card>
      <Card><CardContent><strong>{selectedSellers.size}</strong><div className="muted">Aktiva säljare</div></CardContent></Card>
      <Card><CardContent><strong>{String(list.allowed_start_time).slice(0, 5)}–{String(list.allowed_end_time).slice(0, 5)}</strong><div className="muted">Tillåten ringtid</div></CardContent></Card>
    </div>
    <div className="split-layout">
      <div className="grid">
        <Card>
          <CardHeader><h2><ListFilter size={17} /> Listmedlemmar</h2><Badge>{Number(memberStats.total_members)}</Badge></CardHeader>
          <CardContent style={{ padding: 0 }}><DataTable headers={["Prospekt", "Telefon", "Ort", "Status", "Försök", "Nästa", "Utfall"]}>
            {memberRows.map((member) => {
              const customer = Array.isArray(member.customers) ? member.customers[0] : member.customers;
              return <tr key={member.id}><td><Link href={`/app/customers/${member.customer_id}`}><strong>{customer?.display_name ?? "Okänt prospekt"}</strong></Link></td><td>{customer?.phone_e164 ?? "—"}</td><td>{customer?.city ?? "—"}</td><td><Badge className={member.state === "completed" ? "badge-success" : member.state === "blocked" ? "badge-danger" : ""}>{memberStateLabel(member.state)}</Badge></td><td>{member.attempts}</td><td>{formatDate(member.next_attempt_at)}</td><td>{member.outcome ? dispositionLabel(member.outcome) : "—"}</td></tr>;
            })}
          </DataTable>
          <div className="toolbar-left" style={{ padding: 14 }}>
            {memberPage > 1 ? <Link className="button button-ghost button-sm" href={`/app/lists/${id}?member_page=${memberPage - 1}`}>Föregående</Link> : null}
            <span className="muted">Sida {memberPage}</span>
            {(members?.length ?? 0) > memberPageSize ? <Link className="button button-ghost button-sm" href={`/app/lists/${id}?member_page=${memberPage + 1}`}>Nästa</Link> : null}
          </div></CardContent>
        </Card>
        <Card>
          <CardHeader><h2>Samtalsutfall</h2><Badge>{dispositions?.length ?? 0}</Badge></CardHeader>
          <CardContent style={{ padding: 0 }}><DataTable headers={["Utfall", "Grupp", "Nästa steg"]}>
            {dispositions?.map((item) => <tr key={item.key}><td><strong>{item.label}</strong></td><td>{outcomeGroupLabel(item.outcome_group)}</td><td>{item.requires_order ? "Skapa order" : item.requires_callback ? "Boka återkomst" : item.retry_after_minutes ? `Försök igen efter ${item.retry_after_minutes} min` : item.terminal ? "Avsluta listpost" : "Fortsätt"}</td></tr>)}
          </DataTable></CardContent>
        </Card>
      </div>
      {mayManage ? <div className="grid">
        <Card>
          <CardHeader><h3><Settings size={16} /> Listinställningar</h3></CardHeader>
          <CardContent><form action={updateCustomerList} className="form-stack">
            <input type="hidden" name="list_id" value={id} />
            <Field label="Namn" name="name" defaultValue={list.name} required />
            <TextareaField label="Beskrivning" name="description" defaultValue={list.description ?? ""} />
            <div className="form-grid">
              <SelectField label="Status" name="status" defaultValue={list.status}><option value="draft">Utkast</option><option value="active">Aktiv</option><option value="paused">Pausad</option><option value="completed">Avslutad</option><option value="archived">Arkiverad</option></SelectField>
              <SelectField label="Ringläge" name="dialing_mode" defaultValue={list.dialing_mode}><option value="manual">Manuellt</option><option value="automatic">Automatiskt</option></SelectField>
              <SelectField label="Återkomster" name="callback_policy" defaultValue={list.callback_policy}><option value="both">Personliga och globala</option><option value="personal">Personliga</option><option value="global">Globala</option></SelectField>
              <Field label="Prioritet" name="priority" type="number" defaultValue={list.priority} />
              <Field label="Ring från" name="start_time" type="time" defaultValue={String(list.allowed_start_time).slice(0, 5)} />
              <Field label="Ring till" name="end_time" type="time" defaultValue={String(list.allowed_end_time).slice(0, 5)} />
              <Field label="Tidszon" name="timezone" defaultValue={list.timezone} placeholder="Europe/Stockholm" required />
              <Field label="Liststart (valfritt)" name="starts_at" type="datetime-local" defaultValue={isoToZonedLocalDateTime(list.starts_at, list.timezone)} />
              <Field label="Listslut (valfritt)" name="ends_at" type="datetime-local" defaultValue={isoToZonedLocalDateTime(list.ends_at, list.timezone)} />
              <Field label="Max försök" name="max_attempts" type="number" min="1" max="100" defaultValue={list.max_attempts} />
              <Field label="Försök igen, minuter" name="retry_delay_minutes" type="number" min="1" defaultValue={list.retry_delay_minutes} />
              <Field label="Automatisk paus, sekunder" name="auto_next_delay_seconds" type="number" min="0" max="300" defaultValue={list.auto_next_delay_seconds} />
            </div>
            <fieldset className="form-section"><legend>Tillåtna ringdagar</legend><div className="toolbar-left">{[[1, "Mån"], [2, "Tis"], [3, "Ons"], [4, "Tor"], [5, "Fre"], [6, "Lör"], [7, "Sön"]].map(([day, label]) => <label className="check-row" key={day}><input type="checkbox" name="allowed_days" value={day} defaultChecked={allowedDays.has(Number(day))} /> {label}</label>)}</div></fieldset>
            <TextareaField label="Samtalsmanus" name="script" defaultValue={list.script ?? ""} />
            <label className="check-row"><input type="checkbox" name="allow_skip" defaultChecked={list.allow_skip} /> Säljare får hoppa över</label>
            <label className="check-row"><input type="checkbox" name="allow_browse" defaultChecked={list.allow_browse} /> Säljare får bläddra</label>
            <label className="check-row"><input type="checkbox" name="lock_to_seller" defaultChecked={list.lock_to_seller} /> Lås bearbetat prospekt till säljaren</label>
            <label className="check-row"><input type="checkbox" name="recording_enabled" defaultChecked={settings.recordingEnabled === true} /> Spela in samtal enligt tenantens policy och retention</label>
            <button className="button button-primary">Spara inställningar</button>
          </form>
          <hr className="section-divider" />
          <p className="muted" style={{ marginBottom: 10 }}>
            Numret mottagaren ser när någon ringer ur den här listan. Listans val vinner över
            kampanjens, teamets och företagets.
          </p>
          <CallerIdPicker
            scope="list"
            scopeId={id}
            label="Utgående nummer för listan"
            current={list.caller_id_phone_number_id}
            numbers={(phoneNumbers ?? []).map((number) => ({ id: number.id, number_e164: number.number_e164 }))}
            inherits={listTeamNumber && listTeamName ? { number: listTeamNumber, source: `teamet ${listTeamName}` } : tenantDefaultNumber ? { number: tenantDefaultNumber, source: "företagets förval" } : null}
            returnTo={`/app/lists/${id}`}
          />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><h3><ListFilter size={16} /> Prospektering till lista</h3></CardHeader>
          <CardContent><form action={materializeSegmentToList} className="form-stack">
            <input type="hidden" name="list_id" value={id} />
            <SelectField label="Sparat prospekteringssegment" name="segment_id" defaultValue="" required>
              <option value="" disabled>Välj segment</option>
              {segments?.map((segment) => <option key={segment.id} value={segment.id}>{segment.name} · {segment.segment_type === "dynamic" ? "dynamiskt" : "ögonblicksbild"}</option>)}
            </SelectField>
            <p className="muted">Filtret körs mot den befintliga katalogen. Godkända träffar blir kanoniska kundkort och listmedlemmar; spärrade träffar rings aldrig.</p>
            <div className="muted">Policyresultat: {Number(policyCounts.approved)} godkända · {Number(policyCounts.pendingNix)} inväntar NIX · {Number(policyCounts.blocked)} blockerade</div>
            <button className="button button-secondary" disabled={!segments?.length}>Kör segment och synkronisera</button>
          </form></CardContent>
        </Card>
        <Card>
          <CardHeader><h3><Users size={16} /> Dela med team och kampanj</h3></CardHeader>
          <CardContent><form action={setCustomerListSharing} className="form-stack">
            <input type="hidden" name="list_id" value={id} />
            <p className="muted" style={{ marginTop: 0 }}>
              Alla säljare i de valda teamen får listan i ringvyn och ringer prospekten i tur och ordning ur samma kö.
              {listTeamName ? ` Listans eget team, ${listTeamName}, har den alltid.` : ""}
            </p>
            {shareableTeams.length ? <div className="selection-list">{shareableTeams.filter((team) => team.id !== list.team_id).map((team) => {
              const locked = !isAdmin && !ledTeamIds.has(team.id);
              return <label className="check-row" key={team.id}>
                <input type="checkbox" name="team_ids" value={team.id} defaultChecked={sharedTeamIds.has(team.id)} disabled={locked} />
                <span><strong>{team.name}</strong>{team.status !== "active" ? <small>Teamet är pausat. Delningen ligger kvar tills du tar bort den.</small> : locked ? <small>Delad av någon annan</small> : null}</span>
              </label>;
            })}</div> : <p className="muted">Det finns inga team att dela med.</p>}
            <SelectField label="Kampanj (valfritt)" name="campaign_id" defaultValue={list.campaign_id ?? ""}>
              <option value="">Ingen kampanj</option>
              {campaigns?.map((campaign) => {
                const names = campaignTeamNames.get(campaign.id) ?? [];
                return <option key={campaign.id} value={campaign.id}>{campaign.name} — {names.length ? names.join(", ") : "inga team än"}</option>;
              })}
            </SelectField>
            <p className="muted">Med en kampanj får kampanjens team listan, och kampanjens utgående nummer används. Kampanjens team väljs under <Link href="/app/campaigns">Kampanjer</Link>.</p>
            <button className="button button-primary">Spara delning</button>
          </form></CardContent>
        </Card>
        <Card>
          <CardHeader><h3><Users size={16} /> Enskilda säljare</h3></CardHeader>
          <CardContent><p className="muted" style={{ marginTop: 0 }}>Välj en säljare här för att kunna pausa eller begränsa hen på just den här listan. En pausad säljare ringer inte listan, inte heller genom sitt team.</p><form action={setCustomerListSellers} className="form-stack"><input type="hidden" name="list_id" value={id} />
            <div className="selection-list">{availableSellers.map((member) => {
              const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
              return <label className="check-row" key={member.user_id}><input type="checkbox" name="seller_ids" value={member.user_id} defaultChecked={selectedSellers.has(member.user_id)} /><span><strong>{profile?.full_name ?? "Användare"}</strong><small>{roleLabel(member.role)} · {sellerWorkload.get(member.user_id) ?? 0} låsta/återstående prospekt</small></span></label>;
            })}</div>
            <button className="button button-secondary">Synkronisera säljare</button>
          </form>{assignments?.length ? <details className="assignment-settings"><summary>Pausa eller begränsa en säljare</summary><div className="grid">{assignments.map((assignment) => <form action={updateCustomerListSellerAssignment} className="form-section form-stack" key={assignment.user_id}><strong>{sellerNames.get(assignment.user_id) ?? assignment.user_id}</strong><input type="hidden" name="list_id" value={id}/><input type="hidden" name="user_id" value={assignment.user_id}/><input type="hidden" name="timezone" value={list.timezone}/><div className="form-grid"><SelectField label="Status" name="status" defaultValue={assignment.status}><option value="active">Aktiv</option><option value="paused">Pausad – ringer inte listan</option><option value="ended">Avslutad – teamets åtkomst gäller</option></SelectField><input type="hidden" name="weight" value={assignment.weight}/><Field label="Daglig kapacitet" name="daily_capacity" type="number" min="1" defaultValue={assignment.daily_capacity??""}/><Field label="Start" name="starts_at" type="datetime-local" defaultValue={isoToZonedLocalDateTime(assignment.starts_at,list.timezone)}/><Field label="Slut" name="ends_at" type="datetime-local" defaultValue={isoToZonedLocalDateTime(assignment.ends_at,list.timezone)}/></div><button className="button button-secondary button-sm">Spara tilldelning</button></form>)}</div></details> : null}</CardContent>
        </Card>
        <Card>
          <CardHeader><h3>Lägg till prospekt</h3><Link className="button button-ghost button-sm" href={`/app/imports/new?list=${id}`}>Importera fil till listan</Link></CardHeader>
          <CardContent><form action={addCustomersToList} className="form-stack"><input type="hidden" name="list_id" value={id} />
            <CustomerMultiSearchSelect name="customer_ids" label="Prospekt och kunder" />
            <button className="button button-secondary">Lägg till valda</button>
          </form></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <h3>Lägg om avslutade prospekt</h3>
            <Badge>{(requeueCandidates ?? []).reduce((total, row) => total + Number(row.members), 0)}</Badge>
          </CardHeader>
          <CardContent>
            {/* Inget svar, upptaget och telefonsvarare kommer tillbaka av sig själva
                efter sin egen fördröjning. Det här gäller bara de utfall som
                avslutade posten, framför allt "inte intresserad". */}
            <p className="muted" style={{ marginTop: 0 }}>
              Inget svar, upptaget och telefonsvarare läggs om automatiskt efter sin egen tid och syns inte här.
              Spärrade nummer — <code>Ring inte igen</code> och NIX — kan aldrig läggas om.
            </p>
            {!requeueCandidates?.length
              ? <p className="muted">Inga avslutade prospekt att lägga tillbaka ännu.</p>
              : <form action={requeueListMembers} className="form-stack">
                  <input type="hidden" name="list_id" value={id} />
                  {requeueCandidates.map((row) => <label className="check-row" key={row.outcome}>
                    <input type="checkbox" name="outcomes" value={row.outcome ?? ""} defaultChecked={row.outcome === "not_interested"} />
                    {row.label} · {row.members} prospekt
                    <span className="muted"> · senast {formatDate(row.last_completed_at)}</span>
                  </label>)}
                  <SelectField label="Syns i listan igen om" name="delay_minutes" defaultValue="180">
                    <option value="0">Direkt</option>
                    <option value="180">3 timmar</option>
                    <option value="300">5 timmar</option>
                    <option value="1440">24 timmar</option>
                    <option value="10080">7 dagar</option>
                  </SelectField>
                  <button className="button button-secondary" disabled={!mayManage}>Lägg tillbaka i listan</button>
                  {!mayManage ? <p className="muted">Endast teamledare för listans team eller en administratör kan lägga om.</p> : null}
                </form>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><h3>Nytt eller uppdaterat samtalsutfall</h3></CardHeader>
          <CardContent><form action={upsertListDisposition} className="form-stack"><input type="hidden" name="list_id" value={id} /><div className="form-grid"><Field label="Nyckel" name="key" placeholder="offer_sent" required /><Field label="Namn" name="label" placeholder="Offert skickad" required /><SelectField label="Grupp" name="outcome_group" defaultValue="neutral"><option value="positive">Positivt</option><option value="neutral">Neutralt</option><option value="negative">Negativt</option><option value="unreachable">Ej nådd</option><option value="blocked">Spärr</option></SelectField><Field label="Nytt försök efter minuter" name="retry_after_minutes" type="number" min="1" /></div><label className="check-row"><input type="checkbox" name="terminal" /> Avslutar listposten</label><label className="check-row"><input type="checkbox" name="requires_note" /> Kräver anteckning</label><label className="check-row"><input type="checkbox" name="requires_callback" /> Kräver återkomst</label><label className="check-row"><input type="checkbox" name="requires_order" /> Kräver order</label><button className="button button-secondary">Spara samtalsutfall</button></form></CardContent>
        </Card>
      </div> : null}
    </div>
  </>;
}
