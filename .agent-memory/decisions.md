# Decisions

## 2026-12-22 Importer samtidigt, stora filer och radering

- Arbete med många kunder tar `private.wait_for_customer_batch_turn(tenant)` före alla radlås. Nya funktioner som skapar eller ändrar många kunder ska göra detsamma. `scripts/audit-access-regressions.mjs` vaktar de sex som finns.
- 5 000 rader per fil. API:t avbryter alltid efter 60 sekunder, en rad tar högst cirka 3,5 ms lokalt och produktionen räknar cirka 1,7 gånger långsammare.
- Främmande nyckel `(tenant_id, x)` skrivs alltid `on delete set null (x)`. Samma kontroll vaktar det.
- `ANALYZE` körs vid rad 200 i en import när tabellerna saknar statistik. Databasen behöll annars planer gjorda för tomma tabeller och läste hela tabeller för varje rad.

## 2026-12-22 Steg 3 och 4 live

- Rättigheterna ligger i den första migrationen, före allt annat. De migrationer som följer räknar med dem och tar tillbaka det en roll inte ska ha.
- En rad som en ny rad redan pekar på låses med `FOR NO KEY UPDATE`, aldrig `FOR UPDATE`. Det räcker för att ställa anropen på kö. `scripts/audit-access-regressions.mjs` vaktar de fyra funktionerna.
- Adressen är `https://www.kundexa.se`. Den äldre planen att göra `kundexa.se` till huvudadress utgår.
- `supabase config push` körs inte av något flöde. Den som kör det för hand ska läsa skillnaden först, eftersom produktionens övriga inställningar inte är lästa härifrån.

## 2026-12-22 Steg 3: de nio kända felen är rättade

- Åtkomst genom en återkomst gäller bara återkomster utanför ringlistor. En återkomst i en lista följer listan, så att en återkallad lista också stänger kunden.
- Kunden byter inte säljare när en återkomst omfördelas.
- En gemensam återkomst kan tas först när tiden är inne. Regeln fanns i databasen; knappen är nu avstängd fram till dess.
- Avregistrering skrivs som `objected` för reklam i kanalen e-post, inte som en spärr. En spärr hade även stoppat avtal.
- Länken i mejlet ändrar inget när den öppnas, eftersom e-postfilter öppnar länkar på egen hand.
- Fem knappar under Administration styrde ingenting och visas inte längre: automations, contracts, crm, inbound_calls, inbound_sms.

## 2026-12-22 Steg 2 live, och inloggning utan autentiseringsapp

- Användarens beslut: Kundexa har ingen autentiseringsapp. Kravet är borttaget för alla roller. Föreslå det inte igen på eget initiativ.
- Databasens funktioner för kravet finns kvar men svarar nej. Slå inte på dem ensamma: webben har ingen sida för koden.
- Databasen ändrades före webben. Den webb som var live slutade då fråga efter koden direkt; omvänd ordning hade stängt ute administratörer.
- En layout som kan omdirigera får inte delas med målet för omdirigeringen. Därför har plattformssidorna en egen.

## 2026-12-22 Steg 2: säkerhet, inbjudan, SMS och fart

- PostGIS tas bort (`20261117004000`), utan CASCADE. Ingen kolumn eller funktion använder det, och rättigheterna gick inte att stänga eftersom Supabase äger tabellen.
- De fyra funktionerna i `202610150004` installerades aldrig i produktionen och anropas inte. De tas bort i `20261222060000` i stället för att installeras där.
- Ett SMS skickas igen bara när det säkert inte togs emot: 4xx (även 429), eller när Sinch efter 15 minuter inte känner till vår referens. 5xx och avbrott är oklara och stäms av först. Efter tre dygn avgör en människa.
- Ett utskick som kontaktpolicyn stoppar blir `cancelled` och jobbet `completed`: det finns inget att försöka igen.
- Tvåstegskod krävs av administratörer, plattformsroller och alla med en verifierad app. En påbörjad men inte avslutad registrering kräver inget.
- "Skicka inbjudan igen" väljer själv: ny länk till den som inte öppnat sin, kod för lösenord till den som öppnat men inte valt, inget mejl till den som redan använder sitt konto.
- En återkallad API-nyckel kan aldrig aktiveras igen, inte heller med en direkt skrivning.
- Kundregeln (`customers_visible_select`) räknar säljarens team och listor en gång per fråga. `can_access_customer_row` är fortfarande den kanoniska regeln, och `audit-access-regressions` kräver att de ger samma svar.

