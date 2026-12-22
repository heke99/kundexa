# Verification matrix

## 2026-12-22 Importer samtidigt, stora filer och radering

| Kontroll | Resultat |
|---|---|
| Fyra filer med samma 50 nya kunder i samma ögonblick | Före: 51 kunder. Efter: 50 |
| Två filer i omvänd ordning i samma ögonblick | Före: en misslyckades. Efter: båda klara |
| 4 500 fulla rader genom API:t som inloggad ägare | 15,8 s |
| 2 000 rader in och tillbaka i webbläsaren | 4 000 ändringar återställda, 0 överhoppade |
| Ny och gammal katalogdel på samma 140 rader | 2 582 rader identiska |
| Sex samtidiga försök att skapa samma företag | Ett företag, inga fel |
| Radering av importerad och uppringd kund i webbläsaren | PASS. Före: databasen nekade |
| Hash och funktioner i produktionen mot repot | Lika: båda hasharna, 13 funktioner och alla 487 främmande nycklar |
| Hela e2e-sviten lokalt | 184 av 184. Det nya provet väntade först på fel sorts ruta, rättades och kördes om för sig |
| Hela e2e-sviten på GitHub | 184 PASS (körning 51166929164) |
| `npm test`, `tsc`, `typecheck:edge`, `verify-sql.mjs`, `verify.mjs`, bygge | PASS |
| Import i produktionen | NOT RUN: kräver en inloggad person och en riktig fil |
| Automatisk import från ParseHub mot den riktiga tjänsten | NOT RUN: inget konto anslutet |
| Riktigt samtal, SMS, mejl och underskrift | NOT RUN: kräver svenskt nummer och operatör |

## 2026-12-22 Steg 3 och 4 live

| Kontroll | Resultat |
|---|---|
| Hash av de tre migrationerna i produktionen mot repots filer | Lika |
| Sex avtal på samma produkt i samma ögonblick | Före: ett lyckades, fem dödlägen. Efter: 6 av 6, och 12 av 12 |
| Sex kvitton för samma mejl i samma ögonblick | Före: ett lyckades. Efter: 6 av 6 |
| Inloggade medlemmar i produktionen läser bara sitt eget företags kunder | PASS |
| `/login`, `/avregistrera/[id]`, `/api/health` och okänt id i produktionen | 200, 200, 200 och 404 |
| Edge-funktioner efter bytet | 200 på alla anrop |
| Hela e2e-sviten lokalt mot databas byggd från noll | 182 PASS (181 i den hela körningen, det sista efter rättad förväntan i provet) |
| Hela e2e-sviten på GitHub | 182 PASS på en ren maskin |
| `npm test`, `tsc`, `typecheck:edge`, `verify-sql.mjs`, `verify.mjs` | PASS |
| Inloggning i webbläsare i produktionen | NOT RUN: kräver användarens lösenord |
| Riktigt samtal, SMS, mejl och underskrift | NOT RUN: kräver svenskt nummer och operatör |

## 2026-12-22 Steg 3: de nio kända felen är rättade

| Kontroll | Resultat |
|---|---|
| `scripts/audit-access-regressions.mjs`, med två företag | PASS |
| Hela e2e-sviten mot lokal databas | 180 PASS, inga kända fel kvar |
| `npm test`, `tsc`, `typecheck:edge`, bygge, `verify.mjs`, `verify-sql.mjs` | PASS |
| Riktigt samtal, SMS, mejl och underskrift | NOT RUN: kräver svenskt nummer och operatör |

## 2026-12-22 Steg 2 live, och inloggning utan autentiseringsapp

| Kontroll | Resultat |
|---|---|
| Hash av varje körd migration mot repots fil | 26 av 26 lika |
| Schema i produktionen mot den testade databasen efter steg 2 | Lika i innebörd: kolumner, villkor och rättigheter identiska, fem dubbla unika index saknas |
| `npm test` (39 delar), `tsc`, `typecheck:edge`, bygge, `verify.mjs`, `verify-sql.mjs` | PASS |
| Hela e2e-sviten mot lokal databas byggd från repot | 169 PASS, nio kända fel, inget nytt |
| Plattformskonto utan företag loggar in | Före rättningen vit sida 5 av 5, efter 7 av 7 rätt |
| Produktionens databas som administratör med bara lösenord | Ingen kod krävs, det egna företaget nås |
| Edge-funktioner i produktionen | Nya versioner, 200 på alla anrop |
| Inloggning i webbläsare i produktionen | NOT RUN: kräver användarens lösenord |
| Riktigt samtal, SMS, mejl och underskrift | NOT RUN: kräver svenskt nummer och operatör |

