import { randomUUID } from "node:crypto";
import { createCustomer, insertCustomers, visible, type Customer } from "../support/forms";
import { asUser, db, must, randomPhone, unique } from "../support/services";
import { expect, test } from "../support/test";
import { card, expectError, expectMessage } from "../support/ui";
import { world } from "../support/world";

let customer: Customer;

test.describe("kundkortet", () => {
  test.describe.configure({ mode: "serial" });

  test("säljaren lägger upp en kund", async ({ as }) => {
    const page = await as("a", "sales");
    customer = await createCustomer(page);
    await expect(page.getByRole("heading", { name: customer.name, level: 1 })).toBeVisible();
    const row = await must(db.from("customers").select("tenant_id,phone_e164,assigned_user_id,lifecycle").eq("id", customer.id).single());
    expect(row).toEqual({ tenant_id: world.a.id, phone_e164: customer.phone, assigned_user_id: world.a.people.sales!.userId, lifecycle: "prospect" });
  });

  test("ett felaktigt nummer avvisas med ett begripligt fel", async ({ as }) => {
    const page = await as("a", "sales");
    await page.goto("/app/customers");
    await page.getByText("Lägg till kund").click();
    await page.getByLabel("Namn / företagsnamn").fill(unique("Fel nummer"));
    await page.getByLabel("Telefon").fill("123");
    await page.getByRole("button", { name: "Skapa kund" }).click();
    await expectError(page, "telefonnummer");
  });

  test("uppgifterna går att ändra, och ett felaktigt organisationsnummer stoppas", async ({ as }) => {
    const page = await as("a", "sales");
    await page.goto(`/app/customers/${customer.id}`);
    await page.getByText("Redigera kunduppgifter").click();
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Spara kunduppgifter" }) });
    await form.getByLabel(/^Organisationsnummer/).fill("556677-1234");
    await form.getByRole("button", { name: "Spara kunduppgifter" }).click();
    await expectError(page, "Organisationsnumret är ogiltigt");
    await form.getByLabel(/^Organisationsnummer/).fill("556016-0680");
    await form.getByLabel("Postnummer").fill("211 20");
    await form.getByRole("button", { name: "Spara kunduppgifter" }).click();
    await expectMessage(page, "Kunduppgifterna är sparade");
    const row = await must(db.from("customers").select("organization_number,postal_code,phone_e164").eq("id", customer.id).single());
    expect(row).toEqual({ organization_number: "5560160680", postal_code: "211 20", phone_e164: customer.phone });
  });

  test("anteckningar sparas, ändras och privata syns bara för den som skrev dem", async ({ as }) => {
    const page = await as("a", "sales");
    await page.goto(`/app/customers/${customer.id}`);
    const notes = card(page, "Anteckningar");
    await notes.getByText("Ny anteckning").click();
    await notes.getByLabel("Anteckning", { exact: true }).fill("Vill bli uppringd på förmiddagen");
    await notes.getByLabel("Synlighet").first().selectOption("private");
    await notes.getByRole("button", { name: "Spara", exact: true }).click();
    await expect(notes.locator("p", { hasText: "Vill bli uppringd på förmiddagen" })).toBeVisible();
    const note = await must(db.from("notes").select("id").eq("customer_id", customer.id).single());
    expect(await visible(await asUser(world.a.people.team_lead!), "notes", note.id)).toBe(false);

    await page.goto(`/app/customers/${customer.id}`);
    await notes.getByText("Redigera eller arkivera").click();
    await notes.getByLabel("Text").fill("Vill bli uppringd på eftermiddagen");
    await notes.getByRole("button", { name: "Spara ny version" }).click();
    await expect(page).toHaveURL(/note=updated/);
    await notes.getByText("Redigera eller arkivera").click();
    await notes.getByRole("button", { name: "Arkivera" }).click();
    await expect(page).toHaveURL(/note=archived/);
    await expect(notes.locator("p", { hasText: "Vill bli uppringd" })).toHaveCount(0);
  });

  test("en uppgift går att lägga på kunden och syns under Aktiviteter", async ({ as }) => {
    const page = await as("a");
    await page.goto(`/app/customers/${customer.id}`);
    const title = unique("Skicka offert");
    await page.getByText("Ny aktivitet").click();
    await page.getByLabel("Aktivitet", { exact: true }).fill(title);
    await page.getByRole("button", { name: "Skapa aktivitet" }).click();
    await expect(page.getByText(title)).toBeVisible();
    await page.goto("/app/activities");
    await expect(page.getByText(title)).toBeVisible();
  });

  test("kunden hittas på namn", async ({ as }) => {
    const page = await as("a", "sales");
    await page.goto(`/app/customers?q=${encodeURIComponent(customer.name)}`);
    await expect(page.getByRole("link", { name: customer.name })).toBeVisible();
  });

  test("kunden hittas på telefonnummer, som sökrutan lovar", async ({ as }) => {
    const page = await as("a", "sales");
    await page.goto("/app/customers");
    await page.getByPlaceholder("Sök namn, nummer eller e-post").fill(customer.phone);
    await page.getByRole("button", { name: "Sök" }).click();
    await expect(page).toHaveURL(/q=/);
    await expect(page.getByRole("link", { name: customer.name })).toBeVisible();
  });

  test("kunden hittas hur nummer, e-post och organisationsnummer än skrivs", async ({ as }) => {
    const page = await as("a");
    const [other] = await insertCustomers(world.a.id, 1);
    const name = `${other.name} (publ), Åre`;
    await db.from("customers").update({ display_name: name, organization_number: "5560160680" }).eq("id", other.id).throwOnError();
    const local = other.phone.replace("+46", "0");
    for (const term of [local, `${local.slice(0, 3)}-${local.slice(3, 6)} ${local.slice(6)}`, other.phone.replace("+", "00"), other.email, "556016-0680", "(publ), Åre"]) {
      await page.goto(`/app/customers?q=${encodeURIComponent(term)}`);
      await expect(page.getByRole("link", { name }), term).toBeVisible();
    }
    await page.goto(`/app/customers?q=${encodeURIComponent("finns inte alls")}`);
    await expect(page.getByText("Ingen kund hittades")).toBeVisible();
    // Samma sökning från ett annat företag ger ingenting.
    const outsider = await as("b");
    await outsider.goto(`/app/customers?q=${encodeURIComponent(local)}`);
    await expect(outsider.getByText("Ingen kund hittades")).toBeVisible();
  });

  test("ett annat företag kan varken se eller ändra kunden", async ({ as }) => {
    const outsider = await asUser(world.b.people.owner!);
    expect(await visible(outsider, "customers", customer.id)).toBe(false);
    const { data } = await outsider.from("customers").update({ display_name: "Kapad" }).eq("id", customer.id).select("id");
    expect(data).toEqual([]);
    const page = await as("b");
    await page.goto(`/app/customers/${customer.id}`);
    await expect(page.getByText(customer.name)).toHaveCount(0);
    const row = await must(db.from("customers").select("display_name").eq("id", customer.id).single());
    expect(row.display_name).toBe(customer.name);
  });

  test("en säljare i samma företag ser inte kollegans kund, men teamledaren gör det", async () => {
    expect(await visible(await asUser(world.a.people.sales2!), "customers", customer.id)).toBe(false);
    expect(await visible(await asUser(world.a.people.admin!), "customers", customer.id)).toBe(true);
  });

  test("den som bara får läsa har ingen knapp för att skapa kunder", async ({ as }) => {
    const page = await as("a", "viewer");
    await page.goto("/app/customers");
    await expect(page.getByText("Din roll kan läsa kunder men inte skapa nya")).toBeVisible();
    const viewer = await asUser(world.a.people.viewer!);
    const { error } = await viewer.from("customers").insert({ tenant_id: world.a.id, customer_type: "company", display_name: "Olovlig" });
    expect(error?.message).toContain("row-level security");
  });
});

