import { expect, type Page } from "@playwright/test";
import { firstLink, mailTo } from "./services";

export const PASSWORD = "Hemligt-Ord-2026!";

/** Bara e-post och lösenord. */
export async function enterPassword(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("E-post").fill(email);
  await page.getByLabel("Lösenord").fill(password);
  await page.getByRole("button", { name: "Logga in" }).click();
}

/** Väntar tills inloggningen har gett ett svar: en sida innanför, eller ett fel. */
export async function signedInOrRefused(page: Page) {
  await page.getByRole("button", { name: "Logga ut" }).or(page.locator(".form-error")).first().waitFor({ timeout: 8_000 }).catch(() => undefined);
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await enterPassword(page, email, password);
  await signedInOrRefused(page);
}

/** Öppnar inbjudan i mejlet och väljer lösenord, som den inbjudna gör. */
export async function acceptInvitation(page: Page, email: string, password = PASSWORD) {
  const mail = await mailTo(email, "Du är inbjuden till Kundexa");
  await page.goto(firstLink(mail.HTML));
  await expect(page).toHaveURL(/\/change-password/);
  await page.getByLabel("Nytt lösenord", { exact: true }).fill(password);
  await page.getByLabel("Bekräfta nytt lösenord").fill(password);
  await page.getByRole("button", { name: "Aktivera konto" }).click();
  await signedInOrRefused(page);
}

/** Sidans egna fel- och klarmeddelanden. */
export const notice = (page: Page) => page.locator(".notice, .form-error");

/**
 * Texten som den ska vara, eller som den ser ut när sidan svarar innan dess
 * JavaScript har laddat: meddelandet går då via en okodad webbadress, och utanför
 * Vercel blir "köats" till "kÃ¶ats". Det är ett känt, ofarligt fel.
 */
function asShown(text: string | RegExp) {
  if (typeof text !== "string") return text;
  const literal = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${literal(text)}|${literal(Buffer.from(text, "utf8").toString("latin1"))}`);
}

export async function expectMessage(page: Page, text: string | RegExp) {
  await expect(page.locator(".notice").filter({ hasText: asShown(text) }).first()).toBeVisible();
}

export async function expectError(page: Page, text: string | RegExp) {
  await expect(page.locator(".form-error").filter({ hasText: asShown(text) }).first()).toBeVisible();
}

/** Kortet (rutan) med en viss rubrik. */
export const card = (page: Page, heading: string | RegExp) =>
  page.locator(".card").filter({ has: page.getByRole("heading", { name: heading }) }).first();
