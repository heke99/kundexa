# Prov av alla flöden

Svarar på frågan "fungerar allt?". Proven styr en riktig webbläsare genom hela
Kundexa och kontrollerar efteråt vad som hamnade i databasen, i mejlet och hos
leverantören.

Proven körs automatiskt på varje PR mot `main` och efter varje push till `main`
(`.github/workflows/e2e.yml`).

Inget lämnar datorn. Databasen är en lokal kopia, och Sinch, Resend och kundernas
servrar är ersatta av en låtsasleverantör (`support/provider-stub.mjs`). Riktiga
kunder, nummer och pengar berörs aldrig.

## Så kör du

Kräver Docker, Node 22 och `npm ci`.

```bash
npm run test:e2e:db
```

```bash
npm run test:e2e:build
```

```bash
npm run test:e2e
```

Körningen slutar med en sammanfattning, som också sparas i
`.tmp-e2e/sammanfattning.txt`:

- **Fungerar**: provet gick igenom.
- **Kända fel**: fel som finns i produkten i dag, med vad provet såg. De gör inte
  körningen röd.
- **Nytt trasigt**: något som ska fungera gör det inte. Körningen blir röd.
- **Kända fel som löst**: felet är rättat. Körningen blir röd tills
  `knownIssue(...)` tas bort ur provet, så att felet inte kan komma tillbaka
  obemärkt.

Prova en gren som ska ha rättat fel: `E2E_FIXED=KF-05,KF-07 npm run test:e2e`.
Då räknas de felen som rättade, och proven måste gå igenom.

En enskild fil: `npm run test:e2e -- 10-avtal`. Registreringen och
inställningarna (01 och 02) körs alltid först, eftersom resten använder företagen
och inloggningarna de skapar.

## Vad som prövas

| Fil | Flöde |
|---|---|
| 01, 03 | Nytt företag, inbjudan och tappad inbjudan, inloggning, roller, glömt lösenord |
| 02 | Nummer, anslutningar, produkt, pris och avtalsmall |
| 04–06 | Kunder, listor, filimport, team |
| 07 | Kontroller av inställningar och anslutningar |
| 08–09 | Ringa, inkommande samtal, efterarbete, ringlistor, återkomster |
| 10–13 | Avtal: skicka, svara, påminna, förlänga, avbryta, SMS, kvitton, underskrift av PDF |
| 14 | Fria SMS och mejl, STOPP, avvisade och oklara SMS |
| 15 | Automationer, webhookar (även in i interna nät), API-nycklar, API |
| 16 | Registerutdrag, radering, juridisk spärr, NIX |
| 17 | Centrala listor, pausade företag |
| 18 | Varje sida för varje roll |
| 19 | 10 000 kunder |
| 20 | Importer samtidigt, stora filer, ångra en import |

Två företag finns alltid med, och proven kontrollerar att de aldrig ser varandras
uppgifter.

## Vad som inte prövas

- Riktiga samtal, SMS och mejl. Det kräver ett provsamtal och ett provutskick i
  den riktiga miljön.
- Produktionens inställningar: miljövariabler, nummer och nycklar. Se
  `/api/ready`.

## Mot produktionens schema

Produktionen kan ha migrationer som inte finns i `main`. Peka då ut en mapp med
produktionens migrationer:

```bash
E2E_MIGRATIONS_DIR=/sökväg/till/migrationer npm run test:e2e:db
```

## Lägga till ett känt fel

Skriv provet som det *ska* fungera, ge felet ett nummer i
`support/known-issues.ts` och anropa `knownIssue("KF-xx")` först i provet. Läs
sedan i sammanfattningen att provet faller av rätt orsak.