## 2026-12-22 Release av steg 1

- `main` flyttades fram till grenen utan PR, efter användarens uttryckliga klartecken.
- `process-outbox` läggs inte ut för hand: funktionen bär typsnittet och ska komma från `main` via workflowen, så att repot och produktionen är samma kod.

## 2026-12-22 Steg 1: felen som stoppar försäljningen

- Svarsadressen sätts av `process-outbox` för varje mejl som inte har en egen: det utställande bolagets för avtal, annars standardbolagets. Då gäller den även påminnelser, bekräftelser och automationer, utan databasändring. Saknas adressen sätts ingen; svar styrs aldrig till ett annat bolag.
- `registered` i `useDialerPanel` betyder nu att både servern och webbtelefonen i fliken är klara.
- Realtidskanaler öppnas bara efter `authorizeRealtime()` och har ett eget namn per anslutning. `setAuth()` anropas utan värde, annars förnyas inte nyckeln.
- Tyst tid kostar ett försök per natt. Samma start- och sluttid betyder ingen tyst tid.
- PDF-text skrivs i Helvetica så länge den räcker, så svenska dokument är oförändrade byte för byte. Annars används DejaVu Sans Condensed för hela dokumentet. Tecken som inget av typsnitten har avvisas i avtal och underskrift, och skrivs som sin kod (`[U+1F600]`) i beviset, som aldrig får utebli.
- Typsnittet ligger som base64 i `supabase/functions/_shared/pdf-font.ts`, så att webb och Edge delar det och inget steg i bygget kan tappa det.

## 2026-12-22 Granskning av alla flöden och e2e-svit

- E2e-sviten körs mot lokal databas och simulerad leverantör, aldrig mot produktionen.
- Kända fel hålls som prov som förväntas falla (`knownIssue`). När felet är rättat blir körningen röd tills markeringen tas bort, så att felet inte kan komma tillbaka obemärkt.
- Förslag som väntar på användaren: PR #57 tas inte in som den är, och de mest akuta felen rättas först, utan den.
- Granskningen ändrar ingen applikationskod. Rättningar görs som egna ändringar.

## 2026-10-15 Produktionsrelease verifierad

Release genomförd enligt explicituserklartecken trotsavsaknadstaging; lokal/fullGitHubverify+nativenonlySQL ochread-only liveSQLroles körda. Inga produkter/mallar/villkorändrades. Den säkerhetsstyrda readiness503 behålls eftersomcallbacksaknas; attgöraindikatorngrön utanbevis ärinte en fix. GitHubautodeployinvalidtoken maskerasinte; manuella deployer äraktuella alternativet. Inga inloggningstokens ellercredentials har hämtatstillchatten.

## 2026-10-15 Auktoriserad produktionsrelease

Skarprelease auktoriserad av användaren; ingen produktaktivering ingår. 004historiskremote-migration utesluten efterauto-reviewrejection, native005+006installerades atomisktutan004. 011preserverar live13okt legacy-linktabell med exaktparity, RLS+revokedgrants+blockeradINSERT i ställetförDROP (dropverktyg requestStateexpiredtvågånger). Säkeroperatoraction förautomatiskResendwebhook, ingetad hoc cron/authbakdörr. ManagedACLmigration success ärintebevis förprivilegier: efectiva testerärkanoniska.

## 2026-10-15 Systemgranskning och uppföljande rättningar

Ny review rättar faktisk mänsklig undertecknare separat från låst företag/mottagare, atomisk cancellation i007, fryst credentialfingerprint i008 (även sameaccount keyrotation stoppar okänt försök för avstämning). Readiness jämför web/Edge effective config digest och verifierad webhook per aktiv tenant; gamla metadata ger inte grönt. Next/SWC16.4.1 och kompatibla säkerhetspatchar; ingen obekräftad majoroverride eller nedgradering av Sinch.

