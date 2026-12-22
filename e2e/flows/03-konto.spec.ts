// Det som händer efter registreringen: tappat mejl, glömt lösenord och inloggning
// med bara e-post och lösenord.
import { randomUUID } from "node:crypto";
import { asUser, db, firstLink, mailTo, must } from "../support/services";
import { readStack } from "../support/settings.mjs";
import { expect, test, type Page } from "../support/test";
import { PASSWORD, acceptInvitation, card, enterPassword, expectMessage, signIn } from "../support/ui";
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
  // Inloggningen har också ett fält som heter E-post.
  await expect(page.getByRole("heading", { name: "Glömt lösenord" })).toBeVisible();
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

test("en administratör loggar in med bara e-post och lösenord", async ({ anonymous }) => {
  const page = await anonymous();
  await signIn(page, world.a.people.owner!.email);
  await expect(page).toHaveURL(/\/app$/);
  await page.goto("/app/users");
  await expect(page).toHaveURL(/\/app\/users/);
  expect((await page.goto("/mfa"))?.status(), "sidan för koden finns inte").toBe(404);
  // Databasen frågar inte heller efter något mer än lösenordet.
  const owner = await asUser(world.a.people.owner!);
  expect((await must(owner.from("tenants").select("id"))).map((tenant) => tenant.id)).toEqual([world.a.id]);
});
