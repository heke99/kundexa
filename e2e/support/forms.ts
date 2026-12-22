// Vägar genom gränssnittet som flera flöden behöver.
import type { SupabaseClient } from "@supabase/supabase-js";
import { db, must, randomPhone, unique } from "./services";
import { expect, type Page } from "./test";
import { card, expectMessage } from "./ui";

export type Customer = { id: string; name: string; phone: string; email: string };

/** Lägger upp en kund på kundsidan. */
export async function createCustomer(page: Page, input: Partial<Omit<Customer, "id">> & { type?: "company" | "person" } = {}): Promise<Customer> {
  const name = input.name ?? unique("Kund");
  const phone = input.phone ?? randomPhone();
  const email = input.email ?? `${name.toLowerCase().replace(/[^a-z0-9]+/g, ".")}@kund.test`;
  await page.goto("/app/customers");
  await page.getByText("Lägg till kund").click();
  const form = card(page, "Ny kund");
  await form.getByLabel("Kundtyp").selectOption(input.type ?? "company");
  await form.getByLabel("Namn / företagsnamn").fill(name);
  await form.getByLabel("Telefon").fill(phone);
  await form.getByLabel("E-post").fill(email);
  await form.getByLabel("Ort").fill("Malmö");
  await form.getByRole("button", { name: "Skapa kund" }).click();
  await expect(page).toHaveURL(/\/app\/customers\/[0-9a-f-]{36}/);
  return { id: page.url().match(/customers\/([0-9a-f-]{36})/)![1], name, phone, email };
}

/** Kunder direkt i databasen, för tester som handlar om något annat än kundsidan. */
export async function insertCustomers(tenantId: string, count: number): Promise<Customer[]> {
  const rows = Array.from({ length: count }, () => {
    const name = unique("Kund");
    return { tenant_id: tenantId, customer_type: "company" as const, display_name: name, company_name: name, phone_e164: randomPhone(), email: `${name.toLowerCase().replace(" ", ".")}@kund.test`, city: "Malmö" };
  });
  const saved = await must(db.from("customers").insert(rows).select("id,display_name,phone_e164,email"));
  return saved.map((row) => ({ id: row.id, name: row.display_name, phone: row.phone_e164, email: row.email }));
}

/** Skapar en lista, aktiverar den och tillåter samtal dygnet runt alla dagar. */
export async function createActiveList(page: Page, input: { name?: string; team?: string; mode?: "manual" | "automatic" } = {}) {
  const name = input.name ?? unique("Lista");
  await page.goto("/app/lists");
  const form = card(page, "Ny lista");
  await form.getByLabel("Listnamn").fill(name);
  if (input.team) await form.getByLabel("Team").selectOption({ label: input.team });
  await form.getByLabel("Ringläge").selectOption(input.mode ?? "manual");
  await form.getByLabel("Ring från").fill("00:00");
  await form.getByLabel("Ring till").fill("23:59");
  await form.getByRole("button", { name: "Skapa och konfigurera" }).click();
  await expect(page).toHaveURL(/\/app\/lists\/[0-9a-f-]{36}/);
  const id = page.url().match(/lists\/([0-9a-f-]{36})/)![1];
  const settings = page.locator("form").filter({ has: page.getByRole("button", { name: "Spara inställningar" }) });
  await settings.getByLabel("Status").selectOption("active");
  for (const day of ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"]) await settings.getByLabel(day, { exact: true }).check();
  await settings.getByRole("button", { name: "Spara inställningar" }).click();
  await expect(page).toHaveURL(/saved=1/);
  return { id, name };
}

export async function addToList(page: Page, listId: string, customers: Customer[]) {
  await page.goto(`/app/lists/${listId}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Lägg till valda" }) });
  for (const customer of customers) {
    await form.getByLabel(/^Sök prospekt/).fill(customer.phone);
    await form.locator("label.check-row", { hasText: customer.name }).getByRole("checkbox").first().check();
  }
  await form.getByRole("button", { name: "Lägg till valda" }).click();
  await expect(page).toHaveURL(/saved=1/);
}

export async function shareWithTeam(page: Page, listId: string, teamId: string) {
  await page.goto(`/app/lists/${listId}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Spara delning" }) });
  await form.locator(`input[name="team_ids"][value="${teamId}"]`).check();
  await form.getByRole("button", { name: "Spara delning" }).click();
  await expectMessage(page, "Listan är delad");
}

/** Vad användaren ser av en rad när RLS får bestämma. */
export async function visible(client: SupabaseClient, table: string, id: string) {
  const { data, error } = await client.from(table).select("id").eq("id", id);
  if (error) throw error;
  return data.length === 1;
}
