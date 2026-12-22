# Open blockers

## 2026-12-22 Importer samtidigt, stora filer och radering

- Väntar på användaren: svenskt nummer med nycklar i Sinch, företagens e-postadresser, kvittensknappen för Resend, frågan till Sinch om det gamla SMS-API:t, avtalsmallen, virusskannern, privat repo och skydd mot läckta lösenord.
- `/api/ready` är 503 bara för att kvitton från Resend inte är bekräftade.

## 2026-12-22 Steg 2 live, och inloggning utan autentiseringsapp

- Mejlmallen för återställt lösenord i Supabase måste visa `{{ .Token }}` med sex siffror. Kan inte läsas härifrån.
- Företagens e-postadresser, ett svenskt Sinch-nummer med nycklar och kvittensknappen för Resend saknas. `/api/ready` är 503 bara av det sista skälet.
- Sinch säljer inte längre det SMS-API som appen använder till nya kunder. Användaren behöver fråga Sinch.

## 2026-12-22 Steg 2: säkerhet, inbjudan, SMS och fart

Före release av steg 2:

- Infört samma dag, se avsnittet ovan.
- Mejlmallen för återställt lösenord i Supabase måste visa koden (`{{ .Token }}`) och koden ska ha sex siffror, annars fungerar varken KF-03 eller hjälpen till den som avbrutit sin inbjudan. Projektets inställningar för inloggning kan inte läsas härifrån; kontrolleras i Supabase, Authentication.
- PR #57 spärrar samtal för företag som har inspelning påslagen. Inget företag i produktionen har det 2026-12-22.

Därutöver:

- Sinch anger i sin dokumentation att det fristående SMS-API:t slutade säljas 2026-04-15 och att nya kunder ska använda Conversation API. Appen använder det gamla. Utan ett befintligt avtal går SMS kanske inte att få igång utan en ny adapter.

## 2026-12-22 Release av steg 1

- Företagen saknar e-postadress på sitt juridiska bolag. Användaren fyller i den under Administration.

## 2026-12-22 Steg 1: felen som stoppar försäljningen

Steg 1 är släppt, se avsnittet ovan.

- LÖST: `SUPABASE_ACCESS_TOKEN` i GitHub är förnyad. `process-outbox` bär nu ett typsnitt på cirka 420 kB och ska deployas av workflowen, inte klistras in för hand.
- Inget av företagen i produktionen har e-postadress på sitt juridiska bolag. Tills den är ifylld får kundmejl ingen svarsadress (KF-14 löser bara att adressen används).

## 2026-12-22 Granskning av alla flöden och e2e-svit

Kräver användaren eller en operatör:

- Produktionens enda nummer är ett amerikanskt Sinch-testnummer utan SMS. Svenskt nummer behövs. `SINCH_PROJECT_ID`, `SINCH_KEY_ID` och `SINCH_KEY_SECRET` saknas bland Vercel-projektets variabler (delade teamvariabler ej kontrollerade).
- `IMPORT_SCANNER_URL` saknas bland samma variabler. Filimport är därför avstängd i produktionen.
- Resend-webhooken är fortfarande inte registrerad. Det är det enda som gör `/api/ready` till 503.
- Den godkända avtalsmallen har platshållare och saknar produktkoppling.
- LÖST 2026-12-22: `SUPABASE_ACCESS_TOKEN` för workflow `deploy-edge-functions` hade gått ut.
- Riktigt samtal, SMS och mejl är inte provat.

PR #57 kräver detta innan den kan tas in:

- `20261117004000_audit_postgis_effective_acl.sql` stannar, eftersom `spatial_ref_sys` ägs av `supabase_admin`. Lokalt går den igenom om `drop extension postgis` körs först. Produktionen har inga geometrikolumner och appen använder inga PostGIS-funktioner.
- Ett tillfälligt fel hos SMS-leverantören gör att SMS:et aldrig skickas igen (`sms_submission_requires_reconciliation`). På `main` skickas det igen.
- KF-19 finns kvar; behörighetsregeln för kunder heter där `access_select_24ff9e0b`.
- Tvåstegskoden krävs bara av administratörer, inte av andra som har slagit på den.

## 2026-10-15 Produktionsrelease verifierad

