// Det som händer efter registreringen: tappat mejl, glömt lösenord och
// tvåstegsinloggning.
import { randomUUID } from "node:crypto";
import { saveSecret, totp } from "../support/mfa";
import { db, firstLink, mailTo, must } from "../support/services";
import { readStack } from "../support/settings.mjs";
import { expect, test, type Page } from "../support/test";
import { createClient } from "@supabase/supabase-js";
import { PASSWORD, acceptInvitation, card, enterPassword, expectMessage, passMfa, signIn } from "../support/ui";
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

/** Mejlet kom aldrig fram. */
async function loseMail(email: string) {
  await fetch(`${readStack().mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`, { method: "DELETE" });
}

async function resend(page: Page, email: string) {
  await page.goto("/app/users");
  await page.locator(".activity-line", { hasText: email }).first().getByRole("button", { name: "Skicka inbjudan igen" }).click();
}

/** Koden i mejlet och ett nytt lösenord, på den sida som mejlet leder till. */
async function chooseWithCode(page: Page, email: string, password: string) {
  const code = />(\d{6})</.exec((await mailTo(email, "Återställ ditt Kundexa-lösenord")).HTML)?.[1];
  expect(code, "mejlet visar en sexsiffrig kod").toBeTruthy();
  await page.goto("/reset-password");
  await page.getByLabel("E-post").fill(email);
  await page.getByLabel("Engångskod").fill(code!);
  await page.getByLabel("Nytt lösenord").fill(password);
  await page.getByLabel("Bekräfta lösenord").fill(password);
  await page.getByRole("button", { name: "Ändra lösenord" }).click();
  await expect(page).toHaveURL(/\/login/);
}

test("den som tappat bort sin inbjudan kan få en ny", async ({ as, anonymous }) => {
  const email = `borttappad.${randomUUID().slice(0, 8)}@e2e.test`;
  const owner = await as("a");
  await invite(owner, email, "Bo");
  await mailTo(email, "Du är inbjuden till Kundexa");
  // Mejlet försvinner, eller länken hinner gå ut. Administratören skickar igen.
  await loseMail(email);
  await resend(owner, email);
  await expectMessage(owner, "En ny inbjudan har skickats");
  const person = await anonymous();
  await acceptInvitation(person, email);
  await expect(person).toHaveURL(/\/app$/);
});

test("att bjuda in samma person en gång till i formuläret skickar också ett nytt mejl", async ({ as, anonymous }) => {
  const email = `igen.${randomUUID().slice(0, 8)}@e2e.test`;
  const owner = await as("a");
  await invite(owner, email, "Bo");
  await mailTo(email, "Du är inbjuden till Kundexa");
  await loseMail(email);
  await invite(owner, email, "Bo");
  const person = await anonymous();
  await acceptInvitation(person, email);
  await expect(person).toHaveURL(/\/app$/);
});

test("den som öppnat sin inbjudan men inte valt lösenord kommer in med en kod", async ({ as, anonymous }) => {
  const email = `avbruten.${randomUUID().slice(0, 8)}@e2e.test`;
  const owner = await as("a");
  await invite(owner, email, "Bo");
  const first = await anonymous();
  await first.goto(firstLink((await mailTo(email, "Du är inbjuden till Kundexa")).HTML));
  await expect(first).toHaveURL(/\/change-password/);
  // Webbläsaren stängs. Länken är förbrukad.
  await resend(owner, email);
  await expectMessage(owner, "kod för att välja lösenord");
  const person = await anonymous();
  await chooseWithCode(person, email, PASSWORD);
  await signIn(person, email);
  await expect(person).toHaveURL(/\/app$/);
});

test("den som glömt sitt lösenord kan återställa det", async ({ as, anonymous }) => {
  const email = `glomsk.${randomUUID().slice(0, 8)}@e2e.test`;
  await invite(await as("a"), email, "Gun");
  await acceptInvitation(await anonymous(), email);
  const page = await anonymous();
  await page.goto("/login");
  await page.getByRole("link", { name: /glömt/i }).click();
  await page.getByLabel("E-post").fill(email);
  await page.getByRole("button", { name: "Skicka engångskod" }).click();
  await expectMessage(page, "Om kontot finns");
  const chosen = "Ett-Nytt-Ord-2027!";
  await chooseWithCode(page, email, chosen);
  await enterPassword(page, email);
  await expect(page.locator(".form-error"), "det gamla lösenordet gäller inte längre").toBeVisible();
  await signIn(page, email, chosen);
  await expect(page).toHaveURL(/\/app$/);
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
    const page = await anonymous();
    await enterPassword(page, email);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByLabel("Engångskod")).toBeVisible({ timeout: 5_000 });
    // Utan koden nås ingenting, varken sidorna eller databasen.
    await page.goto("/app/customers");
    await expect(page).toHaveURL(/\/mfa/);
    const half = createClient(readStack().apiUrl, readStack().anonKey, { auth: { persistSession: false } });
    await half.auth.signInWithPassword({ email, password: PASSWORD });
    expect((await half.from("tenants").select("id")).data).toEqual([]);
    await passMfa(page, email);
    await expect(page).toHaveURL(/\/app$/);
  });
});
