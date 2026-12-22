// Det som händer efter registreringen: tappat mejl, glömt lösenord och
// tvåstegsinloggning.
import { randomUUID } from "node:crypto";
import { knownIssue } from "../support/known-issues";
import { saveSecret, totp } from "../support/mfa";
import { db, firstLink, mailTo, must } from "../support/services";
import { readStack } from "../support/settings.mjs";
import { expect, test, type Page } from "../support/test";
import { acceptInvitation, card, enterPassword, expectMessage } from "../support/ui";
import { world } from "../support/world";

async function invite(page: Page, email: string, firstName: string) {
  await page.goto("/app/users");
  const form = card(page, "Skapa användare");
  await form.getByLabel("Förnamn").fill(firstName);
  await form.getByLabel("Efternamn").fill("Testsson");
  await form.getByLabel("E-post").fill(email);
  await form.getByLabel("Roll").selectOption("viewer");
  await form.getByRole("button", { name: "Skapa användare" }).click();
  await expect(page.locator(".notice, .form-error").first()).toBeVisible();
}

test("den som tappat bort sin inbjudan kan få en ny", async ({ as, anonymous }) => {
  knownIssue("KF-02");
  const email = `borttappad.${randomUUID().slice(0, 8)}@e2e.test`;
  const owner = await as("a");
  await invite(owner, email, "Bo");
  await mailTo(email, "Du är inbjuden till Kundexa");
  // Mejlet försvinner, eller länken hinner gå ut. Administratören bjuder in igen.
  const { mailUrl } = readStack();
  await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`, { method: "DELETE" });
  await invite(owner, email, "Bo");
  const person = await anonymous();
  await acceptInvitation(person, email);
  await expect(person).toHaveURL(/\/app$/);
});

test("den som glömt sitt lösenord kan återställa det", async ({ anonymous }) => {
  knownIssue("KF-03");
  const page = await anonymous();
  await page.goto("/login");
  await page.getByRole("link", { name: /glömt/i }).click({ timeout: 5_000 });
  await page.getByLabel("E-post").fill(world.a.people.quality!.email);
  await page.getByRole("button", { name: /skicka|återställ/i }).click();
  await page.goto(firstLink((await mailTo(world.a.people.quality!.email, "Återställ ditt Kundexa-lösenord")).HTML));
  await expect(page.getByLabel("Nytt lösenord", { exact: true })).toBeVisible();
});

test.describe("tvåstegsinloggning", () => {
  test.describe.configure({ mode: "serial" });
  const email = `tvasteg.${randomUUID().slice(0, 8)}@e2e.test`;

  test("användaren kan lägga till en autentiseringsapp", async ({ as, anonymous }) => {
    const owner = await as("a");
    await invite(owner, email, "Mia");
    await expectMessage(owner, "Användaren skapades");
    const page = await anonymous();
    await acceptInvitation(page, email);
    await expect(page).toHaveURL(/\/app$/);
    await page.goto("/mfa");
    await page.getByRole("button", { name: "Lägg till autentiseringsapp" }).click();
    await page.getByText("Lägg till nyckeln manuellt").click();
    const secret = await page.locator("code").innerText();
    saveSecret(email, secret);
    await page.getByLabel("Engångskod").fill(totp(secret));
    await page.getByRole("button", { name: "Verifiera" }).click();
    await expect(page).toHaveURL(/\/app$/);
    const users = await must(db.auth.admin.listUsers({ page: 1, perPage: 1000 }).then(({ data, error }) => ({ data, error })));
    const user = users.users.find((entry) => entry.email === email)!;
    const factors = await must(db.auth.admin.mfa.listFactors({ userId: user.id }));
    expect(factors.factors.map((factor) => factor.status)).toEqual(["verified"]);
  });

  test("nästa inloggning kräver koden", async ({ anonymous }) => {
    knownIssue("KF-04");
    const page = await anonymous();
    await enterPassword(page, email);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByLabel("Engångskod")).toBeVisible({ timeout: 5_000 });
  });
});