Efterrelease: Resendwebhook måste registreras av behörigt appkonto via nya knappen och signerat callbackbevis behövs. AutomatiskGitHubEdge-deploy kräver förnyad SUPABASE_ACCESS_TOKEN (run38734397799 fail401, kördesinteomblint); aktuellprocess-outbox26/ingestion18/maintenance22 är manuelltACTIVE. ManagedPostGISACL fortfarande olöst pga supabase_admin-ägarskap, Authleakedpasswordskydd avstängt och6Sinchtransitiva highlarm kvar. Dessa är INTE gröna/fixade. Produkter/mallarärmedvetetinteaktiveringsuppgift; kommande kundavtal behöverfärdigmall.

## 2026-10-15 Auktoriserad produktionsrelease

Kvar: Resendwebhookstatus pending/not_configured tills autentiserad operator registrerar med nya säkra knappen och signerad eventmottagning bevisas. Verktygen har inte behörig Kundexa-appsession eller anslutning till rätt Resendkonto; nycklar ska inte hämtas till chatten. Managed PostGIS-ACL001/009 var NOOP trots migrationssuccess: supabase_admin äger objekten, postgres saknargrantoption. Effektiva anonymaSpatialwrite/extentexecute fortfarande true; kräver provideråtgärd. Authleakedpasswordskydd och SinchFTPberoendelarm kvar. Ingenprodukt skaaktiveras enligtuser.

## 2026-10-15 Systemgranskning och uppföljande rättningar

Drift är inte helt grön: PR55/migrationer/Edge ännu ej driftsatta; ingen staging; båda aktiva Resendintegrationerna saknar registrerad verifierad webhook; godkänd aktiv mall saknar produktkoppling. Live spatial_ref_sys anon/authINSERT tillåtet (001 tar bort), anonyma PostGISdefinerfunktioner (009). Läckta-lösenordsskydd är avstängt. Sex npm high-larm från en och samma FTP-parserbrist i Sinch→PubNub→Nodeproxy-kedjan kvarstår; browserSDK använder inte Nodevägen, leverantörsuppdatering krävs. Inget liveJWT/RLS/Storage/underskriftstest utfört.

## 2026-10-15 Aktuell korrigering: port i Kundexa

Separat server/DocuSeal-installation och tidigare APK403 är inte längre blockerare för vald arkitektur. Före drift återstår identifierad staging, migration/typegen/deploy, riktig JWT/RLS/Storage-verifiering med två tenants, slutlig produkt/avtalstext och egen testmottagare samt verkligt e-post-/säljar-/telefoniprov. BankID är ej implementerat.

## 2026-10-13 Full återanvändning av DocuSeal och byggordning

Användarens uppgivna fullständiga återanvändningsgodkännande ersätter tidigare standardlicens-/paketval som blockerare. Källinventering, dokumenttjänstens drift, integration, slutvillkor och samtliga ofixade oktoberfynd återstår. Återanvändningsmandat gör inte befintliga utskick operativa.

## 2026-10-13 PDF-mallkrav

PDF-placering, fältkoppling och ifylld förhandsgranskning saknas som levererat flöde. Ny specifikation kompletterar oktoberfynden. Drift/licens för DocuSeal måste väljas; liveintegration och BankID-stöd är fortfarande ej verifierade.

## 2026-10-13 Aktuella blockerare

Oktobergranskningen och avtalsplanen är nu kanoniska för fortsättningsarbetet:
`docs/reviews/2026-10-13/` och `docs/CONTRACT_PRODUCTION_PLAN_2026-10-13.md`.

Prioritet: kund-RLS/avtalsstatus/API-status, slutlig produktmall/pris, osparade säljaruppgifter,
fjärrljud och samtalsåterhämtning, OTP/UI/API-policy, outboxlease/databasfel,
leveranswebhookar och acceptansbundna slutdokument. Alla är OPEN tills rättning verifierats.

DocuSeal saknar adapter. BankID är framtida signering och får inte erbjudas som live.
Faktiska slutvillkor, kontrollerade mottagare och providerdrift måste fastställas innan liveaktivering.
Historiska Rinkel-device-krav och gamla mergepåståenden nedan är inte aktuell driftsinstruktion.

Uppdaterad 2026-08-07.

