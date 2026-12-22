// Det som händer efter registreringen: tappat mejl, glömt lösenord och
// tvåstegsinloggning.
import { createHmac, randomUUID } from "node:crypto";
import { knownIssue } from "../support/known-issues";
import { db, firstLink, mailTo, must } from "../support/services";
import { readStack } from "../support/settings.mjs";
import { expect, test, type Page } from "../support/test";
import { acceptInvitation, card, expectMessage, signIn } from "../support/ui";
import { readWorld } from "../support/world";

const world = readWorld();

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

/** Engångskoden en autentiseringsapp visar (RFC 6238). */
function totp(secret: string, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, "").toUpperCase()].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[19] & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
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
    await signIn(page, email);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByLabel("Engångskod")).toBeVisible({ timeout: 5_000 });
  });
});
