// Det som sker utan att någon trycker: automationer, utgående webhookar och API:t.
import { createHmac } from "node:crypto";
import { contractRow, customerWithCall, deliveredEmail } from "../support/contracts";
import { insertCustomers } from "../support/forms";
import { cronUntil, db, must, nextProviderAnswer, providerRequests, unique, waitForProviderRequest } from "../support/services";
import { urls } from "../support/settings.mjs";
import { expect, test, type Page } from "../support/test";
import { card, expectError, expectMessage } from "../support/ui";
import { world } from "../support/world";

test.describe.configure({ mode: "parallel" });

async function automation(page: Page, input: { trigger: string; action: string; title?: string; subject?: string; body?: string }) {
  const name = unique("Regel");
  await page.goto("/app/automations");
  const form = card(page, "Ny regel");
  await form.getByLabel("Namn").fill(name);
  await form.getByLabel("Trigger").selectOption(input.trigger);
  await form.getByLabel("Första åtgärd").selectOption(input.action);
  if (input.title) await form.getByLabel("Rubrik/ämnesrad").fill(input.title);
  if (input.subject) await form.getByLabel("E-postämne").fill(input.subject);
  if (input.body) await form.getByLabel("Meddelande eller beskrivning").fill(input.body);
  await form.getByRole("button", { name: "Skapa i testläge" }).click();
  const row = page.getByRole("row", { name });
  await expect(row).toBeVisible();
  return { name, row };
}

test("en regel skapar en uppgift för nya kunder, men först när den är godkänd", async ({ as }) => {
  const page = await as("b");
  const title = unique("Välkomstsamtal");
  const { row } = await automation(page, { trigger: "customer.created", action: "create_activity", title });
  const [before] = await insertCustomers(world.b.id, 1);
  await row.getByRole("button", { name: "Godkänn och aktivera" }).click();
  await expect(row.getByRole("button", { name: "Pausa" })).toBeVisible();
  const [after] = await insertCustomers(world.b.id, 1);
  await cronUntil("automation-runner", async () => (await must(db.from("activities").select("id").eq("customer_id", after.id).eq("title", title))).length === 1, "Uppgiften skapas");
  expect(await must(db.from("activities").select("id").eq("customer_id", before.id).eq("title", title)), "utkastet ska inte ha körts").toHaveLength(0);

  await row.getByRole("button", { name: "Pausa" }).click();
  await expect(row.getByRole("button", { name: "Godkänn och aktivera" })).toBeVisible();
  const [paused] = await insertCustomers(world.b.id, 1);
  const runs = await must(db.from("automation_runs").select("id").eq("entity_id", paused.id).in("status", ["completed", "processing"]));
  expect(runs).toHaveLength(0);
});

test("en regel mejlar kunden när avtalet blivit godkänt", async ({ as }) => {
  const page = await as("b");
  const subject = unique("Välkommen");
  const { row } = await automation(page, { trigger: "contract.accepted", action: "send_email", subject, body: "Hej {{customer}}, tack för förtroendet!" });
  await row.getByRole("button", { name: "Godkänn och aktivera" }).click();
  await expect(row.getByRole("button", { name: "Pausa" })).toBeVisible();
  const [customer] = await insertCustomers(world.b.id, 1);
  const contract = await must(db.from("contracts").insert({ tenant_id: world.b.id, customer_id: customer.id, contract_number: unique("E2E").replace(" ", "-"), title: "Regeltest", status: "draft", audience: "B2B", owner_user_id: world.b.people.owner!.userId }).select("id").single());
  await db.from("contract_events").insert({ tenant_id: world.b.id, contract_id: contract.id, event_type: "contract.accepted_via_web", payload: {} }).throwOnError();
  await cronUntil("automation-runner", async () => (await must(db.from("email_messages").select("id").eq("subject", subject))).length === 1, "Regeln köar mejlet");
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "api.resend.com", contains: subject })).length > 0, "Mejlet skickas");
  const body = (await waitForProviderRequest({ host: "api.resend.com", contains: subject })).body as { to: string[]; text: string };
  expect(body.to).toEqual([customer.email]);
  expect(body.text).toContain(`Hej ${customer.name}, tack för förtroendet!`);
  await row.getByRole("button", { name: "Pausa" }).click();
});