## Löst sedan förra passet

- Dependencyinstallation: `npm ci` fungerar i denna miljö. Det var blockeraren som hindrade
  hela verifieringskedjan, och den var orsaken till att fyra verkliga defekter (FAILURE-0012
  till FAILURE-0016) aldrig hade upptäckts.
- Deno, PGlite och full typkontroll är körbara. `npm run verify` är PASS.
- `types:verify` är PASS, och drift mot det faktiska schemat kontrolleras nu maskinellt.

## P0 release gates som kvarstår

- Applicera samtliga migrationer på separat Kundexa Supabase staging: `NOT RUN`.
- Generera och checka in `src/lib/supabase/database.types.ts` från staging: `NOT RUN`.
  (Typerna är i synk med migrationerna lokalt, men är inte genererade från en riktig instans.)
- Verifiera tvåtenant-RLS/Storage med riktiga JWT-sessioner: `NOT RUN`.
- Verifiera central Rinkel API-nyckel, katalogsynk, device, nummer, dial och fem
  webhookevents: `BLOCKED EXTERNALLY`.
- Verifiera CDR-reparation, recording, transcript och Insights mot verklig plan:
  `BLOCKED EXTERNALLY`.
- Juridik/DPIA/retention, backup/restore, belastningstest och extern penetrationstest:
  `NOT RUN`.

## Miljö

- Node 22.22.2 / npm 10.9.7. Ingen Supabase-staging är ansluten i denna miljö, så allt
  DB-arbete är verifierat mot PGlite.

## 2026-08-08 — efter consistency remediation

Följande är fortfarande externa releasegates, inte lokalt bekräftade kodfel:

- Applicera `202608080001_cross_surface_consistency_remediation.sql` mot separat Supabase staging
  och kör hela migration replay där.
- Kör `npm ci && npm run verify` i normal CI/staging. Den här sandboxens interna npm-mirror gav
  404 för `pdf-lib@1.17.1` och Deno saknas, så full gate är `NOT RUN` för denna patch.
- Bekräfta `RINKEL_API_KEY` i både webbruntime och relevanta worker-runtime environments och kör
  ett verkligt dial/webhook/CDR/recording-reconciliation-test.
- Kör tvåtenant negativa RLS-tester med riktiga JWT-sessioner efter de nya platform read policies.
- En konkret BankID/e-sign-provider är fortfarande inte registrerad; providerabstraktionen finns,
  men leverantör, credentials, callbackkontrakt och juridisk/assurance-konfiguration krävs innan
  BankID kan påstås vara live.

## 2026-08-08 — hosted DB lint gate

- Apply `202608080002_database_lint_runtime_hardening.sql` to the linked Supabase project.
- Regenerate types and rerun `npm run verify` after the migration.
- Rerun `supabase db lint --linked --level error`; application-owned errors should be gone.
- PostGIS-owned lint findings may remain because PostGIS is installed in `public`; do not edit extension-owned functions merely to silence plpgsql_check.

## 2026-08-08 — platform auth follow-up

- Deploy the tenant-independent platform auth patch and verify with a real `platform_owner` session that has no usable `active_tenant_id`: `/app/platform` and `/app/platform/telephony` must open.
- Verify negative paths with real sessions: tenant-only user -> no platform access; `platform_support` -> restricted landing/no Rinkel writes; `platform_auditor` -> read-only platform administration/no Rinkel writes.
- This sandbox could not run `npm ci` because its internal mirror returns 404 for `pdf-lib@1.17.1`; full `npm run verify` for this auth-only patch remains to be rerun in the normal project environment.
- Read-only Supabase MCP verification was attempted but the connector denied permission, so live platform membership state was not inspected here.

## 2026-08-10 — Rinkel device live gate

- Apply `202608100001_rinkel_device_inventory_mapping_hardening.sql` to the linked project and regenerate
  generated types before final delivery verification.
- Run the central Rinkel directory sync against the real account and confirm at least one active
  `platform_rinkel_devices` row exists for the provider user intended for the seller.
- If Rinkel's real `GET /users/:id` response for this account still exposes no usable device id, the code now
  fails closed with an explicit device-inventory diagnostic; provider/account capability must then be resolved
  with Rinkel rather than fabricating a device id.
