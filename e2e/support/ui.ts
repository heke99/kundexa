import { expect, type Page } from "@playwright/test";
import { firstLink, mailTo } from "./services";

export const PASSWORD = "Hemligt-Ord-2026!";

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("E-post").fill(email);
  await page.getByLabel("Lösenord").fill(password);
  await page.getByRole("button", { name: "Logga in" }).click();
}

/** Öppnar inbjudan i mejlet och väljer lösenord, som den inbjudna gör. */
export async function acceptInvitation(page: Page, email: string, password = PASSWORD) {
  const mail = await mailTo(email, "Du är inbjuden till Kundexa");
  await page.goto(firstLink(mail.HTML));
  await expect(page).toHaveURL(/\/change-password/);
  await page.getByLabel("Nytt lösenord", { exact: true }).fill(password);
  await page.getByLabel("Bekräfta nytt lösenord").fill(password);
  await page.getByRole("button", { name: "Aktivera konto" }).click();
}

/** Sidans egna fel- och klarmeddelanden. */
export const notice = (page: Page) => page.locator(".notice, .form-error");

export async function expectMessage(page: Page, text: string | RegExp) {
  await expect(page.locator(".notice").filter({ hasText: text }).first()).toBeVisible();
}

export async function expectError(page: Page, text: string | RegExp) {
  await expect(page.locator(".form-error").filter({ hasText: text }).first()).toBeVisible();
}

/** Kortet (rutan) med en viss rubrik. */
export const card = (page: Page, heading: string | RegExp) =>
  page.locator(".card").filter({ has: page.getByRole("heading", { name: heading }) }).first();
