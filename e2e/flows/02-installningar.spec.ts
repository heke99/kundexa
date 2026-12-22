// Det en administratör ställer in innan företaget kan ringa och skicka avtal.
// Samtals-, avtals- och SMS-flödena bygger på det här.
import { db, must, waitForProviderRequest } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { card, expectMessage } from "../support/ui";
import { readWorld } from "../support/world";

const world = readWorld();
test.describe.configure({ mode: "serial" });

async function enableFeature(page: Page, label: string) {
  await page.goto("/app/admin");
  const row = page.locator(".activity-line").filter({ has: page.locator("strong", { hasText: new RegExp(`^${label}$`) }) });
  await row.getByRole("button", { name: "Aktivera" }).click();
  await expect(row.getByRole("button", { name: "Stäng av" })).toBeVisible();
}

for (const company of ["a", "b"] as const) {
  test(`företag ${company.toUpperCase()}: administratören slår på samtal och SMS`, async ({ as }) => {
    const page = await as(company);
    for (const label of ["Utgående samtal", "Utgående SMS", "Avtalsutskick via SMS"]) await enableFeature(page, label);
    const features = await must(db.from("tenant_features").select("feature_key").eq("tenant_id", world[company].id).eq("enabled", true));
    expect(features.map((row) => row.feature_key)).toEqual(expect.arrayContaining(["outbound_calls", "outbound_sms", "contract_delivery_sms", "outbound_email", "contract_delivery_email"]));
  });

  test(`företag ${company.toUpperCase()}: plattformsägaren hyr ett nummer åt företaget`, async ({ as }) => {
    const page = await as("platform");
    await page.goto("/app/platform");
    const rental = card(page, "Hyr nummer åt ett företag");
    await rental.locator("select").first().selectOption(world[company].id);
    await rental.getByRole("button", { name: /Sök|Visa/ }).click();
    await rental.getByRole("button", { name: /^Hyr/ }).first().click();
    await rental.getByRole("button", { name: /^Ja, hyr/ }).click();
    await expect(page.getByText("Spara numrets callback-token nu")).toBeVisible();
    const numbers = await must(db.from("phone_numbers").select("number_e164,supports_voice,supports_sms,status").eq("tenant_id", world[company].id));
    expect(numbers).toEqual([expect.objectContaining({ supports_voice: true, supports_sms: true, status: "active" })]);
  });

  test(`företag ${company.toUpperCase()}: telefonipolicy och förvalt nummer`, async ({ as }) => {
    const page = await as(company);
    await page.goto("/app/integrations");
    const policy = card(page, "Telefonipolicy");
    await policy.getByLabel("Telefoni aktiv för företaget").check();
    await policy.getByLabel("Automatisk dialer aktiv").check();
    await policy.getByLabel("Tillåtet från").fill("00:00");
    await policy.getByLabel("Tillåtet till").fill("23:59");
    await policy.getByRole("button", { name: "Spara telefonipolicy" }).click();
    await expectMessage(page, "Telefonipolicyn är sparad");
    const number = await must(db.from("phone_numbers").select("id").eq("tenant_id", world[company].id).single());
    const caller = card(page, "Utgående nummer");
    await caller.getByLabel("Företagets förvalda nummer").selectOption(number.id);
    await caller.getByRole("button", { name: "Spara utgående nummer" }).click();
    await expectMessage(page, "Det utgående numret är sparat");
    // Ringtiderna för försäljningssamtal till privatpersoner och företag ligger
    // även i compliance-inställningen, som saknar formulär. Testerna ska gå att
    // köra alla dagar och tider.
    const settings = await must(db.from("tenant_settings").select("compliance").eq("tenant_id", world[company].id).single());
    const { error } = await db.from("tenant_settings").update({ compliance: { ...settings.compliance, allowed_call_isodow: [1, 2, 3, 4, 5, 6, 7], call_start_local: "00:00", call_end_local: "24:00" } }).eq("tenant_id", world[company].id);
    expect(error).toBeNull();
  });

  test(`företag ${company.toUpperCase()}: SMS och e-post ansluts`, async ({ as }) => {
    const page = await as(company);
    await page.goto("/app/integrations");
    await card(page, /^SMS$/).getByRole("button", { name: "Spara" }).click();
    await expectMessage(page, "SMS-inställningarna är sparade");
    await card(page, "E-post och Resend").getByRole("button", { name: "Registrera leveranskvitton automatiskt" }).click();
    await expectMessage(page, "Webhooken är registrerad");
    const webhook = await waitForProviderRequest({ host: "api.resend.com", path: "/webhooks" });
    expect(webhook.unexpected).toBe(false);
  });

  test(`företag ${company.toUpperCase()}: screeningpolicy och juridisk avsändare`, async ({ as }) => {
    const page = await as(company);
    await page.goto("/app/compliance");
    await page.getByLabel("NIX-kontroll").selectOption("pre_screened_source");
    await page.getByLabel("Rättslig grund för marknadsföring").fill("");
    await page.getByRole("button", { name: "Spara screeningpolicy" }).click();
    await expect(page).toHaveURL(/error=/);
    await page.goto("/app/compliance");
    await page.getByLabel("NIX-kontroll").selectOption("pre_screened_source");
    await page.getByLabel("Rättslig grund för marknadsföring").fill("Berättigat intresse, NIX-tvättad källa");
    await page.getByRole("button", { name: "Spara screeningpolicy" }).click();
    await expect(page).toHaveURL(/message=/);

    await page.goto("/app/admin");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Lägg till juridiskt bolag" }) });
    await form.getByLabel("Juridiskt namn").fill(`${world[company].name} Avtal AB`);
    await form.getByLabel("Organisationsnummer").fill("556016-0680");
    await form.getByLabel("Adress").fill("Storgatan 1");
    await form.getByLabel("Postnummer").fill("211 20");
    await form.getByLabel("Ort").fill("Malmö");
    await form.getByLabel("E-post").fill(`svar.${company}@foretag.test`);
    await form.getByLabel("Använd som standardpart i nya avtal").check();
    await form.getByRole("button", { name: "Lägg till juridiskt bolag" }).click();
    await expect(page.getByText(`${world[company].name} Avtal AB`).first()).toBeVisible();
    const entities = await must(db.from("tenant_legal_entities").select("legal_name").eq("tenant_id", world[company].id).eq("is_default", true));
    expect(entities).toEqual([{ legal_name: `${world[company].name} Avtal AB` }]);
  });
}