- Full `npm run verify` and PGlite SQL replay remain NOT RUN in this sandbox because the internal npm mirror
  does not provide the required project dependencies. Rinkel runtime contract tests and static verifier are PASS.

## 2026-08-14 — externa åtgärder efter driftreconciliation

Se `docs/PRODUCTION_READINESS.md` för fullständig formulering och verifieringssteg.

- `kundexa.se` svarar `308 → https://www.kundexa.se/`. Primär domän måste bytas i Vercels
  domäninställningar; MCP-integrationen exponerar inga domän- eller env-verktyg.
- `NEXT_PUBLIC_APP_URL`, `APP_URL` och `RINKEL_WEBHOOK_PUBLIC_BASE_URL` går inte att läsa
  härifrån. Om något av dem fortfarande är `https://app.kundexa.se` pekar varje utskickad
  signeringslänk på en domän som inte finns i DNS. Måste sättas till `https://kundexa.se`.
- Live dial/CDR/recording mot Rinkel och skarpt Resend-utskick kräver testnummer respektive
  testmottagare och är fortsatt `NOT RUN`.
- Rinkel-kontot har ingen device: leverantörens payload för `hekmat.h@gridex.se` har
  `"deviceId": null`, `platform_rinkel_devices` är tom och `platform_rinkel_capabilities` visar
  `dial=false`, `dial_endpoint_reachable=false`, `webhooks=false` trots `api_access=true`.
  `POST /dial` kräver `deviceId`, så dialern kan inte ringa förrän en device är provisionerad och
  abonnemanget bekräftat täcka dial och webhooks. Koden failar korrekt stängt.
- De fem webhookarna är registrerade mot `https://kundexa.se/...`, men alla fem har
  `last_error_code='RINKEL_INVALID_REQUEST'` och `test_received_at=null`. Eftersom apex i dag
  308-redirectar till `www` möter varje leverans en redirect innan den når appen.

## 2026-09-07 — efter Rinkel-devicefixen

Löst i kod och applicerat på det länkade produktionsprojektet (`202609070001`):

- Tilldelning blockeras inte längre av en device som leverantören inte registrerat.
- Nummertilldelning till bolag, team eller enskild säljare är ett steg.
- Säljarmappning, telefoniaktivering och caller-ID-standard sker i samma transaktion.

Kvarstående, och det är den enda saken som hindrar ett riktigt utgående samtal:

- **Rinkel-kontot har ingen registrerad device.** `platform_rinkel_users.external_device_id`
  är `null` för `hekmat.h@gridex.se` och `platform_rinkel_devices` är tom. Rinkel har inget
  device-endpoint, så Kundexa kan inte skapa en device — den uppstår när användaren loggar in i
  Rinkels webbtelefon eller mobilapp. Åtgärd: logga in som den användaren i Rinkel, kör därefter
  `Synkronisera katalog` i `/app/platform/telephony` och kontrollera att användaren visas som
  "ringklar". Ingen omtilldelning behövs — mappningen plockar upp enheten automatiskt.
- Verifiera först därefter: riktigt dial, `callStart`/`callEnd`, CDR-reparation och recording.
  `callStart` och `callInsights` har fortfarande `test_received_at=null`; `incomingCall`,
  `outgoingCall` och `callEnd` har däremot tagits emot med HTTP 200, så webhookvägen in i appen
  fungerar numera (motsäger den äldre noteringen om apex-redirecten ovan).

## ~~Rinkel-nyckeln i Supabase Edge Functions~~ — LÖST 2026-09-14

`platform_rinkel_jobs`: 244 jobb klara, **2 av 2 `rinkel.reconcile_call` i
dead_letter** med "Rinkel API-nyckeln nekades" (10 försök vardera, senast
2026-09-11 19:12).

`reconcile_call` och `enrich_call` är de enda två ställen i
`rinkel-platform-worker` som anropar Rinkels REST-API. `enrich_call` har aldrig
körts. Allt annat som fungerar — uppringning från Vercel, samtalslivscykeln via
`apply_rinkel_call_event` — är antingen Vercel-sidan eller rent databasarbete.

Slutsats: `RINKEL_API_KEY` som **Supabase Edge Function-secret** är fel, utgången
eller saknar CDR-behörighet. Den är en annan inställning än `RINKEL_API_KEY` i
Vercel, som bevisligen fungerar (samtal har kopplats).

