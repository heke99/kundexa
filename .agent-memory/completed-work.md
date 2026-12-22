# Completed work

## 2026-12-22 Importer samtidigt, stora filer och radering

Importer samtidigt, stora filer, återställning av kontaktpersoner och radering enligt GDPR är rättade, provade i webbläsaren (`e2e/flows/20-stora-importer.spec.ts`) och i produktion.

## 2026-12-22 Steg 3 och 4 live

Steg 3 och 4 är i produktion. Alla 23 fel från granskningen är rättade eller utgår, och proven körs automatiskt.

## 2026-12-22 Steg 3: de nio kända felen är rättade

Steg 3: alla nio kända fel, valbara säljdagar, avregistrering från reklammejl, hemligheter ur adressen och stängda hjälpfunktioner.

## 2026-12-22 Steg 2 live, och inloggning utan autentiseringsapp

Steg 2 är i produktion: databas, webb och Edge-funktioner. Autentiseringsappen är borttagen och plattformssidorna har en egen layout.

## 2026-12-22 Steg 2: säkerhet, inbjudan, SMS och fart

Steg 2 i planen är klart på grenen: PR #57 med rättningar, repots migrationer lika produktionens, och nio kända fel. E2e-sviten prövar nu även webhookarnas egen uppkoppling, att en webhook in i ett internt nät nekas, oklara svar från SMS-leverantören och en avbruten inbjudan.

## 2026-12-22 Release av steg 1

Databasändringen, webben och Edge-funktionerna för steg 1 är i produktion och kontrollerade.

## 2026-12-22 Steg 1: felen som stoppar försäljningen

Steg 1 i planen är klart på grenen: sex kända fel och två nyfunna. Den spärrade ringknappen ser nu spärrad ut. Proven för felen är omskrivna till vanliga prov, och enhetsprov finns för underskrift, tyst tid, PDF-fält och bevis-PDF.

## 2026-12-22 Granskning av alla flöden och e2e-svit

Lagt till `e2e/` med 20 flödesfiler, lokal databas, leverantörsstubbe, arbetarkörning, handledning och sammanfattning i klartext. Skript: `test:e2e:db`, `test:e2e:build`, `test:e2e`. Alla flöden granskade. Ingen applikationskod ändrad. Därefter provkördes PR #57 och en plan för alla kända fel togs fram.

## 2026-10-15 Produktionsrelease verifierad

Produktionsrelease40e0c55 klar,webREADY ochDB/Edgeverifierade. Canonicaloriginförfalskning tätad, historiskremote004ejinstallerad, livelegacytabellbevaradavstängdmedexaktschemaparity. NyoperatorstyrdResendwebhookregistrering live. Produktaktiveringutesluten enligtuser. Aktuellaåterståendeåtkomst-/provider-/säkerhetsblockerare dokumenterade utan grönaöverdrifter.

## 2026-10-15 Auktoriserad produktionsrelease

SkarpDBrollout utförd enligt docs/releases/2026-10-15-native-production.json utanremote004. Canonicalartifactorigin säkerhetsfix010; originalsnapshot+hash verifieras, uploadpoisoning avvisas. Legacyparity011 bevarar schema/historik men blockerarnya länkar. Exaktpublictypes regenererade frånKundexa. Process-outbox26, ingestion18, maintenance22 deployade. Nya behöriga webhookregistreringsknappen+runtimeprotokolltest+native-only SQLtestprofil färdiga.

## 2026-10-15 Systemgranskning och uppföljande rättningar

Ny granskningsomgång: human signer/companyrecipient separerade; atomisk/idempotent cancellation007; credentialscope binding för email008; workerbudgetfix; strängare per-tenantwebhook/digest/inflightsigningreadiness; mobilen ritar rätt efterresize; anteckningar låses underasyncsave; separat PDFoccurrence edit; Next16.4.1+kompatibla säkerhetspatchar. Driftinspektion read-only, avtal@kundexa.se bekräftad i DB. Ingen release eller kundpost.

## 2026-10-15 Aktuell korrigering: port i Kundexa

Portad utvald DocuSeal-kod med proveniens och licenser; signature_pad pinnad; faktisk PDF-signaturbild + deterministiskt kvitto/audit; tokenbunden publik vy/preview/submit; lokal cronåterhämtning; separat service borttagen; tidigare plan53-säkerhets-,PDF-,outbox-,säljar- och telefonirättningar bevarade.

