// Fel som finns i produkten i dag. Testet beskriver hur det ska fungera och
// förväntas därför misslyckas. När felet är rättat blir testet rött med
// "Expected to fail, but passed": ta då bort raden här och anropet i testet.
import { test } from "@playwright/test";

export const knownIssues = {
  "KF-05": "Kundsökningen lovar sökning på nummer men söker bara på namn",
  "KF-06": "På en skärm som är 1280 px bred täcks av/på-knapparna under Administration av rutan bredvid",
  "KF-07": "Kryssrutan för att radera inspelningar hos telefonitjänsten sparas aldrig",
  "KF-09": "En återkomst till 'Hela teamet' utanför en ringlista syns inte för teamet",
  "KF-11": "En omfördelad återkomst visas som Okänd kund utan telefonnummer för den nya säljaren",
  "KF-17": "När ett företag pausas fastnar användarna i en omdirigeringsslinga i stället för att få en förklaring",
  "KF-18": "Den som nekas en sida hamnar på startsidan utan att få veta varför",
  "KF-20": "Dela ut på plattformens listsida är täckt av återkallelseformuläret",
  "KF-21": "Administration visar på/av-knappar som databasen alltid nekar",
} as const;

export type KnownIssue = keyof typeof knownIssues;

/** `E2E_FIXED=KF-05,KF-07` prövar en gren som ska ha rättat felen: då måste proven gå igenom. */
const fixed = new Set((process.env.E2E_FIXED ?? "").split(",").map((id) => id.trim()));

export function knownIssue(id: KnownIssue) {
  if (fixed.has(id)) return;
  test.info().annotations.push({ type: "känt fel", description: `${id}: ${knownIssues[id]}` });
  test.fail(true, `${id}: ${knownIssues[id]}`);
}