test("samma nummer ger samma kundkort när säljaren skriver in det i ringvyn", async ({ as }) => {
  const page = await as("a", "sales");
  const phone = randomPhone();
  const name = unique("Prospekt");
  const open = async () => {
    await page.goto("/app/dialer");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Matcha och öppna" }) });
    if (!(await form.isVisible())) await page.locator("details", { has: form }).locator("summary").first().click();
    await form.locator('[name="display_name"]').fill(name);
    await form.locator('[name="phone"]').fill(phone);
    await form.getByRole("button", { name: "Matcha och öppna" }).click();
    await expect(page).toHaveURL(/\/app\/customers\/[0-9a-f-]{36}/);
    return page.url().match(/customers\/([0-9a-f-]{36})/)![1];
  };
  expect(await open()).toBe(await open());
});

test("en kontaktspärr stoppar kundens alla kanaler", async ({ as }) => {
  const page = await as("a", "sales");
  const blocked = await createCustomer(page);
  await page.getByText("Spärra kunden…").click();
  await page.getByLabel("Orsak").fill("Vill inte bli kontaktad");
  await page.getByRole("button", { name: "Spärra kunden", exact: true }).click();
  await expect.poll(async () => (await must(db.from("customers").select("do_not_call,do_not_sms,do_not_email").eq("id", blocked.id).single()))).toEqual({ do_not_call: true, do_not_sms: true, do_not_email: true });
  await page.goto(`/app/customers/${blocked.id}`);
  await expect(page.getByRole("heading", { name: "Ring kunden" })).toHaveCount(0);
});

