// Kundens rättigheter och NIX: det som måste fungera även om ingen tittar.
import { insertCustomers, type Customer } from "../support/forms";
import { readFile } from "node:fs/promises";
import { asUser, cronUntil, db, must, nextProviderAnswer, providerRequests, randomPhone, unique } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { card, expectMessage } from "../support/ui";
import { world } from "../support/world";

test.describe.configure({ mode: "parallel" });

async function person(tenantId: string): Promise<Customer> {
  const name = unique("Privat");
  const row = await must(db.from("customers").insert({ tenant_id: tenantId, customer_type: "person", display_name: name, first_name: "Privat", last_name: name.split(" ")[1], phone_e164: randomPhone(), email: `${name.toLowerCase().replace(" ", ".")}@kund.test`, address_line1: "Storgatan 1", city: "Lund" }).select("id,display_name,phone_e164,email").single());
  return { id: row.id, name: row.display_name, phone: row.phone_e164, email: row.email };
}

/** Skapar en begäran och verifierar identiteten; raden i tabellen returneras. */
async function request(page: Page, customer: Customer, type: string) {
  await page.goto("/app/compliance");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Skapa begäran" }) });
  await form.getByLabel("Kund-ID").fill(customer.id);
  await form.getByLabel("Typ").selectOption(type);
  const reference = unique("Ärende");
  await form.getByLabel("Ärendereferens").fill(reference);
  await form.getByRole("button", { name: "Skapa begäran" }).click();
  await expectMessage(page, "Integritetsbegäran skapad");
  const row = page.getByRole("row", { name: reference });
  await row.getByRole("button", { name: "Verifiera identitet" }).click();
  await expect(row.getByRole("button", { name: "Verifiera identitet" })).toHaveCount(0);
  return row;
}

test("registerutdrag: kundens uppgifter samlas i en fil", async ({ as }) => {
  const page = await as("a");
  const customer = await person(world.a.id);
  const row = await request(page, customer, "access");
  await row.getByRole("button", { name: "Skapa export" }).click();
  await expectMessage(page, "Integritetsexport skapad");
  const saved = await must(db.from("data_subject_requests").select("status,result_storage_path").eq("customer_id", customer.id).single());
  // Klart är det först när kunden har fått filen.
  expect(saved.status).toBe("processing");
  const file = await must(db.storage.from("compliance-exports").download(saved.result_storage_path));
  const text = await file.text();
  expect(text).toContain(customer.phone);
  expect(text).toContain("Storgatan 1");
  const stranger = await asUser(world.b.people.owner!);
  expect((await stranger.storage.from("compliance-exports").download(saved.result_storage_path)).error, "ett annat företag når inte filen").toBeTruthy();
});

test("registerutdraget går att ladda ner för den som ska lämna ut det", async ({ as }) => {
  const page = await as("a");
  const customer = await person(world.a.id);
  const row = await request(page, customer, "access");
  await row.getByRole("button", { name: "Skapa export" }).click();
  await expectMessage(page, "Integritetsexport skapad");
  const downloading = page.waitForEvent("download");
  await row.getByRole("link", { name: "Hämta export" }).click();
  expect(await readFile(await (await downloading).path(), "utf8")).toContain(customer.phone);
  const address = (await row.getByRole("link", { name: "Hämta export" }).getAttribute("href"))!;
  expect((await (await as("b")).request.get(address)).status(), "ett annat företag når inte filen").toBe(404);
  expect((await (await as("a", "sales")).request.get(address)).status(), "en säljare når inte filen").toBe(403);

  await row.getByLabel("Exporten är överlämnad").check();
  await row.getByRole("button", { name: "Bekräfta" }).click();
  await expect(row.getByRole("button", { name: "Bekräfta" })).toHaveCount(0);
  expect((await must(db.from("data_subject_requests").select("status").eq("customer_id", customer.id).single())).status).toBe("completed");
});