## 2026-09-24 samtalsarbetsyta
- `LiveCustomerCard` + `saveCallCustomer`/`loadCallCustomer` (`src/app/actions/call-workspace.ts`).
- `OutcomePicker`/`CallbackTimeField` och `src/lib/dialer/outcomes.ts` (gruppering, tangenter, snabbval) med test i `test:api`.
- Ringlistan: efterarbete överst, avtal i ny flik med paus. Kundkortssidan: ett kort mindre, SMS/E-post i sidhuvudet.


## 2026-07-30 central Rinkel-cutover

- Ersatte tenantägda Rinkel-credentials med en central plattformsintegration och en server-side miljönyckel.
- Lade centralt användar-/nummerinventarium, historiserade tenantallokeringar, nummergrants, säljar­mappningar, capabilities, webhookstatus, konfliktkö, event och jobb.
- Backfillar entydig legacydata, flaggar multi-tenantanspråk och nollställer/inaktiverar gamla Rinkel-credentials utan permanent fallback.
- Lade plattformsvy för test, synk, webhookar, allokering/flytt/återkallning, konflikter och nödstopp.
- Bytte dial, status, webhook, recording, transcription och workers till central väg och lade `rinkel-platform-worker`.
- Verifierade 38 migrationer samt realistisk tvåtenantisolering, atomisk reservation, idempotens och oföränderlig historik.

## 2026-07-30 Rinkel-telefoni

- Implementerade tenantägd Rinkel-anslutning, krypterad API-nyckel, katalogsynk och atomisk säljar-/enhets-/nummermappning.
- Ersatte den exekverbara 46elks/WebRTC-voicevägen med server-side Rinkel `/dial`; 46elks kvarstår endast för SMS.
- Återanvände kanoniska `calls`, listclaims, callbacks och efterarbete; lade till providerförsök, webhookhändelser, inspelningar, transkript, Insights och konfliktspår.
- Gjorde automatisk dialer beroende av friska webhookar både i UI och databas, med en aktiv säljare/enhet åt gången.
- Implementerade idempotenta webhookar, eventordning, okända `/dial`-utfall, reconciliation och faktisk retention av privata/providerägda ljudobjekt.
- Skärpte RLS och kolumnprivilegier för providerdata samt dead-letterade gamla voice-jobb utan provideranrop.
- Lade Rinkel-enhetstest, statiska regressioner och exekverade SQL-runtimeflöden.

## Verifierat 2026-07-30

- `npm run verify`: PASS under Node 24.14.0/npm 11.9.0.
- SQL-resultat: 37 migrationer, 157 publika tabeller, 270 publika funktioner och 292 RLS-policies.
- Rinkel-runtime: mappning, webhookhälsogrind, atomisk reservation, idempotent replay, providerfinalisering, samtidighetslås och upplåsning.

## 2026-07-25 hardening

- Reproducerade och rättade FK-felet vid teamuppdelning av plattformsallokerade listmedlemmar.
- Bevarade allokeringspostens `tenant_id` och lineage vid återkallning.
- Relänkade allokeringspost till faktiskt skapad teamlistmedlem före borttagning av källmedlem.
- Låste tenantparametrerade `SECURITY DEFINER`-katalogfunktioner till `service_role`.
- Skapade guarded authenticated wrappers och explicit tenantvaliderade servicewrappers för segmentrefresh och kampanjmaterialisering.
- Lade negativa tvåtenant- och privilege-regressionstest i SQL-verifieringen.
- Rättade discovery-API från ogiltigt `enrichment:write` till `directory:refresh`.
- Lade statisk regressionkontroll för scope-kontraktet.
- Etablerade `.agent-memory`, `AGENTS.md` och Cursor-regler.

## Verifierat

- `npm run verify`: PASS 2026-07-25.
- Inkluderar Edge/Deno check, statiska invarianter, importparserstest, 32 migrationer och runtime-RPC-flöden, TypeScript samt Next.js 16.2.10 produktionsbuild.
- SQL-resultat: 145 publika tabeller, 246 publika funktioner och 273 RLS-policies.
- Ren zip-leverans skapad och integritetstestad utan `node_modules`, `.next` eller `.env.local`.

## 2026-07-30 Rinkel-statuskorrigering