## 2026-12-22 Steg 2: säkerhet, inbjudan, SMS och fart

| Kontroll | Resultat |
|---|---|
| E2e från noll, databas uppgraderad från produktionens schema | 170 PASS, 9 kända fel, 0 nya, 0 ej körda, 12 min |
| `npm run verify` och `typecheck` | PASS (Node 22.24.0), delarna körda var för sig |
| Databas från repot jämförd med uppgraderad från produktionens schema | Identiska, 5 443 rader |
| `drop extension postgis` som `postgres` när `supabase_admin` äger tillägget | PASS på Supabases lokala avbild |
| `verify-sql` och `audit-access-regressions`, med och utan `KUNDEXA_NATIVE_ONLY_MIGRATIONS=1` | PASS |
| KF-19 med 10 000 kunder | Säljarens fråga 10,5 s före, 0,09 s efter; ägarens 0,01 s. Lokal databas, med tvåstegsregeln påslagen |
| Produktion | Endast läsning. Inget infört |
| Riktigt samtal, SMS, mejl och underskrift | NOT RUN: kräver svenskt nummer och operatör |
| Mejlmall och kodlängd för återställt lösenord i produktionen | NOT RUN: kan inte läsas härifrån |

## 2026-12-22 Release av steg 1

| Kontroll | Resultat |
|---|---|
| Produktionens databas efter ändringen | PASS: sökvägen är satt, `gen_random_bytes` hittas, ägare, behörigheter och funktionskropp oförändrade |
| GitHub `verify` på `4fbcd10` | PASS |
| Vercel produktion | READY, `/api/health` 200, startsidan och inloggningen 200 |
| `/api/ready` | 503, enda orsak `emailWebhookVerified`, som före releasen. Alla sju arbetare friska |
| `deploy-edge-functions` | PASS i andra försöket, efter ny nyckel. Första: 401 |
| `process-outbox` version 27 i Supabases Edge-miljö | PASS: startar på 64 ms och svarar 200 enligt loggen. Inga jobb i kön, så inget riktigt mejl eller bevisdokument är skapat |
| Registrera ett samtal eller skriva under i produktionen | NOT RUN: skulle skapa riktiga poster |

## 2026-12-22 Steg 1: felen som stoppar försäljningen

Kört på `e53fa59`.

| Kontroll | Resultat |
|---|---|
| E2e från noll, produktionens schema plus den nya migrationen | 158 PASS, 17 kända fel, 0 nya, 0 ej körda, 11 min |
| `types:verify`, `typecheck:edge`, `test`, `openapi:verify`, `build` (med `typecheck`) | PASS (Node 22.24.0) |
| Vakten för `search_path` i `verify-sql` | Faller utan migrationen, PASS med den |
| Vanligt svenskt avtal före och efter typsnittsändringen | Samma fil byte för byte |
| Produktion | Endast läsning. Inget infört |
| Riktigt samtal, SMS och mejl | NOT RUN: kräver svenskt nummer och operatör |
| `process-outbox` i Supabases riktiga Edge-miljö | NOT RUN: provad lokalt, deployas vid release |

## 2026-12-22 Granskning av alla flöden och e2e-svit

| Kontroll | Resultat |
|---|---|
| E2e från noll, produktionens schema (slutlig version) | 151 PASS, 23 kända fel, 0 nya, 0 ej körda, 12 min |
| E2e från noll, `main`s migrationer (tidigare version av proven) | 150 PASS, 23 kända fel, 1 nytt: KF-24, därefter registrerat |
| `types:verify`, `typecheck`, `typecheck:edge`, `test`, `openapi:verify`, `build` | PASS (Node 22.24.0) |
| Riktigt samtal, SMS och mejl | NOT RUN: kräver svenskt nummer och operatör |
| E2e från en ny kopia av repot, produktionens schema, efter ändring av proven | 151 PASS, 23 kända fel, 0 nya |
| E2e mot PR #57 med PostGIS-migrationens stopp avstängt | Löser sex kända fel. Nytt fel: SMS skickas inte igen efter leverantörsfel. Webhook- och exportproven behöver anpassas till PR:ens ändrade flöden |
| Uppgradering från produktionens schema till PR #57, tom databas, PostGIS borttaget | PASS |
| Produktion | Endast läsning. `/api/ready` 503, enda orsak `emailWebhookVerified` |

## 2026-10-15 Produktionsrelease verifierad

