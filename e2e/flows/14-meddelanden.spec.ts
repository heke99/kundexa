// Fria SMS och mejl till kunder: skicka, kvittera, stoppa och svara.
import { insertCustomers, visible } from "../support/forms";
import { knownIssue } from "../support/known-issues";
import { asUser, cronUntil, db, must, nextProviderAnswer, providerRequests, randomPhone, sentEmail, sentSms, smsReceipt, smsReply, unique } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { readWorld } from "../support/world";

const world = readWorld();
test.describe.configure({ mode: "parallel" });

async function writeSms(page: Page, customerId: string, body: string) {
  await page.goto(`/app/sms?customer=${customerId}`);
  await page.getByLabel("Meddelande").fill(body);
  await page.getByRole("button", { name: "Lägg i säker sändkö" }).click();
  await expect(page.locator(".activity-line", { hasText: body })).toBeVisible();
}

async function writeEmail(page: Page, customerId: string, subject: string) {
  await page.goto(`/app/email?customer=${customerId}`);
  await page.getByLabel("Ämne").fill(subject);
  await page.getByLabel("Meddelande").fill("Hej!\n\nVi hörs.");
  await page.getByRole("button", { name: "Lägg i sändkö" }).click();
}

const row = (body: string) => must(db.from("sms_messages").select("id,status,error_message").eq("body", body).single());

test("ett SMS skickas från företagets nummer och kvittot syns i historiken", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const body = `Hej ${unique("SMS")}! Åäö och en länk.`;
  await writeSms(page, customer.id, body);
  const entry = page.locator(".activity-line", { hasText: body });
  await expect(entry).toContainText(customer.name);
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "sms.api.sinch.com", contains: body })).length > 0, "SMS:et skickas");
  const sms = await sentSms(body);
  expect(sms.to).toEqual([customer.phone]);
  await smsReceipt(sms, "Delivered");
  await page.reload();
  await expect(entry).toContainText("delivered");
  expect(await providerRequests({ host: "sms.api.sinch.com", contains: body }), "bara ett SMS").toHaveLength(1);
});

test("STOPP stoppar nästa SMS till numret, men bara hos det företaget", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const body = unique("Erbjudande");
  await writeSms(page, customer.id, body);
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "sms.api.sinch.com", contains: body })).length > 0, "SMS:et skickas");
  expect(await smsReply(await sentSms(body), "Stopp!")).toBe(204);

  // Kunden går inte längre att välja, och den som kringgår sidan stoppas i databasen.
  await page.goto(`/app/sms?customer=${customer.id}`);
  await expect(page.getByRole("option", { name: new RegExp(`${customer.name}.*SPÄRRAD`) })).toHaveAttribute("disabled", "");
  const { error } = await (await asUser(world.a.people.owner!)).rpc("queue_sms_message", { p_customer_id: customer.id, p_body: "Igen", p_idempotency_key: unique("igen"), p_purpose: "direct_marketing" });
  expect(error?.message).toContain("contact_not_allowed");

  const [other] = await must(db.from("customers").insert({ tenant_id: world.b.id, customer_type: "company", display_name: unique("Kund"), phone_e164: customer.phone }).select("id"));
  const owner = await as("b");
  const third = unique("Annat företag");
  await writeSms(owner, other.id, third);
});

test("en kund som säger STOPP medan ett SMS ligger i kön får inte det SMS:et", async () => {
  knownIssue("KF-15");
  const [customer] = await insertCustomers(world.a.id, 1);
  const body = unique("I kön");
  // Samma rader som sidan skriver, men med jobbet sist: då är spärren alltid på
  // plats när arbetaren tar SMS:et, oavsett vad andra tester gör med kön.
  const number = await must(db.from("phone_numbers").select("number_e164").eq("tenant_id", world.a.id).eq("supports_sms", true).limit(1).single());
  const sms = await must(db.from("sms_messages").insert({ tenant_id: world.a.id, customer_id: customer.id, direction: "outbound", from_number: number.number_e164, to_number: customer.phone, body, status: "queued", purpose: "direct_marketing", idempotency_key: unique("kö") }).select("id").single());
  await db.from("compliance_blocks").insert({ tenant_id: world.a.id, customer_id: customer.id, phone_e164: customer.phone, channels: ["sms"], reason: "STOPP", source: "sms_opt_out_reply", active: true }).throwOnError();
  await db.from("outbox_jobs").insert({ tenant_id: world.a.id, job_type: "sms.send", aggregate_type: "sms_message", aggregate_id: sms.id, payload: { sms_message_id: sms.id }, idempotency_key: `sms.send:${sms.id}` }).throwOnError();
  await cronUntil("process-outbox", async () => (await row(body)).status !== "queued", "Jobbet behandlas");
  expect(await providerRequests({ host: "sms.api.sinch.com", contains: body })).toHaveLength(0);
});