- Rättade dialerns statusendpoint så att säljare kan läsa säker, tenantbegränsad integrationsstatus utan att få credentials eller bred tabellåtkomst.
- Lade explicit felhantering för databas-/migrationsfel i stället för att visa dem som ”Rinkel är inte anslutet”.
- Rättade klientstatusen så att endast `configured === false` visas som en verkligt saknad Rinkel-anslutning.

## 2026-08-02 Rinkel lifecycle/CDR-härdning

- Separat kanonisk `provider_status`, `provider_outcome` och CRM-disposition.
- Okända välformaterade Rinkel-cause-värden bevaras rått och mappas defensivt till `unknown`.
- Inkommande kund-/kontaktmatchning sker enbart inom tenant som äger mottagande nummer och endast vid entydig träff.
- `callEnd` skapar idempotent inspelningsreferens och köar CDR/enrichment.
- `rinkel-platform-worker` hämtar och applicerar CDR; flera kandidater blir konflikt, aldrig gissning.
- Framåtriktad migration: `202608020001_rinkel_lifecycle_reconciliation_hardening.sql`.
- Statisk verifiering och kontraktsenhetstest: PASS. Rinkel fallback-enhetstest: PASS 8/8.

## 2026-08-07 — Konsistensgenomgång och verifierad byggkedja

- `202608070001_import_execution_key_atomicity.sql`: `process_import_run` sätter själv
  `execution_idempotency_key` (FAILURE-0012).
- `202608070002_rate_limit_counter_retention.sql`: `prune_rate_limit_counters` + index,
  anropad från maintenance-workern (FAILURE-0013).
- `202608070003_recency_listing_indexes.sql`: `updated_at desc`-index för kunder, avtal och
  kampanjkandidater (FAILURE-0014).
- `src/lib/postgrest-filter.ts` + `npm run test:api`: sanering av söktermer (FAILURE-0016).
- `src/lib/supabase/proxy.ts`: `private, no-store` och `Vary` på autentiserade ytor.
- `src/hooks/use-call-realtime.ts` och `src/components/app-shell/realtime-refresh.tsx`:
  begränsad polling och refresh (FAILURE-0015).
- `scripts/verify-sql.mjs`: rate limit-täckning, driftkontroll av genererade typer, och två
  fixturer som testade fel kodväg.
- `npm run verify` PASS i sin helhet för första gången.


## 2026-08-08 — cross-surface consistency remediation

- Stängde platform-support service-role read bypass med capability-check och RLS-baserade reads.
- Ersatte Auth-listningens 20k-tak med paginerad lookup/direkt lookup för relevanta IDs.
- Gjorde Rinkel runtime key till explicit readiness-invariant före dial reservation.
- Gjorde customer API-idempotency concurrency-safe med atomisk reservation.
- Gjorde product + initial price transaktionellt fail-closed.
- Gjorde compliance-block projection och befintlig-data-backfill canonical/atomisk.
- Flyttade Resend delivery projections till den befintliga atomiska RPC-signaturen och reparerade replay.
- Synkade contract expiry timezone och seller identity mellan email/SMS/API.
- Lade database readiness endpoint.
- Lade 46elks SMS submit-reconciliation och lokal message-id-korrelation för delivery callback.
- Lade dedikerade remediation-regressionstester i standard `npm test`-kedjan.

## 2026-08-08 — DB lint runtime hardening

- Added forward-only `202608080002_database_lint_runtime_hardening.sql`.
- Fixed hosted pgcrypto resolution for affected SECURITY DEFINER functions.
- Fixed freshness enum typing in `fail_enrichment_job`.
- Fixed bigint/uuid mismatch in `apply_import_row_normalization`.
- Added regression assertions for all three invariants.

## 2026-08-08 — platform control-plane auth remediation

- Decoupled platform owner/admin/auditor/support identity from tenant workspace state.
- Routed `/app/platform/*` through an independent platform shell before tenant context resolution.
- Fixed `/app/platform/telephony` and platform Rinkel actions to use the canonical platform context.
- Made tenant switching reachable from a platform-only shell while preserving RPC authorization.
- Added a non-sensitive restricted landing for support to avoid redirect loops.
- Corrected bootstrap guidance and removed its arbitrary Auth-user pagination ceiling.
- Expanded regression and general verification gates to lock the architecture in place.

## 2026-08-10 — Rinkel device mapping remediation