Slutligprod12:26–12:30UTC: READY40e0c55;health200;ready503endastcallback;Sinchregistration200;7coreworkershealthy+signingreconcilehealthy12:30:05;0error/fatalloggariskannatfönster. Invalidsignpagetydlig200, PDFAPI410utanPDF. FaktiskaSQLroller authenticated/anon testade läsbehörighet/tilltenantscope ochnekad native-mutRPC irollbacktransaction PASS. DettaärintebrowserJWT/slutavtalstest. PR204 ochmainverify PASS. AutoEdgejob401FAIL, changed3manualACTIVE. Inga produkter/terms ändrade ochinga mejl/samtal skickade.

## 2026-10-15 Auktoriserad produktionsrelease

Releasecheck: rättDB/projekt,0pendingjobs/0activeenvelopes föreuppdatering. NativeRPC+cancel(jsonb)+fingerprintRPC+PNGbucket+trustedartifacttrigger verifierade i live efterDDL. Pensioneradprepare_docusealRPCauthenticatedexecute=false. Nya EdgeversionsACTIVE. FullnpmverifyPASS medlivegenereradetypes+142migrationer; native-onlySQLPASSutan004; canonicalorigin/collision/hash-tests+remoteparity+ResendoperatorprotocolPASS. 009managedACLFAIL/NOTFIXED. WebSHA/CI+livehealthkontroller följsunderrelease. Riktigtkundutskick/samtal/nyproduktsignering NOTRUN ochproduktaktiveringNOTREQUESTED.

## 2026-10-15 Systemgranskning och uppföljande rättningar

Systemreview baseline c6f3ca5: full verify PASS igen; GitHub201 PASS. Live11:13–11:19UTC: Supabase ACTIVE_HEALTHY, Vercel READYde852fc, /health200, gamla /ready200 och Sinchregistration200;7healthyworkers; inga Vercelruntimefel24h (begränsat av tillgänglig retention/aktivitet). Private documentbucket är ej publik men saknar ännu PNG-policy006. Nya SQL/runtimeregressioner och browserQA PASS i delkörningar. Sista fulla npm run verify PASS exit0 Node22.17.0/npm10.9.2 med140migrationer, Edge, samtliga tester, OpenAPI, TypeScript och Next16.4.1 produktionsbygge. Nya119servertraces innehåller inga FTP/proxy/PubNubNode-filer. CI på nya commiten följs efterpush. Audit efter säkra uppdateringar:0critical/0moderate/6high från1FTP-parserbrist; faktisk exploatering ej etablerad.

## 2026-10-15 Aktuell korrigering: port i Kundexa

Native browser-QA: 8 PASS (PDFcanvas, obligatoriska fält, rita/rensa, PNG, samtycke, fryst försök vid nätverksfel, identisk retry, bekräftelse); inga JS-fel. Native engine-/orkestreringstester PASS. Full npm run verify: PASS exit0 Node22/npm10.9.2. Slutliga SQL-replay och produktionsbygge: PASS exit0; fokuserade engine/orchestration/stream-limit-tester PASS. Live JWT/RLS/Storage/mail/telefoni: NOT RUN.

| Område | Kontroll | Status 2026-08-07 |
|---|---|---|
| Dependencyinstallation | `npm ci` | PASS (150 paket, Node 22.22.2/npm 10.9.7) |
| Statiska invarianter | `node scripts/verify.mjs` | PASS |
| Kontraktsenhetstest | `node scripts/contract-delivery-unit-tests.mjs` | PASS |
| Rinkel-enhetstest | `npm run test:rinkel` (deno) | PASS 10/10 |
| Importkärna | `npm run test:imports` | PASS |
| API-kärna | `npm run test:api` (ny) | PASS |
| SQL-migrationer/RPC | `node scripts/verify-sql.mjs` | PASS, 48 migrationer, 179 tabeller, 306 funktioner, 304 policies |
| Genererat schema (namnlista) | `npm run types:verify` | PASS |
| Genererat schema (faktisk drift) | driftkontroll i `verify-sql.mjs` (ny) | PASS, 179 tabeller, noll kolumndrift |
| Web TypeScript | `npm run typecheck` | PASS |
| Edge Functions | `npm run typecheck:edge` | PASS (11 filer) |
| Produktionsbuild | `npm run build` | PASS |
| Komplett gate | `npm run verify` | PASS |
| Live Supabase staging + `types:generate` | separat staging | NOT RUN |
| RLS/Storage riktiga JWT | två tenants | NOT RUN |
| Rinkel dial + fem webhookar | riktig staging | NOT RUN |
| CDR/recording/transcript/Insights | riktig staging | NOT RUN |
| Juridik/DPIA/retention, backup/restore, last, extern pentest | — | NOT RUN |