## 2026-10-15 Aktuell korrigering: port i Kundexa

Användarens uttryckliga korrigering ersätter tidigare installationsval: valda delar porteras till Kundexa. provider_key=kundexa_native. Historiska migrationer001–005 bevaras;006 är framåtmigration. Första flödet är en e-postmottagare, ritad enkel elektronisk underskrift och uttryckligt samtycke; inga BankID-/PKI-löften.

## ADR-0001 — Ett kanoniskt CRM

`customers` är kund-/prospektkortet. Listmedlemskap, samtal, återkomster, anteckningar och order hålls i separata kanoniska tabeller; inga parallella kundkopior.

## ADR-0002 — Plattformens lista är supply/revisionsspår

`platform_lists` och allokeringar levererar data till tenantens operativa `customer_lists`. Allokeringsposten bevarar tenant och lineage även om operativ referens senare kopplas loss.

## ADR-0003 — RLS plus atomiska RPC:er

RLS är grundskydd. Flertabellsmutationer och concurrencykritiska flöden genomförs i serverkontrollerade, atomiska RPC:er.

## ADR-0004 — Kataloglicens är fältspecifik

Lagring, filtrering och visning är separata rättigheter. Ett filtrerbart fält behöver inte vara synligt.

## ADR-0005 — Tenantparametrerade definer-RPC:er är service-only

Autentiserade användarflöden härleder aktiv tenant. Serviceflöden använder `*_for_tenant` och validerar tenant mot varje resurs.

## ADR-0006 — Providerarbete går via adapters/outbox

Rinkel, 46elks SMS, Resend, ParseHub och NIX isoleras bakom adapters/workers. Domänmutation och köläggning sker atomiskt och idempotent.

## ADR-0007 — Node 22 är kanonisk runtime

`package.json` styr Node 22.x och npm 10.9.2. Verifiering under annan Node-version är informativ men ersätter inte CI/staging på Node 22.

## ADR-0008 — Rinkel är enda voice-provider

Kundexa äger CRM-, list-, policy- och samtalsmodellen; Rinkel äger telefonin. `/dial` anropas exakt en gång efter atomisk lokal reservation och får inte återförsökas efter ett oklart nätverksutfall. Webhookar och avstämning är sanningskälla för providerstatus. Äldre 46elks/WebRTC-voiceflöden är permanent avstängda.

## ADR-0009 — Providerartefakter ärver samtalsåtkomst

Samtalsförsök, transkript och Insights får endast läsas av användare som kan läsa det kanoniska samtalet. Rå providerdata exponeras inte för autentiserade klienter; konfigurations- och konfliktdata kräver administrativ roll.

## ADR-0010 — Telefonistatus härleds server-side

Dialerns statusendpoint autentiserar användaren med `getAppContext` och använder `get_rinkel_telephony_status`, som kombinerar central plattformsstatus med den aktiva tenantens policy, allokeringar, grants och aktuell säljar­mappning. Inga credentials, centrala katalogposter eller andra tenants data returneras.

## ADR-0011 — Rinkel är en central plattformsintegration

Rinkel har exakt en logisk `RINKEL_API_KEY` i servermiljön och en aktiv `platform_integrations`-rad utan `tenant_id`. Centrala användare och nummer allokeras historiserat till tenants och filtreras genom serververifierade RPC:er. Tenantcredentials, connection-ID-baserade webhookar och fallback till den gamla modellen är permanent avvecklade.

## 2026-08-07 — Idempotensnyckeln för import sätts i RPC:n, inte hos anroparen

Alternativen var att låta varje anropare förboka `execution_idempotency_key` innan
`process_import_run`, eller att låta RPC:n själv garantera invarianten. Vi valde RPC:n:
triggern från `202608010001` är en databasinvariant, och en invariant som kräver att varje
anropare minns ett förberedande steg är inte en invariant. ParseHub-vägen visade precis den
felmoden. Serveraktionens förbokning behålls eftersom den ger ett vänligt
"redan verkställd"-meddelande i stället för ett rått unique-violation.