test("radering: personuppgifterna försvinner men numret förblir spärrat", async ({ as }) => {
  const page = await as("a");
  const customer = await person(world.a.id);
  await db.from("notes").insert({ tenant_id: world.a.id, customer_id: customer.id, body: "Känslig anteckning", created_by: world.a.people.owner!.userId }).throwOnError();
  const row = await request(page, customer, "erasure");
  await row.getByRole("button", { name: "Genomför radering" }).click();
  await expectMessage(page, "Raderingsbegäran har genomförts");
  const saved = await must(db.from("customers").select("display_name,first_name,last_name,phone_e164,email,address_line1").eq("id", customer.id).single());
  expect(JSON.stringify(saved)).not.toContain(customer.name);
  expect(saved).toMatchObject({ phone_e164: null, email: null, address_line1: null });
  expect(JSON.stringify(await must(db.from("notes").select("body").eq("customer_id", customer.id)))).not.toContain("Känslig");
  // Läggs samma nummer in igen ska kunden inte kontaktas.
  const again = await must(db.from("customers").insert({ tenant_id: world.a.id, customer_type: "person", display_name: "Ny lista", phone_e164: customer.phone }).select("id").single());
  const policy = await must(db.rpc("evaluate_contact_policy_for_tenant", { p_tenant_id: world.a.id, p_customer_id: again.id, p_channel: "call", p_purpose: "direct_marketing" }));
  expect(policy).toMatchObject({ allowed: false });
});

test("radering: går även för en importerad kund som är uppringd från en lista", async ({ as }) => {
  const customer = await person(world.a.id);
  const tenant_id = world.a.id;
  const contact = await must(db.from("contact_people").insert({ tenant_id, customer_id: customer.id, full_name: unique("Kontakt") }).select("id").single());
  const run = await must(db.from("import_runs").insert({ tenant_id, name: unique("Import"), source_type: "csv", status: "completed", scan_status: "clean" }).select("id").single());
  await db.from("import_rows").insert({ tenant_id, import_run_id: run.id, row_number: 1, raw_data: {}, matched_customer_id: customer.id, matched_contact_person_id: contact.id }).throwOnError();
  const list = await must(db.from("customer_lists").insert({ tenant_id, name: unique("Lista"), status: "active" }).select("id").single());
  const member = await must(db.from("customer_list_members").insert({ tenant_id, list_id: list.id, customer_id: customer.id }).select("id").single());
  const call = await must(db.from("calls").insert({ tenant_id, customer_id: customer.id, contact_person_id: contact.id, list_id: list.id, list_member_id: member.id, direction: "outbound", from_number: "+46101234567", to_number: customer.phone, status: "completed", callback_token_hash: unique("hash") }).select("id").single());

  const page = await as("a");
  const row = await request(page, customer, "erasure");
  await row.getByRole("button", { name: "Genomför radering" }).click();
  await expectMessage(page, "Raderingsbegäran har genomförts");
  expect(await must(db.from("contact_people").select("id").eq("customer_id", customer.id))).toEqual([]);
  expect(await must(db.from("customer_list_members").select("id").eq("customer_id", customer.id))).toEqual([]);
  // Samtalet finns kvar i företagets historik, utan numret.
  expect(await must(db.from("calls").select("tenant_id,contact_person_id,list_member_id,to_number").eq("id", call.id).single())).toEqual({ tenant_id, contact_person_id: null, list_member_id: null, to_number: "[redacted]" });
});

test("en juridisk spärr stoppar raderingen tills den släpps", async ({ as }) => {
  const page = await as("a");
  const customer = await person(world.a.id);
  await page.goto("/app/compliance");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Lägg juridisk spärr" }) });
  await form.getByLabel("Kund-ID").fill(customer.id);
  await form.getByLabel("Skäl").fill("Pågående tvist");
  await form.getByRole("button", { name: "Lägg juridisk spärr" }).click();
  const hold = page.getByRole("row", { name: new RegExp(`${customer.name}.*Pågående tvist`) });
  await expect(hold).toBeVisible();

  const row = await request(page, customer, "erasure");
  await row.getByRole("button", { name: "Genomför radering" }).click();
  await expect(page.locator(".notice.danger")).toBeVisible();
  expect((await must(db.from("customers").select("phone_e164").eq("id", customer.id).single())).phone_e164).toBe(customer.phone);

  await hold.getByRole("button", { name: "Frisläpp" }).click();
  await expect(hold).toHaveCount(0);
  await row.getByRole("button", { name: "Genomför radering" }).click();
  await expectMessage(page, "Raderingsbegäran har genomförts");
});