test("en NIX-spärr följer numret till ett kundkort som skapas senare", async ({ as }) => {
  const page = await as("a", "sales");
  const first = await createCustomer(page, { type: "person" });
  await page.getByText("Spärra kunden…").click();
  await page.getByRole("button", { name: "Registrera som NIX" }).click();
  await expectMessage(page, "registrerat som NIX");
  const second = await createCustomer(page, { type: "person", phone: first.phone, name: unique("Samma nummer") });
  const policy = await must(db.rpc("evaluate_contact_policy_for_tenant", { p_tenant_id: world.a.id, p_customer_id: second.id, p_channel: "call" }));
  expect(policy).toMatchObject({ allowed: false, reason: expect.stringMatching(/compliance_block|customer_channel_block/) });
});

test("API:t skapar en kund en gång per nyckel och följer nyckelns rättigheter", async ({ as, request }) => {
  const page = await as("a");
  await page.goto("/app");
  const issue = async (scopes: string[]) => page.evaluate(async (wanted) => {
    const response = await fetch("/api/v1/api-keys", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "E2E", scopes: wanted }) });
    return { status: response.status, key: ((await response.json()) as { key: string }).key };
  }, scopes);
  const write = await issue(["customers:read", "customers:write"]);
  expect(write.status).toBe(201);
  const body = { customer_type: "company", display_name: unique("API-kund"), phone: randomPhone(), idempotency_key: randomUUID() };
  const headers = { authorization: `Bearer ${write.key}` };
  const first = await request.post("/api/v1/customers", { headers, data: body });
  const again = await request.post("/api/v1/customers", { headers, data: body });
  expect([first.status(), again.status()]).toEqual([201, 200]);
  const rows = await must(db.from("customers").select("id,tenant_id").eq("display_name", body.display_name));
  expect(rows).toHaveLength(1);
  expect(rows[0].tenant_id).toBe(world.a.id);

  const readOnly = await issue(["customers:read"]);
  const denied = await request.post("/api/v1/customers", { headers: { authorization: `Bearer ${readOnly.key}` }, data: { ...body, idempotency_key: randomUUID() } });
  expect(denied.status()).toBe(403);
  expect((await request.get("/api/v1/customers", { headers: { authorization: "Bearer kx_live_fel" } })).status()).toBe(401);
});
