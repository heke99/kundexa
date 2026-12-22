// Fel som finns i produkten i dag. Testet beskriver hur det ska fungera och
// förväntas därför misslyckas. När felet är rättat blir testet rött med
// "Expected to fail, but passed": ta då bort raden här och anropet i testet.
import { test } from "@playwright/test";

export const knownIssues = {
  "KF-01": "Plattformsägare utan eget företag får en vit sida efter inloggning tills sidan laddas om",
  "KF-02": "En inbjudan går inte att skicka om: den som tappat mejlet eller vars länk gått ut kommer aldrig in",
  "KF-03": "Det går inte att återställa ett glömt lösenord",
  "KF-04": "Tvåstegsverifiering går att slå på men koden efterfrågas aldrig vid inloggning",
  "KF-05": "Kundsökningen lovar sökning på nummer men söker bara på namn",
  "KF-06": "På en skärm som är 1280 px bred täcks av/på-knapparna under Administration av rutan bredvid",
  "KF-07": "Kryssrutan för att radera inspelningar hos telefonitjänsten sparas aldrig",
  "KF-08": "Livekanalen ansluter utan inloggning första gången på en sida: efterarbetet i ringlistan dröjer upp till 30 sekunder",
  "KF-09": "En återkomst till 'Hela teamet' utanför en ringlista syns inte för teamet",
  "KF-10": "Ringknappen är aktiv innan webbtelefonen är registrerad; trycket ger bara ett meddelande",
  "KF-11": "En omfördelad återkomst visas som Okänd kund utan telefonnummer för den nya säljaren",
  "KF-12": "Ingen kund kan skriva under en PDF: servern avvisar varje ritad underskrift",
  "KF-13": "En API-nyckel går inte att återkalla i appen: en läckt nyckel fortsätter att fungera",
  "KF-14": "Fria mejl skickas utan svarsadress: kundens svar går till Kundexa i stället för företaget",
  "KF-15": "En kund som svarar STOPP får ändå de SMS som redan ligger i kön",
  "KF-16": "Ett registerutdrag skapas men går inte att ladda ner i appen: sidan visar bara en sökväg",
  "KF-17": "När ett företag pausas fastnar användarna i en omdirigeringsslinga i stället för att få en förklaring",
  "KF-18": "Den som nekas en sida hamnar på startsidan utan att få veta varför",
  "KF-19": "Startsidan och kundlistan blir långsammare för varje kund och slutar svara vid ungefär 10 000, även för andra företag",
  "KF-20": "Dela ut på plattformens listsida är täckt av återkallelseformuläret",
  "KF-21": "Administration visar på/av-knappar som databasen alltid nekar",
  "KF-22": "Avtal som skickas på kvällen får aldrig sin automatiska påminnelse: försöken tar slut under natten",
  "KF-23": "Registrera tidigare samtal kraschar alltid i databasen, så avtal kan bara grundas på samtal från webbtelefonen",
  "KF-24": "En kund raderas trots juridisk spärr i mains migrationer; produktionens databas har rättningen",
} as const;

export type KnownIssue = keyof typeof knownIssues;

/** `E2E_FIXED=KF-01,KF-12` prövar en gren som ska ha rättat felen: då måste proven gå igenom. */
const fixed = new Set((process.env.E2E_FIXED ?? "").split(",").map((id) => id.trim()));

export function knownIssue(id: KnownIssue) {
  if (fixed.has(id)) return;
  test.info().annotations.push({ type: "känt fel", description: `${id}: ${knownIssues[id]}` });
  test.fail(true, `${id}: ${knownIssues[id]}`);
}