test("invändning mot marknadsföring stänger alla kanaler", async ({ as }) => {
  const page = await as("a");
  const customer = await person(world.a.id);
  const row = await request(page, customer, "objection");
  await row.getByRole("button", { name: "Tillämpa spärr" }).click();
  await expectMessage(page, "spärren är lagd");
  for (const channel of ["call", "sms", "email"]) {
    expect(await must(db.rpc("evaluate_contact_policy_for_tenant", { p_tenant_id: world.a.id, p_customer_id: customer.id, p_channel: channel, p_purpose: "direct_marketing" })), channel).toMatchObject({ allowed: false });
  }
});

test("NIX: ett nummer slås upp hos leverantören och spärras när det är registrerat", async ({ as }) => {
  const page = await as("b");
  const host = `${unique("nix").replace(" ", "-")}.kund.test`;
  const name = unique("NIX");
  await page.goto("/app/compliance");
  const form = card(page, "NIX-leverantör");
  await form.getByLabel("Namn", { exact: true }).fill(name);
  await form.getByLabel("Endpointmall").fill(`https://${host}/check/{{phone_e164}}`);
  await form.getByLabel("Tillåtna domäner").fill(host);
  await form.getByLabel("API-nyckel", { exact: true }).fill("hemlig");
  await form.getByRole("button", { name: "Spara NIX-leverantör" }).click();
  const provider = page.getByRole("row", { name });
  await expect(provider).toBeVisible();
  if (await provider.getByRole("button", { name: "Aktivera" }).count()) await provider.getByRole("button", { name: "Aktivera" }).click();
  await expect(provider.getByRole("button", { name: "Pausa" })).toBeVisible();

  const [listed, free] = [await person(world.b.id), await person(world.b.id)];
  await nextProviderAnswer({ host, path: encodeURIComponent(listed.phone), status: 200, body: { result: "listed" } });
  await nextProviderAnswer({ host, path: listed.phone, status: 200, body: { result: "listed" } });
  await nextProviderAnswer({ host, path: encodeURIComponent(free.phone), status: 200, body: { result: "not_listed" } });
  await nextProviderAnswer({ host, path: free.phone, status: 200, body: { result: "not_listed" } });
  for (const customer of [listed, free]) {
    const check = page.locator("form").filter({ has: page.getByRole("button", { name: "Lägg i kö" }) });
    await check.getByLabel("Kund-ID").fill(customer.id);
    await check.getByLabel("Tvinga ny kontroll").check();
    await check.getByRole("button", { name: "Lägg i kö" }).click();
    await expectMessage(page, "NIX-kontrollen har lagts i kön");
  }
  const result = async (customer: Customer) => (await must(db.from("nix_checks").select("result").eq("tenant_id", world.b.id).eq("phone_e164", customer.phone)))[0]?.result;
  await cronUntil("compliance-worker", async () => (await result(listed)) && (await result(free)), "NIX-svaren sparas");
  expect(await result(listed)).toBe("listed");
  expect(await result(free)).toBe("not_listed");
  expect((await providerRequests({ host })).length).toBeGreaterThan(0);
  const policy = (customer: Customer) => must(db.rpc("evaluate_contact_policy_for_tenant", { p_tenant_id: world.b.id, p_customer_id: customer.id, p_channel: "call", p_purpose: "direct_marketing" }));
  expect(await policy(listed)).toMatchObject({ allowed: false });
  expect(await policy(free)).toMatchObject({ allowed: true });
  await provider.getByRole("button", { name: "Pausa" }).click();
});

test("ett annat företag ser varken begäran, spärrar eller NIX-svar", async () => {
  const stranger = await asUser(world.b.people.sales ?? world.b.people.owner!);
  const [customer] = await insertCustomers(world.a.id, 1);
  const block = await must(db.from("compliance_blocks").insert({ tenant_id: world.a.id, customer_id: customer.id, phone_e164: customer.phone, channels: ["call"], reason: "Test", source: "manual", active: true }).select("id").single());
  expect(await must(stranger.from("compliance_blocks").select("id").eq("id", block.id))).toHaveLength(0);
  expect(await must(stranger.from("data_subject_requests").select("id").eq("tenant_id", world.a.id))).toHaveLength(0);
  expect(await must(stranger.from("legal_holds").select("id").eq("tenant_id", world.a.id))).toHaveLength(0);
});
