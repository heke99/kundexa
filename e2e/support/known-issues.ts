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
} as const;

export type KnownIssue = keyof typeof knownIssues;

export function knownIssue(id: KnownIssue) {
  test.info().annotations.push({ type: "känt fel", description: `${id}: ${knownIssues[id]}` });
  test.fail(true, `${id}: ${knownIssues[id]}`);
}