`NOT RUN` får endast ersättas efter att det verkliga steget har körts.

Not: hela den lokala kedjan kördes denna gång eftersom `npm ci` fungerade. PGlite kör
migrationerna på riktigt, så SQL-runtime är verklig körning, inte statisk analys. Allt som
kräver en riktig Supabase-staging eller riktig Rinkel-provider är fortfarande `NOT RUN`.

## 2026-08-08 remediation

| Kontroll | Resultat | Kommentar |
|---|---|---|
| `node scripts/remediation-regression-tests.mjs` | PASS | Nya konsistens/RBAC/idempotency/readiness invariants |
| `node scripts/verify-generated-schema.mjs` | PASS | Ingen ny public Supabase type-drift introducerad |
| `node scripts/contract-delivery-unit-tests.mjs` | PASS | Snapshot/PDF/reminder/Resend/email-template regressions |
| Changed TS/TSX `transpileModule` syntax check | PASS | 22 ändrade TS/TSX-filer |
| Stale-pattern checks | PASS | Pagination cap, product rollback och server-local expiry-mönster borta |
| `npm ci` | BLOCKED ENVIRONMENT | Intern npm-mirror: `pdf-lib@1.17.1` 404 |
| `npm run verify` | BLOCKED ENVIRONMENT | `types:verify` PASS, därefter stoppar `typecheck:edge` på `deno: not found`; inte rapporterad som PASS |
| Full SQL replay/PGlite | NOT RUN | PGlite kunde inte installeras från samma blockerade mirror |
| Supabase staging/db push | NOT RUN | Extern staging krävs |
| Live Rinkel/Resend/46elks | NOT RUN | Providercredentials och riktig runtime krävs |

## 2026-08-08 — hosted database lint follow-up

- User-provided hosted `npm run verify`: PASS after `202608080001`.
- User-provided migration list: Local=Remote through `202608080001`.
- User-provided hosted `db lint`: identified FAILURE-0027..0029 plus PostGIS-owned diagnostics.
- `scripts/remediation-regression-tests.mjs`: PASS after adding `202608080002` invariants.
- `scripts/verify.mjs`: PASS, recognizes 50 migrations.
- Full PGlite SQL replay for `202608080002`: NOT RUN in this sandbox because `@electric-sql/pglite` is absent.
- Hosted application of `202608080002`: NOT RUN yet.

## 2026-08-08 — platform auth remediation

| Kontroll | Resultat | Evidens |
|---|---|---|
| Platform context independent of tenant context | PASS | `remediation-regression-tests.mjs` asserts no `getAppContext`/`active_tenant_id` in `getPlatformContext` |
| Shared layout selects platform context for `/app/platform/*` | PASS | proxy path header + layout regression assertions |
| Platform telephony page/actions use platform context | PASS | regression assertions and source scan |
| Tenant switch works without pre-existing tenant context | PASS | regression assertion; DB RPC remains authorization boundary |
| Bootstrap no longer requires tenant onboarding / arbitrary page cap | PASS | regression assertions |
| Changed TS/TSX syntax | PASS | TypeScript `transpileModule` over all changed TS/TSX files |
| `node scripts/verify.mjs` | PASS | ran with temporary global-TypeScript symlink; 50 migrations/invariants verified |
| `node scripts/remediation-regression-tests.mjs` | PASS | local execution |
| `npm ci` | BLOCKED ENVIRONMENT | internal mirror 404 for `pdf-lib@1.17.1` |
| Full `npm run verify` after this auth patch | NOT RUN | dependencies/Deno unavailable in this sandbox |
| Live Supabase role/session proof | NOT RUN | Supabase MCP read denied permission |

## 2026-08-10 — Rinkel device mapping remediation

| Kontroll | Resultat | Evidens |
|---|---|---|
| `node scripts/remediation-regression-tests.mjs` | PASS | Device hydration, non-destructive sync, allocation gate and UI mapping invariants |
| `node scripts/verify.mjs` | PASS | Static verification recognizes 51 migrations; run with temporary global TypeScript link only for verifier execution |
| Rinkel runtime/unit harness | PASS 15/15 | Includes `/users/:id` hydration, incomplete-inventory preservation, authoritative empty inventory and existing dial/webhook contracts |
| Historical migration immutability | PASS | Only forward-only `202608100001_rinkel_device_inventory_mapping_hardening.sql` added |
| Full `npm ci` | BLOCKED ENVIRONMENT | Internal mirror lacks `pdf-lib@1.17.1` |
| Full `npm run verify` | NOT RUN | Project dependency set unavailable in sandbox; do not report as PASS |
| PGlite SQL runtime replay | NOT RUN | Internal mirror lacks `@electric-sql/pglite` |
| Linked Supabase migration/query | NOT RUN | Connector permission denied; must run from user's linked CLI/environment |
| Real Rinkel device inventory + dial | NOT RUN | Requires provider account and real device allocation |