Följd: `provider_call_id` är NULL på samtliga samtal; CDR-avstämning,
inspelningar och transkribering kan inte hämtas.

**Inte** en följd: avtalsgrundande samtal. `answered_at` sätts även av
webhook-vägen (`apply_rinkel_call_event`), inte bara av avstämningen. Inget
besvarat samtal finns ännu i produktion, så det är oprövat men inte blockerat.

Syns för superowner på `/app/platform/telephony` (dead letter-räknare och
felade jobb). En auth-vägran retryas dock 10 gånger innan den dead-letteras —
`classifyJobError` har ingen gren för 401/403.


### Lösningen och vad den bevisade (2026-09-14)

Nyckeln var **fel värde**, inte fel namn: felet "Rinkel API-nyckeln nekades" mappar
i klienten bara mot HTTP 401, och en saknad nyckel hade gett `rinkel_api_key_missing`
i stället. Ägaren satte rätt värde i Edge Function-hemligheten `RINKEL_API_KEY`.

Verifierat genom att köa om båda `rinkel.reconcile_call`-jobben i produktionen:
**båda klara på första försöket.** Avstämningen skrev verklig CDR-data — samtalet
2026-08-18 fick sin längd korrigerad från 18 till 20 sekunder, vilket bevisar att
Rinkels API svarade med riktigt innehåll.

Produktionen är nu ren: 0 dead letter, 0 failed, 0 outbox-jobb kvar, 8/8 workers
healthy.

**Kvar, oprövat:** `provider_call_id`, `started_at` och `answered_at` är fortfarande
null på alla tre samtal. Funktionen `reconcile_rinkel_call_from_cdr` sätter dem, och
skrivvägen kördes bevisligen (längden ändrades), så den troligaste läsningen är att
Rinkels CDR rapporterar att inget av samtalen besvarades — ett är `unanswered`, ett
`failed`, och det tredje är ett 20-sekunders "completed" som kan ha varit ringsignal
hela vägen. **Det är inte bevisat.**

Det avgör om avtal kan skapas från samtal: `is_contract_call_eligible` kräver
`answered_at is not null`. Testet som avgör saken är ett enda riktigt besvarat
samtal — ring, svara, lägg på, och se om `answered_at` fylls i.

- ~~2026-09-24: RLS-delen av migration 202609240002 är inte applicerad i prod~~. LÖST 2026-09-23 21:10
  UTC (`imports_land_once_read_only_policies`) efter att PR #47 var deployad.

## 2026-09-24 — efter systemgenomgången

- **Merge krävs.** Grenen `claude/charming-mendel-tsfomg` har webb- och Edge-koden för
  FAILURE-0101…0136. Databasen är redan uppdaterad. Tills grenen är mergad:
  - kopplar den gamla webhooken fortfarande alla samtal (0102);
  - avgörs A-numret av sessionen (0103);
  - ger standardkanalen fel (0118).
- **Svenskt nummer med röst och SMS saknas.** Gridex har bara `+12085810392` (US, trial, bara röst), och
  `outbound_sms=false`. SMS-utskick och SMS-svar är därför oprövade.
- **Inbjudna användare har inte loggat in.** Teamledare och säljare står som `invited`, så delade listor,
  kampanjteam och dagsgräns kan inte provas som säljare.
- **Ingen produkt finns.** Mallen "Gridex hemsida · Mina sidor" måste kopplas till en produkt innan ett
  avtal kan skapas (ADR-0019).
- Leaked password protection är avstängd i Supabase Auth (rådgivaren varnar).


## 2026-10-15 — Implementation av plan 53

Ingen DocuSeal-server/domän/konfiguration vald. Användaren har valt installationsförberedelse. Full källpinnad containerbuild blockerad av APK HTTP403 via korrekt proxy/CA; Rails-boot NOT RUN. Verkliga slutvillkor/produkt/testmottagare saknas. Riktiga JWT/Storage/provider- och samtalsprov NOT RUN. Stagingmigration/typregenerering återstår. Gamla canonical-dokument utan verifierade låsta partsnapshots får inte användas för nya bevis utan separat granskning.