test("en webhook levereras signerad, och skickas igen när mottagaren var nere", async ({ as }) => {
  const page = await as("b");
  const host = `${unique("mottagare").replace(" ", "-")}.kund.test`;
  await page.goto("/app/webhooks");
  const form = card(page, "Ny endpoint");
  await form.getByLabel("Namn").fill(host);
  await form.getByLabel("Publik HTTPS-URL").fill(`https://${host}/krok`);
  await form.getByLabel("customer.created").check();
  await form.getByRole("button", { name: "Skapa endpoint" }).click();
  const secret = await page.locator(".notice code", { hasText: "whsec_" }).innerText();
  expect(page.url(), "hemligheten får inte stå i adressen").toMatch(/\/app\/webhooks$/);

  await nextProviderAnswer({ host, status: 503, body: { nere: true } });
  const [customer] = await insertCustomers(world.b.id, 1);
  await cronUntil("process-outbox", async () => (await providerRequests({ host, contains: customer.id })).length >= 1, "Första försöket");
  await db.from("outbox_jobs").update({ available_at: new Date(Date.now() - 1000).toISOString() }).eq("tenant_id", world.b.id).eq("job_type", "webhook.deliver").in("status", ["pending", "failed"]).throwOnError();
  await cronUntil("process-outbox", async () => (await providerRequests({ host, contains: customer.id })).some((request) => request.status === 200), "Andra försöket");
  const request = (await providerRequests({ host, contains: customer.id })).at(-1)!;
  expect(request.headers["x-kundexa-event"]).toBe("customer.created");
  expect(request.headers["x-kundexa-signature"]).toBe(`sha256=${createHmac("sha256", secret).update(request.raw).digest("hex")}`);
  expect(request.raw, "ett annat företags kunder får aldrig följa med").not.toContain(world.a.id);
  await page.goto("/app/webhooks");
  await expect(page.getByText(secret), "hemligheten visas bara en gång").toHaveCount(0);
});

test("en webhook vars namn pekar in i ett internt nät levereras aldrig", async ({ as }) => {
  const page = await as("b");
  const host = `intern-${unique("nat").replace(" ", "-")}.kund.test`;
  await page.goto("/app/webhooks");
  const form = card(page, "Ny endpoint");
  await form.getByLabel("Namn").fill(host);
  await form.getByLabel("Publik HTTPS-URL").fill(`https://${host}/krok`);
  await form.getByLabel("customer.created").check();
  await form.getByRole("button", { name: "Skapa endpoint" }).click();
  await expect(page.locator(".notice code", { hasText: "whsec_" })).toBeVisible();
  const endpoint = await must(db.from("webhook_endpoints").select("id").eq("tenant_id", world.b.id).eq("name", host).single());
  const [customer] = await insertCustomers(world.b.id, 1);
  // Andra prov lägger till kunder i samma företag samtidigt.
  const deliveries = async () => (await must(db.from("webhook_deliveries").select("id,payload").eq("endpoint_id", endpoint.id))).filter((row) => JSON.stringify(row.payload).includes(customer.id));
  await expect.poll(async () => (await deliveries()).length).toBe(1);
  const [delivery] = await deliveries();
  const job = () => must(db.from("outbox_jobs").select("attempts,last_error").eq("aggregate_id", delivery.id).single());
  await cronUntil("process-outbox", async () => (await job()).attempts > 0 && Boolean((await job()).last_error), "Försöket nekas");
  expect((await job()).last_error).toContain("webhook_private_network_forbidden");
  expect(await providerRequests({ host })).toHaveLength(0);
  await db.from("webhook_endpoints").update({ active: false }).eq("id", endpoint.id).throwOnError();
});

test("en webhook till en osäker eller intern adress avvisas", async ({ as }) => {
  const page = await as("b");
  for (const url of ["http://kund.test/krok", "https://127.0.0.1/krok", "https://192.168.1.10/krok"]) {
    await page.goto("/app/webhooks");
    const form = card(page, "Ny endpoint");
    await form.getByLabel("Namn").fill("Osäker");
    await form.getByLabel("Publik HTTPS-URL").fill(url);
    await form.getByLabel("customer.created").check();
    await form.getByRole("button", { name: "Skapa endpoint" }).click();
    await expectError(page, /./);
  }
});