- Added provider user-detail hydration for device discovery and compatibility parsing for common casing variants.
- Made incomplete Rinkel device inventory non-destructive so a summary response cannot erase known devices.
- Added central sync metadata and platform/tenant diagnostics for device completeness and provider detail failures.
- Blocked platform allocation of a Rinkel user with no synchronized active device.
- Added deterministic repair/auto-selection when exactly one active device exists; ambiguous multi-device users remain explicit.
- Added SQL/runtime regression coverage for device-less allocation rejection and tenant projection diagnostics.

## 2026-09-07 — Rinkel outbound activation

- Backfilled production drift `20260814124751_rinkel_seller_number_assignment_without_device` verbatim.
- Added `202609070001_rinkel_one_click_number_assignment.sql`: `rinkel_effective_provider_device`,
  live device resolution in `rinkel_reserve_platform_outbound_call_v2` and
  `telephony_status_for_current_user`, `rinkel_link_seller_to_provider_user`,
  `assign_platform_rinkel_number` (tenant/team/user scope), `assign_platform_rinkel_number_to_teams`
  delegating to it, `get_tenant_rinkel_resources` using the same resolution, and repair of stale
  `selected_device_id` plus the denormalized `dial_configured` capability.
- Applied to the linked Supabase project and regenerated `database.types.ts` from it.
- App: single `PlatformNumberAssignmentForm` replaces the team-only form; `assignPlatformPhoneNumber`
  server action; seller mapping form no longer requires a device; dialer, calls API and telephony
  status now report `PROVIDER_DEVICE_MISSING` with the actual remedy.
- Provider client: device staleness keyed on a successful detail fetch; `external_device_id` follows
  provider truth including removal; sync messaging describes the real provider state.
- Tests: new runtime block in `verify-sql.mjs`, updated Deno unit test, updated `verify.mjs` and
  `remediation-regression-tests.mjs` assertions.

## 2026-09-22 — Avtal under produkt

- Migration `202609220003_contract_belongs_to_product.sql` (produktion + PGlite), RPC
  `create_product_contract_template_version`, trigger `contracts_enforce_product_template`.
- Negativa test i `verify-sql.mjs`: andra avtal på samma produkt, tenant B:s produkt,
  säljare som författare, fel produkt/mall-kombination, produkt utan sitt avtal. Triggern
  prövad genom borttagning.
- UI: produktval i "Nytt avtal", produktkolumn/"Lägg till avtal" på Produkter, produktval och
  fältknappar (`TemplateFieldButtons`) i mallformulären.