test("leverantören nere: SMS:et skickas vid nästa försök. Avvisat: det står som misslyckat", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const rejected = unique("Avvisat");
  await nextProviderAnswer({ host: "sms.api.sinch.com", contains: rejected, status: 400, body: { code: "syntax_invalid_parameter_format", text: "Invalid number" } });
  await writeSms(page, customer.id, rejected);
  await cronUntil("process-outbox", async () => (await row(rejected)).status === "dead_letter", "SMS:et markeras som misslyckat");
  await page.reload();
  await expect(page.locator(".activity-line", { hasText: rejected })).toContainText("dead_letter");

  const temporary = unique("Tillfälligt");
  await nextProviderAnswer({ host: "sms.api.sinch.com", contains: temporary, status: 503, body: {} });
  await writeSms(page, customer.id, temporary);
  const { id } = await row(temporary);
  await cronUntil("process-outbox", async () => (await must(db.from("outbox_jobs").select("attempts").eq("aggregate_id", id).single())).attempts > 0, "Första försöket");
  // Nästa försök är schemalagt; testet väntar inte in det.
  await db.from("outbox_jobs").update({ available_at: new Date(Date.now() - 1000).toISOString() }).eq("aggregate_id", id).throwOnError();
  await db.from("sms_messages").update({ status: "queued" }).eq("id", id).eq("status", "submitting").throwOnError();
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "sms.api.sinch.com", contains: temporary })).filter((request) => request.status === 201).length === 1, "Andra försöket");
});

test("ett SMS från ett okänt nummer hamnar i inkorgen", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const body = unique("Start");
  await writeSms(page, customer.id, body);
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "sms.api.sinch.com", contains: body })).length > 0, "SMS:et skickas");
  const from = randomPhone();
  const incoming = unique("Hej, vem är ni?");
  expect(await smsReply(await sentSms(body), incoming, { from })).toBe(204);
  await page.goto("/app/sms");
  await expect(page.locator(".activity-line", { hasText: incoming })).toContainText(from);
  // Ett annat företag ser det inte.
  const message = await row(incoming);
  expect(await visible(await asUser(world.b.people.owner!), "sms_messages", message.id)).toBe(false);
});

test("ett mejl skickas från företaget, och spärrad e-post stoppas", async ({ as }) => {
  const page = await as("a");
  const [customer, blocked] = await insertCustomers(world.a.id, 2);
  const subject = unique("Ämne");
  await writeEmail(page, customer.id, subject);
  await expect(page.getByText(subject).first()).toBeVisible();
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "api.resend.com", contains: subject })).length > 0, "Mejlet skickas");
  const mail = await sentEmail(subject);
  expect(mail.to).toEqual([customer.email]);
  expect(mail.from).toContain("Alfa");

  await db.from("customers").update({ do_not_email: true }).eq("id", blocked.id).throwOnError();
  await page.goto(`/app/email?customer=${blocked.id}`);
  await expect(page.getByRole("option", { name: new RegExp(`${blocked.name}.*SPÄRRAD`) })).toHaveAttribute("disabled", "");
  const { error } = await (await asUser(world.a.people.owner!)).rpc("queue_email_message", { p_customer_id: blocked.id, p_subject: "Nej", p_body: "Nej", p_idempotency_key: unique("nej"), p_purpose: "direct_marketing" });
  expect(error?.message).toContain("contact_not_allowed");
});

test("kundens svar på ett mejl går till företaget", async ({ as }) => {
  knownIssue("KF-14");
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const subject = unique("Svara gärna");
  await writeEmail(page, customer.id, subject);
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "api.resend.com", contains: subject })).length > 0, "Mejlet skickas");
  expect((await sentEmail(subject)).reply_to).toBe("svar.a@foretag.test");
});

test("den som bara får läsa kan inte skicka", async ({ as }) => {
  const viewer = await as("a", "viewer");
  await viewer.goto("/app/sms");
  await expect(viewer.getByText("Din roll kan läsa SMS men inte skicka")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Lägg i säker sändkö" })).toHaveCount(0);
  const [customer] = await insertCustomers(world.a.id, 1);
  const { error } = await (await asUser(world.a.people.viewer!)).rpc("queue_sms_message", { p_customer_id: customer.id, p_body: "Nej", p_idempotency_key: unique("nej"), p_purpose: "direct_marketing" });
  expect(error?.message).toContain("message_send_permission_required");
});
