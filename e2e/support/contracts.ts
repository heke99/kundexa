// Avtalets väg: samtal → utkast → utskick → kundens svar.
import { randomUUID } from "node:crypto";
import { cronUntil, db, localUrl, must, providerRequests, sentEmail, sentSms } from "./services";
import { insertCustomers, type Customer } from "./forms";
import { expect, type Page } from "./test";
import { expectMessage } from "./ui";
import { readWorld, type Person } from "./world";

/** Ett avslutat, besvarat samtal med utfallet Intresserad, så som ringflödet lämnar det. */
export async function interestedCall(tenantId: string, userId: string, customer: Customer) {
  const ended = Date.now() - 60_000;
  const row = await must(db.from("calls").insert({
    tenant_id: tenantId, customer_id: customer.id, user_id: userId, direction: "outbound", from_number: "+46762154000", to_number: customer.phone,
    status: "completed", disposition: "interested", started_at: new Date(ended - 120_000).toISOString(), answered_at: new Date(ended - 110_000).toISOString(),
    ended_at: new Date(ended).toISOString(), duration_seconds: 110, callback_token_hash: randomUUID(), provider: "sinch", after_call_completed_at: new Date(ended).toISOString(),
  }).select("id").single());
  return row.id as string;
}

/** En kund säljaren äger, med ett avtalsgrundande samtal. */
export async function customerWithCall(person: Person, company: "a" | "b" = "a", name?: string) {
  const { id: tenantId } = readWorld()[company];
  const [customer] = await insertCustomers(tenantId, 1);
  if (name) customer.name = name;
  await db.from("customers").update({ assigned_user_id: person.userId, display_name: customer.name, company_name: customer.name }).eq("id", customer.id).throwOnError();
  return { customer, callId: await interestedCall(tenantId, person.userId, customer) };
}

/** Kund, samtal, utkast och utskick i ett steg, för tester som börjar när avtalet är skickat. */
export async function sentContract(page: Page, person: Person, channel: "email" | "sms" | "both" = "email", company: "a" | "b" = "a") {
  const { customer, callId } = await customerWithCall(person, company);
  const id = await createDraft(page, { customerId: customer.id, callId, product: readWorld()[company].product!.id });
  await send(page, id, channel);
  return { id, customer };
}

/** Skapar avtalet från produkten i formuläret. */
export async function createDraft(page: Page, input: { customerId: string; callId?: string; product?: string }) {
  const query = new URLSearchParams({ customer_id: input.customerId, ...(input.callId ? { source_call_id: input.callId } : {}) });
  await page.goto(`/app/contracts/new?${query}`);
  await page.locator('select[name="product_id"]').selectOption(input.product ?? readWorld().a.product!.id);
  await page.getByRole("button", { name: "Skapa avtalet och visa det" }).click();
  await expect(page).toHaveURL(/\/app\/contracts\/[0-9a-f-]{36}/);
  return page.url().match(/contracts\/([0-9a-f-]{36})/)![1];
}

export const contractRow = (id: string) =>
  must(db.from("contracts").select("id,status,contract_number,value,source_call_id,expires_at,owner_user_id,active_version_id").eq("id", id).single());

export async function send(page: Page, contractId: string, channel: "email" | "sms" | "both", introduction = "") {
  await page.goto(`/app/contracts/${contractId}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Lås och skicka" }) });
  await form.getByLabel("Kanal").selectOption(channel);
  if (introduction) await form.getByLabel("Personlig introduktion").fill(introduction);
  await form.getByRole("button", { name: "Lås och skicka" }).click();
  await expectMessage(page, "utskicket har köats");
}

/** Låter arbetaren skicka och returnerar mejlet, den publika länken och eventuell kod. */
export async function deliveredEmail(contractId: string, generation = 1) {
  const { contract_number: number } = await contractRow(contractId);
  await cronUntil("process-outbox", async () => {
    const { data } = await db.from("email_messages").select("status").eq("contract_id", contractId).in("status", ["sent", "delivered"]);
    return (data?.length ?? 0) >= generation;
  }, `Avtalet ${number} skickas med e-post`);
  const mail = await sentEmail(number);
  const link = /https:\/\/app\.kundexa\.test\/accept\/[A-Za-z0-9_-]+/.exec(mail.html)?.[0];
  if (!link) throw new Error("Mejlet saknar länk till avtalet");
  return { mail, link: localUrl(link) };
}

/** Låter arbetaren skicka och returnerar SMS:et med länk och kod. */
export async function deliveredSms(contractId: string) {
  const { contract_number: number } = await contractRow(contractId);
  await cronUntil("process-outbox", async () => {
    // "created" är inlämnat hos leverantören; resten kommer med kvittot.
    const { data } = await db.from("contract_deliveries").select("status").eq("contract_id", contractId).eq("channel", "sms").in("status", ["created", "sent", "delivered"]);
    return Boolean(data?.length) && (await providerRequests({ host: "sms.api.sinch.com", contains: number })).length > 0;
  }, `Avtalet ${number} skickas med SMS`);
  const sms = await sentSms(number);
  const link = /https:\/\/app\.kundexa\.test\/accept\/[A-Za-z0-9_-]+/.exec(sms.body)?.[0];
  if (!link) throw new Error(`SMS:et saknar länk till avtalet: ${sms.body}`);
  return { sms, link: localUrl(link), code: /(?:Kod: |Svara JA )([A-Z2-9]{6})/.exec(sms.body)?.[1] };
}

export async function answer(page: Page, link: string, input: { name: string; decision: "Acceptera avtalet" | "Avstå från avtalet"; code?: string }) {
  await page.goto(link);
  await page.getByLabel("Ditt fullständiga namn").fill(input.name);
  if (input.code) await page.getByLabel("Acceptanskod").fill(input.code);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: input.decision }).click();
}

/** Lägger den tysta tiden runt klockslaget just nu, eller långt ifrån det. */
export async function quietHours(tenantId: string, now: boolean) {
  const clock = (hours: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" }).format(Date.now() + hours * 3_600_000);
  const [start, end] = now ? [clock(-1), clock(1)] : [clock(6), clock(7)];
  await db.from("contract_reminder_policies").update({ quiet_hours_start: start, quiet_hours_end: end }).eq("tenant_id", tenantId).throwOnError();
}