- Behörighetsglapp stängda: säljare → nytt avtal, PDF-uppladdning, ny produkt, nytt avtal på mallsidan.
- 2026-09-23: ICE matchas mot uppringningsförsöket via säljare + nummer (migration 202609230002, prod).
- 2026-09-23: PR A samtalsutfall/auto-dialer (migration 202609230003, prod).
- 2026-09-23: PR B avtalssvar till säljaren (migration 202609230004, prod).
- 2026-09-23: PR C enklare säljar-UI (inga schemaändringar).
- 2026-09-23: PR D UI-regressioner (#45).
- 2026-09-24: PR E dela listor med team/kampanj och nummer med team (migration 202609240001, prod).
- 2026-09-24: PR F importfixar (migration 202609240002; funktioner/index i prod, RLS efter merge).

## 2026-09-24 — Systemgenomgång och åtgärder (FAILURE-0101…0136)

- **PR 1 (`8c10ec2`):**
  - Avtal från produkt: `202609240003`, deferred constraint trigger, `contract_manager` i v1.
  - Samtalsgrinden stänger vid fel: `202609240004`, `sinchSvamlFor` med ICE-beslut, CLI från
    reservationen.
  - Dokumentnedladdning via RLS.
  - Rollback stannar i sin tenant, och sidotabellerna blir SELECT-only (`202609240005`).
- **PR 2 (`e3b43a3`):** `202609240006`.
  - `list_team_access` och `can_work_customer_list`: dagsgräns, paus och rollfilter.
  - `set_campaign_teams` och kampanjsidans teamval.
  - `requeue` med verkliga compliance-värden.
  - Återkomster och `calls.team_id` via `list_team_for_seller`, egen `in_progress`-återkomst först.
  - Autodialern släpper prospektet vid stopp; kundkortslänken döljs under samtal.
  - Felkoder mappade till svenska meddelanden.
  - `maintenance-worker` med isolerade steg, schemalagd `*/5`.
- **PR 3 (`18e70e3`):** `202609240007`.
  - Kanaler räknas ut per företag (`contractAcceptanceModes`); koden står i e-posten.
  - Ett oklart SMS-svar blir en händelse.
  - `issuerLegalName` i kundtexter; monoton SMS-status.
  - Acceptsidan hanterar SMS-svar och avstängd webbacceptans.
  - Resend: testet stänger inte av e-post, och webhooken slår upp utan tenantfilter.
  - `maxOutputLength` för .docx.
- **PR 4 (`aadd888`):**
  - Kundkort med separata fält för org.nr och personnummer, alla livscykelstatusar, spärr kvar.
  - Kund-API:t normaliserar org.nr.
  - Etiketter för roller, händelser och källsamtal.
  - Snabbvyn "Ej skickade".
- **PR 5 (`0eff035`):** `202609240008`.
  - Backoffice får mappa om.
  - `create_only` och `review_conflicts` följs.
  - En godkänd NIX-kontroll släpper platsen.
  - `claim_parsehub_runs` tar bara `queued`; död funktion borttagen.
  - ParseHub: avkapning ger fel, återupptagning, kundtyp från profilen, "Senaste körningar".
  - Plattformsimporten felar vid avkapning; filfel lagras och filen tas bort.
  - CI kör `test:contract-templates`.
- **PR 5b (`1f328a4`):** `202609240009` (upptaget), `202609240010` (besvarat stannar besvarat),
  tokenförnyelse behåller sessionen.
- **Produktion:**
  - `202609240003`–`0010` applicerade, samt den saknade `202609170010`.
  - RLS-delen av `202609240002` applicerad.
  - 40 repoversioner registrerade (128/128).
  - Funktioner, policyer och triggrar avstämda mot PGlite.

## 2026-10-13 Granskningar och plan sparade

Två oktobergranskningar sparade i `docs/reviews/2026-10-13/`.
`docs/CONTRACT_PRODUCTION_PLAN_2026-10-13.md` beskriver sju genomförandesteg och godkännandekriterier.
Projektets minne pekar på denna baslinje och skiljer föreslagen arkitektur från levererade rättningar.
Runtime och produktionsdata är oförändrade.

## 2026-10-13 PDF-krav dokumenterat

Sparat användarens PDF-fält/kundkortsresa i docs/PDF_FIELD_TEMPLATES_AND_DOCUSEAL.md och länkat från genomförandeplanen. Genomförandesteg, snapshot/versioner, säljarbehörighet, DocuSeal-förifyllning och framtida BankID beskrivna. Ingen produktionsrättning genomförd.

## 2026-10-13 Publicering slutförd

Rapporter, avtalsplan, PDF-fältspecifikation och projektminne är publicerade i [PR #53](https://github.com/heke99/kundexa/pull/53). PR är öppen och inte mergad. Publicerat git-träd matchade exakt det lokala dokumentationsträdet (12 ändrade filer). Vanlig git-push saknade terminalautentisering; GitHub-anslutningen användes med användarens uttryckliga mandat. Ingen produktionsdeploy gjordes.

## 2026-10-13 Full återanvändning av DocuSeal och byggordning

Tillagt docs/KUNDEXA_BUILD_WITH_DOCUSEAL.md och uppdaterat PDF-/avtalsplan med användarens uppgivna fullständiga återanvändningsgodkännande. Rekommenderad gräns och sex konkreta leveranser dokumenterade. Ingen runtimeimplementation.


## 2026-10-15 — Implementation av plan 53

Plan53 kodimplementation och installationspaket förberett. Auth/RLS, säljarens sparordning/inline avtal, PDF-mallredigering/fältkoppling/kompletteringar/preview, gemensam leveranspolicy/OTP/idempotens, leases/replay/bevis, Sinch-ljud/enheter/start och DocuSeal-adapter/orchestration/audit implementerade. Se full avgränsning i docs/IMPLEMENTATION_PLAN_53_2026-10-15.md. Ingen liveinstallation eller produktionsdatamutation.

Publicerad som utkast [PR #55](https://github.com/heke99/kundexa/pull/55), kodcommit `a1b8840`. Lokal slutverifiering och slutligt typkontrollerat produktionsbygge PASS. Huvudgren och produktion oförändrade.