## 2026-09-07 — Rinkel device resolution and one-click number assignment

| Check | Result | Notes |
| --- | --- | --- |
| `npm ci` | PASS | 150 packages; no mirror blocker in this environment |
| `npm run verify` (full chain) | PASS | types:verify, typecheck, typecheck:edge, all test suites, openapi:verify and production build |
| PGlite SQL replay | PASS | 69 migrations, 180 tables, 337 functions, 309 RLS policies; zero anon-executable definer functions |
| New Rinkel runtime path | PASS | Scalar device resolution, seller/organisation/team scope, idempotent re-assignment, `PROVIDER_DEVICE_MISSING` blocker and platform authorization negative test |
| `deno test scripts/rinkel-unit-tests.mts` | PASS 15/15 | Device staleness now keyed on a successful detail fetch |
| Rinkel API contract | VERIFIED | `POST /dial` requires `deviceId`/`to`/`numberId`; `GET /users/:id` exposes `deviceId` as nullable; no devices endpoint exists (developers.rinkel.com OpenAPI payloads) |
| Applied to linked Supabase project | PASS | `202609070001` applied to `lhvifuxcqghtbiulzkrf`; all nine affected functions have identical `md5(pg_get_functiondef())` in production and in the PGlite replay |
| Generated types regenerated from live | PASS | `assign_platform_rinkel_number`, `rinkel_effective_provider_device`, `rinkel_link_seller_to_provider_user` present; zero column drift |
| Production dry run of assignment | PASS (rolled back) | Real Gridex data: `linked_seller_count=1`, `unresolved_seller_count=0`, `telephony_activated_tenant_count=1`, `provider_device_missing_count=1` |
| Real outbound Rinkel call | BLOCKED EXTERNALLY | Provider reports no device for the account; requires a Rinkel webphone/app sign-in first |

## 2026-09-10 — flödesgenomgång

| Kontroll | Status | Bevis |
|---|---|---|
| `npm run verify` (typecheck, edge, test, types, openapi, build) | PASS | kört efter varje fix |
| Avtalskedja utkast -> utskick -> acceptans -> bevis -> aktivering | PASS | runtime mot PGlite |
| Manuell uppringning: reservation v2 -> finalize -> efterarbete | PASS | runtime mot PGlite |
| Listdialer: claim -> reservation med listkontext -> efterarbete | PASS | runtime mot PGlite |
| Filimport -> `process_import_run` -> mållista och kontaktpersoner | PASS | runtime mot PGlite |
| Workerlivstecken vid `degraded` | PASS | nytt test, bevisat falla utan fixen |
| Uppringningslåset släpps efter gräns, utfallet hittas inte på | PASS | nytt test, bevisat falla utan fixen |
| ParseHub-commit bunden till körningens tenant | PASS | nytt test, bevisat falla utan fixen |
| Parserns mime-typer mot bucketens allowlist | PASS | nytt test i `test:imports` |
| RPC-signaturer mot migrerat schema | PASS | 179 anropsställen, noll avvikelser |
| Kolumnreferenser i otypade edge functions | PASS | efter FAILURE-0044 |
| Statuslitteraler mot enum/check-villkor | PASS | noll avvikelser |
| Jobbtyper producerade mot workerhanterare | PASS | inga föräldralösa jobb |
| Service-role-anrop mot tenantfiltrering och plattformsgrind | PASS | manuellt granskade träffar |
| Live Supabase, Rinkel, Resend och 46elks | NOT RUN | ingen ansluten miljö |

## 2026-09-10 — dialer- och avtalsflöde, tillägg

| Kontroll | Status | Bevis |
|---|---|---|
| Efterarbete på obesvarat, telefonsvarare och providervägran | PASS | nytt test, bevisat falla utan fixen (`call_not_finished`) |
| Automatisk dialer: obesvarat registreras, nästa prospekt hämtas | PASS | nytt runtimetest |
| Automatisk dialer stannar vid svar | PASS | nytt runtimetest |
| Obesvarat prospekt schemaläggs för nytt försök i framtiden | PASS | nytt runtimetest |
| Avtalsutgång: länk går ut, påminnelser avbryts | PASS | nytt runtimetest |
| Utgånget avtal kan skickas igen som ny generation | PASS | nytt test, bevisat falla utan fixen |
| Utgångssvepet rör inte ett avtal med levande länk | PASS | nytt runtimetest |
| SMS-signering: kod krävs, fel/saknad kod nekas, koden lagras aldrig | PASS | nytt runtimetest |