Funktionskroppen patchas textuellt från `pg_get_functiondef` i stället för att skrivas om,
av samma skäl som `202608010001` gjorde det: annars tappas tidigare levererade ändringar i
samma funktion.

## 2026-08-07 — Driftkontroll mot faktiskt schema ersätter inte namnlistan, den kompletterar den

`types:verify` kontrollerar att en handunderhållen lista av namn finns. Den fångar inte en
tabell eller kolumn som lagts till och aldrig regenererats. Eftersom `verify-sql.mjs` redan
har hela det migrerade schemat i minnet är jämförelsen mot `database.types.ts` nästan gratis
där. Båda behålls: namnlistan uttrycker avsikt ("dessa kontrakt måste finnas"), driftkontrollen
uttrycker fakta ("typerna motsvarar schemat").

## 2026-08-07 — Cache-policy sätts i proxyn, inte per route

Autentiserade ytor svarade utan `Cache-Control` överhuvudtaget. Att sätta headern i varje
route hade krävt ändring i ~60 filer och hade gått sönder vid nästa nya route. Proxyn ser
alla requests, så policyn sätts där för `/app`, `/api` och `/onboarding`, med uttryckliga
undantag för `/api/openapi.json` och `/api/public` som har egen medveten policy.

## ADR-0012 — Runtime readiness måste innehålla faktisk secret-availability

Databasen får beskriva katalog/allokering/capabilities men kan inte bevisa att den serverprocess som ska ringa
har providernyckeln. Därför kombineras DB-status med server-side `RINKEL_API_KEY`-availability före dial och i
status-API:t. Secretvärdet exponeras aldrig.

## ADR-0013 — Konsistensfixar får inte skapa onödig public schema-drift

Där en befintlig publik RPC-signatur räcker ersätts dess kropp forward-only. Nya transaktionshooks för product
initial price och compliance projection ligger i `private` schema. Det håller den publika API/typeytan stabil
samtidigt som flertabellsinvarianter flyttas till databastransktionen.

## ADR-0014 — Extension-owned lint is separated from application-owned lint

Kundexa does not rewrite functions owned by PostGIS solely to satisfy `plpgsql_check`. Application-owned
functions must lint clean; extension-owned diagnostics are tracked separately. For pgcrypto portability,
affected SECURITY DEFINER functions keep an explicit fixed search path of `public, extensions` so both
local replay and hosted Supabase resolve the extension functions.

## ADR-0015 — Platform identity is independent from tenant workspace identity

`platform_memberships` is the sole authorization source for Kundexa control-plane access. `getPlatformContext()` must not call `getAppContext()`, inspect `active_tenant_id`, or require tenant lifecycle/membership. Tenant authorization remains exclusively in `getAppContext()`.

The shared `/app` layout distinguishes `/app/platform/*` before resolving context. The proxy overwrites the internal route hint so clients cannot spoof the context mode. Platform pages use a platform-only shell and do not subscribe to tenant realtime or tenant counters.

A user may possess both identities. Entering the control-plane does not grant tenant data; switching into a tenant still goes through the canonical `switch_active_tenant` RPC, which validates active membership.

## ADR-0016 — Incomplete Rinkel user payloads may not delete device inventory

Rinkel exposes both a user catalog endpoint and a user detail endpoint. Kundexa therefore does not assume that
`GET /users` is an authoritative device inventory. Directory sync attempts `GET /users/:id` for each user and
only deactivates stored device rows when the provider response is explicitly authoritative for devices. Missing
or incomplete device information is preserved as a diagnostic state, never converted into a guessed provider id.
Platform allocation fails closed when no synchronized active device exists.

## ADR-0017 — The Rinkel device is a provider scalar, not a Kundexa inventory

