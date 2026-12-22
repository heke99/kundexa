// Fel som finns i produkten i dag. Testet beskriver hur det ska fungera och
// förväntas därför misslyckas. När felet är rättat blir testet rött med
// "Expected to fail, but passed": ta då bort raden här och anropet i testet.
import { test } from "@playwright/test";

/** Just nu finns inga kända fel. Lägg till som `"KF-24": "Vad som är fel"`. */
export const knownIssues: Record<string, string> = {};

export type KnownIssue = keyof typeof knownIssues;

/** `E2E_FIXED=KF-05,KF-07` prövar en gren som ska ha rättat felen: då måste proven gå igenom. */
const fixed = new Set((process.env.E2E_FIXED ?? "").split(",").map((id) => id.trim()));

export function knownIssue(id: KnownIssue) {
  if (fixed.has(id)) return;
  test.info().annotations.push({ type: "känt fel", description: `${id}: ${knownIssues[id]}` });
  test.fail(true, `${id}: ${knownIssues[id]}`);
}