## 2026-09-11 — deployverifiering av hela Edge Function-ytan

Repot beskriver vad som *borde* köra. Den här omgången jämför i stället den
**körande** koden mot repot, för varenda funktion — det är den kontroll som
saknades när FAILURE-0055 kunde ligga overksam i 34 dagar.

| Funktion | Version | Status | Bevis |
|---|---|---|---|
| `process-outbox` | 5 | PASS | 3/4 filer byte-identiska; `index.ts` skiljer sig bara i att fyra radbrytningar i en mallsträng står som `\n`. Bevisat i körning att båda formerna ger samma sträng. |
| `rinkel-platform-worker` | 3 | PASS | båda filerna byte-identiska |
| `automation-runner` | 4 | PASS | byte-identisk |
| `compliance-worker` | 3 | PASS | båda filerna byte-identiska |
| `data-worker` | 3 | PASS | alla tre filerna byte-identiska |
| `ingestion-worker` | 3 | PASS | alla tre filerna byte-identiska |
| `maintenance-worker` | 5 | PASS | byte-identisk |
| `parsehub-worker` | 3 | PASS | båda filerna byte-identiska |

| Driftkontroll | Status | Bevis |
|---|---|---|
| `process-outbox` körd efter omdeploy | PASS | två anrop, båda HTTP 200 |
| Outboxkön töms i skarp drift | PASS | `rinkel.retention` köad 00:00, klar 00:01, `attempts = 1`, inget fel |
| Alla sju workers har livstecken | PASS | `platform_worker_heartbeats`, ingen med `last_error_code` |
| Aktiva pg_cron-jobb | PASS | 0 (FAILURE-0056 kvarstår avstängd) |
| Fastnade jobb i någon kö | PASS | 0 väntande, 0 låsta |

**Ett observandum, inte ett fel:** ett `rinkel.reconcile_call`-jobb ligger i
`dead_letter` sedan 2026-08-18 med `Rinkel API-nyckeln nekades.` efter tio
försök. Det är från innan plattformsnyckeln var konfigurerad, och det är
dead-letter-mekaniken som gör sitt jobb — inte ett fel i dagens system.

## 2026-09-11 — go-live-kontroll mot produktionens faktiska data

| Kontroll | Status | Bevis |
|---|---|---|
| Säljarens organisationsnummer valideras på skrivvägen | PASS | nytt runtimetest, bevisat falla utan fixen (`accepted (5594616-7149): saved`) |
| Varje stavning av samma nummer normaliseras till en form | PASS | `556123-4567`, `5561234567`, `SE556123456701`, `165561234567` → ett värde |
| Enskild firma och utländskt bolag nekas inte | PASS | nytt runtimetest |
| Redan ogiltig rad förblir skrivbar och går att rätta | PASS | nytt runtimetest |
| SQL-normaliseraren håller med TypeScript-normaliseraren | PASS | samma Luhn-utfall på fyra nummer |
| Avtal kan skapas utan produkt | PASS | `productId` är valfri i `createContract`; priset anges manuellt |
| Utkastmallens platshållare är alla giltiga | PASS | alla tolv validerar mot `templateContextFields` |
| Säkerhetsrådgivare utan PostGIS-artefakter | PASS | endast `auth_leaked_password_protection` kvarstår |

**Tre fynd i produktionens data som bara ägaren kan rätta:** båda
organisationsnumren är ogiltiga, båda avsändarbolagen saknar adress/postnummer/ort,
och `outbound_email` är av för Gridex trots att `contract_delivery_email` är på.

**Rättelse av ett tidigare påstående:** jag skrev att `outgoingCall` och
`callStart` verifieras med "en knapptryckning". Det är fel.
`record_platform_rinkel_webhook_processed` sätter `verified` först när en
verklig leverans kommer in — `callEnd` och `incomingCall` blev verifierade
2026-08-18 av riktiga samtal. De två återstående verifierar sig själva vid det
första skarpa utringda samtalet. Provider-testet för `callStart` föll dessutom på
`RINKEL_INVALID_REQUEST`, vilket är noterat men inte åtgärdat: jag kan inte
anropa Rinkels API härifrån och vill inte ändra en fungerande registrering på en
gissning.

## 2026-09-11 — synkroniseringskontroll, kod mot databas