Supersedes the assignment half of ADR-0016. Rinkel's public API has no devices endpoint at all:
`GET /users/:id` returns `deviceId` as a single nullable string ("The unique id of the device associated with the
user") and `POST /dial` requires `deviceId`, `to` and `numberId`. A provider user only gets a `deviceId` once a
person signs in on a Rinkel webphone, mobile app or desk phone.

Kundexa therefore treats the device as a derived property of the synchronized provider user rather than an owned
inventory that must exist before administration can proceed:

- Allocation and seller mapping never require a device. `rinkel_user_mappings_v2.selected_device_id` is an optional
  preference that only disambiguates a multi-device user.
- `rinkel_effective_provider_device()` resolves the device at dial time: explicit active choice, then any active
  synchronized device, then the scalar `external_device_id`. It invents nothing and returns no row when the
  provider reports none.
- Dialing and readiness still fail closed, with `PROVIDER_DEVICE_MISSING` naming the actual remedy.

ADR-0016's non-destructive rule is kept but re-anchored: a *successful* `GET /users/:id` is authoritative for that
user's single device, including reporting that it has none. Only a failed detail fetch preserves stored devices.

Rationale: the previous model made the provider's normal empty state indistinguishable from a sync defect, and let
an administrative prerequisite depend on an end-user action at the provider. That made number assignment
impossible for exactly the accounts that had not started calling yet.

## ADR-0018 — One RPC assigns a number to an organisation, a team or a seller

`assign_platform_rinkel_number` is the single platform assignment path. `rinkel_number_grants` and
`resolve_rinkel_caller_id` already supported tenant-wide, team and per-user grants; only the write path was
team-only. The RPC performs every step that "assigned" implies — allocation, scoped dial grant, scope default
caller id, telephony activation, provider-user allocation and seller mapping — and returns a readiness report
instead of a bare success. It is idempotent per scope, so re-assigning never produces competing defaults.

Seller-to-provider linking is deterministic and refuses to guess: an explicit provider user (seller scope, one
seller), then an unambiguous case-insensitive email match, then a single free provider user when exactly one
seller in the company still lacks a mapping. Anything else is reported in `unresolved_reasons`.

## 2026-09-11 — E-postutskick är på från början

**Beslut:** `outbound_email` och `contract_delivery_email` sås som `true` för
varje ny tenant, och är bakfyllda för de som redan fanns. Den som inte vill ha
e-post stänger av den i Administration, och avstängningen består.

**Varför:** Att skicka e-post är vad produkten är till för. Att ha det avstängt
är undantaget, inte normalläget. Tidigare kunde ett nytt företag inte mejla ett
avtal förrän någon hittat två reglage, och utskicket föll på
`outbound_email_feature_disabled` — ett felmeddelande som inte säger var reglaget
finns.

**Fällan, som hade gjort en halv fix osynlig:** tre ställen sår defaultvärdet,
och bara ett av dem vinner. `bootstrap_operational_defaults` är en AFTER
INSERT-trigger på `tenants` och skriver först. `create_tenant_with_owner` och
`ensure_tenant_defaults` skriver båda `on conflict do nothing`, så när de körs
finns triggerns rad redan och deras insert är en tom operation. Att ändra någon
av de två hade sett rätt ut och inte gjort någonting alls. Det är bevisat: med
bara de två patchade får en ny tenant fortfarande `false`.

**Avgränsning:** Endast e-post. SMS kostar pengar per meddelande och står kvar
avstängt. `team_features` rörs inte — den tabellen läses ingenstans i koden, så
e-post grindas uteslutande per företag.

**Ingen grind är försvagad.** Funktionsflaggan säger vad tenanten får göra;
huruvida ett enskilt meddelande får skickas avgörs separat av kontaktpolicy och
rättslig grund, och ingenting skickas alls innan en Resend-integration är aktiv.
Att slå på flaggan tar bort en återvändsgränd, inte ett skydd.

## ADR-0019 — Avtalet hör till produkten

Beslutat 2026-09-22 på användarens uttryckliga modell: man skapar en produkt ("Elavtal
rörligt"), lägger avtalet i den, och säljaren väljer produkten under samtalet; avtalet och
kundens uppgifter följer.

- `contract_templates.product_id` (FK `(tenant_id,product_id)`, `on delete set null (product_id)`),
  högst ett aktivt avtal per produkt (partiellt unikt index).
- Avtal skrivs genom `create_product_contract_template_version`, som skapar versionen och
  kopplingen i en transaktion. Samma roller som tidigare: ägare, admin, avtalsansvarig, teamledare.
- `contracts_enforce_product_template` (before insert) vägrar ett avtal vars mall hör till en
  annan produkt, och en produkt med avtal som säljs utan det.
- `createContract` tar bara kund och produkt från formuläret; mall, godkänd version,
  utfärdande bolag och pris härleds. **Säljare får skapa avtal från produkt**
  (`canCreateContractFromProduct` = `contracts.write` eller författare). Det ersätter ADR-beslutet
  i PR #29 om att säljare inte skapar avtal: dialern skickar säljaren till "Nytt avtal" efter
  varje samtal, och den sidan sa nej. Eget PDF-dokument är fortfarande författande
  (`canAuthorContracts`).
- En mall utan produkt kan inte väljas av någon; den visas med "Koppla till produkt".

## ADR-0020 — Leverantören får ändra ett avslutat samtal i exakt ett fall
Projektionsspärren fryser avslutade samtal. Enda undantaget: `unanswered → failed` utan `answered_at`,
och bara i en transaktion där DiCE-hanteringen satt `kundexa.provider_authoritative=on` (lokalt).
Webbläsarens rapport stänger samtal (även besvarade) för att säljaren inte ska fastna; DiCE ersätter
längd och orsak när statusen är densamma.

## ADR-0021 — Listor delas med team, nummer följer teamet
Användarens modell (2026-09-23): teamledare/ägare/superadmin delar en lista med team eller kampanj;
säljarna i teamen får den automatiskt och tar prospekt ur en gemensam kö. Ingen uppdelning i flera
listor vid import. Nummer ges till ett företag och delas inom det ut till team (superadmin kan ge
direkt till team); inget nummer per säljare. Därför skickar dialern inget explicit nummer som
standard — resolvern avgör, och ett explicit val loggas med källan `explicit`. Detta ersätter
den tidigare regeln att dialern alltid skickar det valda numret.

## ADR-0022 — Importens matchning ändras inte; skrivningar går via servern
En rad med org.nr prövas bara mot org.nr, inte mot telefon. Två bolag kan dela växelnummer och en
automatisk sammanslagning går inte att se i efterhand; dubblettrapporten (`import_run_duplicate_report`)
visar kollisionerna före commit och förutsäger exakt vad importen gör. Importtabellerna är
skrivskyddade för användare (en teamledare kunde annars sätta `scan_status='clean'`); uppladdningen
och mappningen skriver med tjänsteklienten efter behörighetskontroll, alltid i användarens tenant.

## ADR-0023 — Samtalsgrinden stänger vid fel
Användarens beslut 2026-09-23. ICE kopplar ett samtal bara när databasen svarar `connect=true`. Det
kräver ett försök som håller platsen, som inte redan är `matched` och som har samma säljare och samma
destination som anropet. Numret och A-numret tas från reservationen, inte från webbläsarens payload.
Svarar databasen med fel eller "ingen match" läggs samtalet på, även om en riktig kund då går miste om
ett samtal. Alternativet, att koppla vid fel, gick förbi spärr, NIX, ringtider och lås.

## ADR-0024 — En pausad tilldelning slår teamåtkomst
En säljare som är `paused` på en lista får inte ringa den, även om säljarens team har tillgång via
delning eller kampanj. `ended` tar bara bort den enskilda tilldelningen, och därefter gäller teamets
regler igen. `set_customer_list_sellers` godtar medlemmar i alla team som har tillgång till listan.
Dagsgränsen räknar inte det prospekt säljaren håller just nu, och bara listor som teamet når räknas.
Roller som inte ringer (viewer, finance, quality) får ingen åtkomst via team.

## ADR-0025 — Kampanjer har team
Användarens beslut 2026-09-23. `set_campaign_teams(campaign, teams[])`: en admin väljer fritt, och en
teamledare väljer bara bland team de leder. Ett team som förlorar åtkomsten släpper sina låsta prospekt.
Ändringen loggas (`campaign.teams_set`). En lista kopplad till kampanjen når kampanjens team; en
teamledare får bara byta bort en kampanj de själva leder.

## ADR-0026 — Importprofilens sammanslagningsregel följs
- `safe_upsert` (standard) uppdaterar en befintlig kund som förut.
- `create_only` skapar nya kunder men lämnar befintliga orörda. Listplatsen läggs ändå.
- `review_conflicts` lägger **varje** träff på en befintlig kund i `import_merge_conflicts`
  (`existing_customer_requires_review`), och raden blir `conflict`. Den regeln skriver aldrig över en
  befintlig kund.

Tillägg till ADR-0019: produkt- och mallkontrollen görs vid commit, inte före INSERT.
Tillägg till ADR-0020: leverantören får också ändra `unanswered` till `busy`, på samma villkor som
till `failed`.

## ADR-0027 — Kundkortet redigeras under samtalet utan sidladdning
- En sidladdning mitt i ett samtal river webbtelefonen, så kortet under samtalet sparas via en server action som
  returnerar resultat (`saveCallCustomer`) i stället för `updateCustomerDetails` som omdirigerar.
- Bara skickade fält skrivs; huvudnumret (numret som rings) ändras inte under samtalet.
- Avtal skickas fortfarande först efter ett avslutat, avtalsgrundande samtal (`resolve_contract_eligible_calls`).
  Ringlistan öppnar avtalet i ny flik och pausar sessionen.

## ADR-0028 — Sidor utanför menyn måste länkas från en menysida
- Sällan använda eller tomma sidor tas ur menyn men finns kvar. Varje sådan sida står i `secondaryPages`
  med sin föräldersida, och regressionstestet kräver att föräldern står i menyn och innehåller länken.

## ADR-0029 — Utfallet flyttar kundens status framåt
- En trigger på `calls.disposition` sätter kundens status, så att båda efterarbetsvägarna (lista och kundkort) och
  framtida vägar följer samma regel. Den flyttar bara framåt och rör aldrig kund, tidigare kund eller spärrad kund
  med ett nej.

## ADR-0030 — Plattformsadmin delar ut listor den tilldelat
- Teamledare och ägare delar ut som förut (`set_customer_list_sharing`). Plattformsadmin saknar medlemskap i företaget
  och får därför egna funktioner som härleder företaget ur tilldelningen och avvisar team från andra företag.

## 2026-10-13 Planeringsinriktning för signering

Användarkrav: fynd ska sparas och avtal ska kunna skickas/signeras; BankID ska kunna införas senare.
Föreslagen arkitektur: Kundexa äger avtalsversion, produkt, rättigheter, utskick och CRM-status.
Signering sker genom provideradaptrar; DocuSeal är rekommenderat alternativ, ännu inte beställd drift.
BankID är separat signeringskapabilitet och får inte likställas med login eller simple_click.
Befintligt stöd för verkligt manuellt registrerat källsamtal bevaras i planen.

## 2026-10-13 Användarkrav och publiceringsmandat

Användaren godkände uttryckligen GitHub-publiceringen efter tidigare automatisk avvisning. PDF-byggaren hör till behörig administration; säljaren använder kundkortet. Kundexa äger fältkoppling/versioner/policy. DocuSeal föreslås som separat adaptertjänst; val av betalplan/drift är ännu öppet. BankID hålls separat från mall och enkel autentisering.

## 2026-10-13 Full återanvändning av DocuSeal och byggordning

Arbetsförutsättning från användaren: godkännande till hela DocuSeal-projektets återanvändning som egen lösning. Rekommenderad teknisk gräns är en egen anpassad dokumenttjänst bakom Kundexa, inte omskrivning av hela dokumentmotorn till Next.js. Kundexa äger CRM, pris, rättigheter, status och kundkortskoppling. Inget nytt köpmandat efterfrågas för redan auktoriserad kodåteranvändning.


## 2026-10-15 — Implementation av plan 53

Plan53 implementeras med källpinnad separat DocuSeal-tjänst och smalt Rails-overlay för idempotent isolerad PDF-mall. Kundexa äger ifylld PDF, frysta värden, transport och status. Initial submissionclaim sparas före extern effekt; okänt providersvar återhämtas utan ny POST. Final-PDF och separat audit-PDF krävs. En obligatorisk signatär via e-post är första godkända kodvägen. Användaren väljer installationsförberedelse utan serveranskaffning. Inga genererade typer handredigeras; nya server/Edge-RPC-gränser hålls separata tills stagingregenerering.
