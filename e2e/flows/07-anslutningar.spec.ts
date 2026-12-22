// Kontroller av företagets inställningar och anslutningar.
import { knownIssue } from "../support/known-issues";
import { asUser, db, must, nextProviderAnswer, randomPhone, sentEmail, waitForProviderRequest } from "../support/services";
import { expect, test } from "../support/test";
import { card, expectError, expectMessage } from "../support/ui";
import { readWorld } from "../support/world";

const world = readWorld();

test("av/på-knapparna under Administration går att klicka på en bärbar dator", async ({ as }) => {
  knownIssue("KF-06");
  const page = await as("b");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/app/admin");
  await expect(card(page, "Funktionsspärrar")).toBeVisible();
  const covered = await card(page, "Funktionsspärrar").locator("form button").evaluateAll((buttons) => buttons.filter((button) => {
    button.scrollIntoView({ block: "center" });
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !(top === button || button.contains(top));
  }).length);
  expect(covered).toBe(0);
});

test("varje av/på-knapp under Administration går att använda", async ({ as }) => {
  knownIssue("KF-21");
  const page = await as("b");
  await page.goto("/app/admin");
  const shown = await card(page, "Funktionsspärrar").locator('input[name="feature_key"]').evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value));
  expect(shown.length).toBeGreaterThan(5);
  const saved = await must(db.from("tenant_features").select("feature_key,enabled").eq("tenant_id", world.b.id));
  // Samma anrop som knappen gör, men med nuvarande värde så att inget ändras.
  const admin = await asUser(world.b.people.owner!);
  const refused: string[] = [];
  for (const key of shown) {
    const { error } = await admin.rpc("set_tenant_feature", { p_feature_key: key, p_enabled: saved.find((row) => row.feature_key === key)!.enabled, p_configuration: {} });
    if (error) refused.push(`${key}: ${error.message}`);
  }
  expect(refused).toEqual([]);
});

test("testmejlet når den som trycker, och ett fel från Resend visas i klartext", async ({ as }) => {
  const page = await as("a");
  await page.goto("/app/integrations");
  await page.getByRole("button", { name: "Skicka testmeddelande" }).click();
  await expectMessage(page, "Testmejlet skickades");
  const mail = await sentEmail(world.a.people.owner!.email);
  expect(mail.subject).toContain("test av Resend-anslutning");
  await nextProviderAnswer({ host: "api.resend.com", path: "/emails", contains: world.a.people.owner!.email, status: 403, body: { message: "Domänen är inte verifierad" } });
  await page.getByRole("button", { name: "Skicka testmeddelande" }).click();
  await expectError(page, "Domänen är inte verifierad");
});

test("testsamtalet läggs från företagets nummer", async ({ as }) => {
  const page = await as("a");
  await page.goto("/app/integrations");
  const destination = randomPhone();
  await page.getByLabel("Ring till", { exact: true }).fill(destination);
  await page.getByRole("button", { name: "Ring testsamtal" }).click();
  await expectMessage(page, "Testsamtalet är lagt");
  const number = await must(db.from("phone_numbers").select("number_e164").eq("tenant_id", world.a.id).single());
  const call = await waitForProviderRequest({ host: "calling.api.sinch.com", path: "/callouts", contains: destination });
  expect(JSON.stringify(call.body)).toContain(number.number_e164);
});

test("valet att radera inspelningar hos leverantören sparas", async ({ as }) => {
  knownIssue("KF-07");
  const page = await as("b");
  await page.goto("/app/integrations");
  const policy = card(page, "Telefonipolicy");
  await policy.getByLabel("Radera även hos telefonitjänsten").check();
  await policy.getByRole("button", { name: "Spara telefonipolicy" }).click();
  await expectMessage(page, "Telefonipolicyn är sparad");
  await page.goto("/app/integrations");
  await expect(policy.getByLabel("Radera även hos telefonitjänsten")).toBeChecked({ timeout: 3_000 });
});

test("säljaren kommer inte åt företagets inställningar", async ({ as }) => {
  const page = await as("a", "sales");
  const buttons = { "/app/integrations": "Spara telefonipolicy", "/app/admin": "Lägg till juridiskt bolag", "/app/compliance": "Spara screeningpolicy", "/app/platform": "Skapa tenant och ägare" };
  for (const [path, button] of Object.entries(buttons)) {
    await page.goto(path);
    await expect(page.locator("body")).not.toBeEmpty();
    await expect(page.getByRole("button", { name: button })).toHaveCount(0);
  }
});