| Yta | Status | Bevis |
|---|---|---|
| Arbetsträd rent | PASS | inga oföljda eller ändrade filer |
| HEAD = origin/main = arbetsgrenen | PASS | alla tre på `022c0e3` |
| Migrationsfiler registrerade i databasen | **FIXED** | 5 saknades under sitt filnamn, införda; 0 kvar |
| Genererade typer mot migrerat schema | PASS | 180 tabeller, noll kolumndrift |
| Typfilen committad | PASS | inga lokala ändringar |
| Edge Functions mot repot | PASS | 8/8 jämförda byte för byte tidigare i dag; inga commits i `supabase/functions/` sedan dess |
| Vercel produktion mot HEAD | PASS | READY på `022c0e3` |

**Kvar som inte går att se härifrån:** produktionens migrationsregister syns inte
för `npm run verify`, som kör mot PGlite. Den kontrollen är manuell.

## 2026-09-22 — avtal under produkt

| Kontroll | Resultat | Evidens |
| --- | --- | --- |
| `npm run verify` | PASS | typecheck, typecheck:edge, test, build, PGlite-repris |
| Migration i produktion | PASS | `contract_belongs_to_product` applicerad via MCP |
| Typer mot produktion | PASS | regenererade; diff = `product_id` + ny RPC |
| Nya verify-kontroller | PASS | återinförda fel fäller: mallval i formuläret, PDF-kort för säljare, borttagen trigger |
| Skarpt avtal end-to-end | NOT RUN | Gridex saknar produkt; noll avtal i databasen |
- 2026-09-23 PR A/B/C: npm run verify PASS; PGlite nya tester PASS; migrationer 0003/0004 applicerade i prod,
  funktionsdefinitioner och ACL kontrollerade. Live-samtal efter PR A och live-avtalsutskick efter PR B: NOT RUN
  (kräver användarens test). Visuell kontroll PR C som säljare: NOT RUN.

| 2026-09-24 | Listdelning till team, gemensam kö, teamnummer, explicit källa, avdelning släpper claim, tvåtenant (PGlite) | PASS |
| 2026-09-24 | Migration 202609240001 i prod: funktioner patchade, ACL (list_team_access/for_seller ej authenticated) | PASS |
| 2026-09-24 | Visuell kontroll som teamledare/säljare | NOT RUN |
| 2026-09-24 | Återimport bevarar ringläge, rollback rör inte gamla platser, samma fil efter rollback, fel sparas, användare kan inte skriva importtabeller (PGlite) | PASS |
| 2026-09-24 | Import med riktig fil i prod | NOT RUN |

## 2026-09-24 — systemgenomgången (FAILURE-0101…0136)

| Kontroll | Resultat | Evidens |
| --- | --- | --- |
| `npm run verify` (Node 22) | PASS | exit 0; 128 migrationer, 164 tabeller, 340 funktioner, 296 policyer i PGlite |
| Nya PGlite-test fallerar utan sin migration | PASS | varje migration 0003–0010 flyttad undan → testet föll, återställd → grönt |
| Sinch-enhetstest (ICE-beslut, fail-closed) | PASS | `scripts/sinch-unit-tests.mts` |
| Tvåtenant: rollback, kampanjteam, dokumentrutt | PASS (PGlite/statisk vakt) | `verify-sql.mjs`, `verify.mjs` |
| Migrationer 0003–0010 + saknade 202609170010 i prod | PASS | MCP `apply_migration`, workers 7/7 `healthy` efteråt |
| Migrationsregister i prod | PASS | 128/128 repoversioner registrerade |
| Funktioner prod mot PGlite | PASS | normaliserad md5 identisk; enda diff en oanvänd variabel (fanns redan tidigare) |
| Policyer/RLS-flaggor/triggrar prod mot PGlite | PASS | 288/164/181, identiska hashar |
| Typer mot prod | PASS | regenererade efter 0006; senare migrationer ändrar inga signaturer; `types:verify` PASS |
| Säkerhetsrådgivare | PASS (kända poster) | PostGIS i public, avsiktliga RPC:er, leaked password protection av |
| Riktigt samtal: spärr läggs på, reserverat kopplas, team-A-nummer syns | NOT RUN | kräver merge och ett samtal av användaren |
| Avtalsutskick till egen e-post, kod i mejlet | NOT RUN | ingen produkt finns |
| SMS-svar ("JA 1234", oklart svar) | NOT RUN | svenskt SMS-nummer saknas |
| Säljare med delad lista, dagsgräns, paus, kampanjteam | NOT RUN | inga aktiva säljare |
| Import med riktig fil, create_only/review_conflicts, ParseHub | NOT RUN | ingen import körd i prod |
| CI `verify` på main efter merge | PASS | körning 175 på `f6fca59` |
| Vercel produktion på merge-SHA | PASS | `dpl_2BK2NpK3YQnHF9JcuRax2A79cmVM` READY på `f6fca59` |
| Edge Functions efter merge | PASS | `deploy-edge-functions` #16; maintenance/parsehub/process-outbox `updated_at` 22:46 UTC |
| Maintenance-schema `*/5` | PASS | lyckad 06:50, ny körning 06:55 (2026-09-24) |