test.describe("API", () => {
  const call = (path: string, key: string, init: RequestInit = {}) => fetch(`${urls.app}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" } });
  /** Nyckeln skapas som administratören, via samma adress som formuläret använder. */
  async function apiKey(page: Page, scopes: string[]) {
    await page.goto("/app/api");
    const response = await page.request.post("/api/v1/api-keys", { data: { name: unique("Nyckel"), scopes } });
    expect(response.status()).toBe(201);
    return (await response.json() as { key: string }).key;
  }

  test("administratören skapar en nyckel i formuläret som bara når det egna företaget", async ({ as }) => {
    const page = await as("a");
    await page.goto("/app/api");
    const form = card(page, "Skapa nyckel");
    const name = unique("Integration");
    await form.getByLabel("Nyckelnamn").fill(name);
    const checked = form.getByRole("checkbox", { checked: true });
    while (await checked.count()) await checked.first().uncheck();
    await form.getByLabel("Läs avtal").check();
    await form.getByRole("button", { name: /Skapa/ }).click();
    const key = await form.locator(".notice .code", { hasText: "kx_live_" }).innerText();
    const response = await call("/contracts?limit=200", key);
    expect(response.status).toBe(200);
    const { data } = await response.json() as { data: { id: string }[] };
    const own = await must(db.from("contracts").select("id").eq("tenant_id", world.a.id));
    expect(data.length).toBeGreaterThan(0);
    expect(data.every((entry) => own.some((mine) => mine.id === entry.id))).toBe(true);
    const foreign = await must(db.from("contracts").select("id").eq("tenant_id", world.b.id).limit(1));
    if (foreign[0]) expect((await call(`/contracts/${foreign[0].id}`, key)).status).toBeGreaterThanOrEqual(403);
    expect((await call("/customers", key)).status, "nyckeln saknar rätten").toBe(403);
    expect((await call("/contracts", `${key}x`)).status).toBe(401);
    await db.from("api_keys").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("name", name).throwOnError();
    expect((await call("/contracts", key)).status, "utgången nyckel").toBe(401);
  });

  test("en nyckel går att återkalla", async ({ as }) => {
    const page = await as("a");
    const key = await apiKey(page, ["customers:read"]);
    expect((await call("/customers", key)).status).toBe(200);
    await page.reload();
    const row = page.getByRole("row").filter({ hasText: key.slice(0, 16) });
    await expect(row).toContainText("Aktiv");
    await row.getByText("Återkalla", { exact: true }).click();
    await row.getByRole("button", { name: "Återkalla nyckeln" }).click();
    await expectMessage(page, "Nyckeln är återkallad");
    await expect(row).toContainText("Återkallad");
    await expect(row.getByRole("button")).toHaveCount(0);
    expect((await call("/customers", key)).status, "nyckeln fungerar inte längre").toBe(401);
  });

  test("ett avtal skapas och skickas via API:t, en gång per nyckel", async ({ as }) => {
    const page = await as("a");
    const key = await apiKey(page, ["contracts:read", "contracts:write", "contracts:send"]);
    const { customer, callId } = await customerWithCall(world.a.people.sales!);
    const template = await must(db.from("contract_templates").select("current_version_id,legal_entity_id").eq("tenant_id", world.a.id).eq("product_id", world.a.product!.id).single());
    const input = { customer_id: customer.id, source_call_id: callId, template_version_id: template.current_version_id, legal_entity_id: template.legal_entity_id, product_id: world.a.product!.id, title: "Avtal via API", idempotency_key: unique("api") };
    const created = await call("/contracts", key, { method: "POST", body: JSON.stringify(input) });
    const createdBody = await created.json() as { data: { contract_id: string }; error?: string };
    expect(created.status, createdBody.error).toBe(201);
    const id = createdBody.data.contract_id;
    const again = await call("/contracts", key, { method: "POST", body: JSON.stringify(input) });
    expect(again.status).toBe(200);
    expect((await again.json() as typeof createdBody).data.contract_id).toBe(id);
    expect((await call("/contracts", key, { method: "POST", body: JSON.stringify({ ...input, title: "Annat innehåll" }) })).status, "samma nyckel med annat innehåll").toBe(409);

    const sending = { channel: "email", expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), idempotency_key: unique("send") };
    const sent = await call(`/contracts/${id}/send`, key, { method: "POST", body: JSON.stringify(sending) });
    expect(sent.status, await sent.clone().text()).toBe(202);
    expect((await call(`/contracts/${id}/send`, key, { method: "POST", body: JSON.stringify(sending) })).status).toBe(200);
    await deliveredEmail(id);
    expect((await contractRow(id)).status).toBe("sent");
    expect(await must(db.from("contract_deliveries").select("id").eq("contract_id", id))).toHaveLength(1);
  });

  test("API-beskrivningen är öppen och giltig", async () => {
    const response = await fetch(`${urls.app}/api/openapi.json`);
    expect(response.status).toBe(200);
    expect((await response.json() as { openapi: string }).openapi).toMatch(/^3\.1/);
  });
});