## 2026-09-24 — kodgranskning

| Kontroll | Status | Notering |
|---|---|---|
| Liståterkomst från kön, annan aktivitet nekas (0137/0138) | PASS i PGlite | fallerar utan `202609240011` |
| Återkomst utan listplats följer inte med annat prospekt | PASS i PGlite | |
| DiCE rättar klientsvar, behåller ACE-svar, lagar missat svar (0139) | PASS i PGlite | |
| Inkommande SMS omleverans, avtalsåtgärder och RLS (0140/0141) | PASS statiskt | fallerar på gammal kod |
| Provsamtal avvisat 07:28 UTC | PASS i prod | ICE → DiCE `BUSY` → `busy`, plats släppt |
| `202609240011` i produktion | NOT RUN | kräver merge |

## 2026-09-24 samtalsarbetsyta
| Kontroll | Status |
|---|---|
| `npm run verify` (typecheck, typecheck:edge, test, build) | PASS |
| `test:api` utfallsgrupper/återkomstsnabbval | PASS |
| Visuell kontroll i webbläsare | NOT RUN |
| Skarpt samtal: redigera kort under samtal, efterarbete, avtal i ny flik | NOT RUN |

## 2026-10-13 Granskning och dokumentationspass

| Kontroll | Status | Avgränsning |
|---|---|---|
| GitHub main mot lokal referens | CONFIRMED | de852fcd5bccc6fdffc82d49c7a2611545d09e33 |
| Produktion/databas/workerbaslinje | READ ONLY REVIEW | Rapporterna anger datum och detaljer |
| DocuSeal/DocuSign inkopplat | NOT IMPLEMENTED | Tomt providerregister, inga signing_envelopes |
| Säljarvy | CODE REVIEW | Inget visuellt inloggat säljarprov |
| Kodrättningar och migrationsändringar | NOT DONE | Detta pass sparar dokumentation |
| npm verify/build/tests i detta pass | NOT RUN | Ingen runtimekod ändrad |
| Riktigt avtal/providerflöde efter rättning | NOT RUN | Planerat, inte utfört |

## 2026-10-13 PDF-fältspecifikation

Källkod: SigningProvider, template-context och PDF-generator granskade. Officiella DocuSeal-källor: visuell byggare, förifyllning, readonly, Pro/AGPL kontrollerade. git diff --check: PASS för dokumentationsändringen. Applikationstester, live DB-skrivningar, PDF-rendering/signering och providerinstallation: NOT RUN; ingen runtimekod ändrad.

## 2026-10-13 Publicering slutförd

Rapporter, avtalsplan, PDF-fältspecifikation och projektminne är publicerade i [PR #53](https://github.com/heke99/kundexa/pull/53). PR är öppen och inte mergad. Publicerat git-träd matchade exakt det lokala dokumentationsträdet (12 ändrade filer). Vanlig git-push saknade terminalautentisering; GitHub-anslutningen användes med användarens uttryckliga mandat. Ingen produktionsdeploy gjordes.

## 2026-10-13 Full återanvändning av DocuSeal och byggordning

Dokumentationspass om återanvändningsmandat och byggordning. Relevant tidigare källgranskning används; ingen ny live DB-/providerkontroll. git diff --check: PASS för dokumentationsändringarna. Applikationstester, samtal, signering, kodimport och deployment: NOT RUN.


## 2026-10-15 — Implementation av plan 53

Slutlig npm run verify PASS (exit0), Node22.17.0/npm10.9.2: genererat schema, Edge, samtliga tester inklusive SQL-runtime, OpenAPI, TypeScript och Next produktionsbygge. SQL-runtime inklusive positiva/negativa DocuSeal/audit-, PDF-schema-, roll- och tvåtenantfall PASS i delkörningar. PDF/adapter/orkestrering/telefoni/kanalmatris PASS i delkörningar. Chromium komponent-QA och Ruby-/Compose-/shellsyntax PASS. Full Dockerbuild BLOCKED (APK403); Rails/liveleverans/samtal/JWT/Storage/staging NOT RUN.
