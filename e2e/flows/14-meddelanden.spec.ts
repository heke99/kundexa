// Fria SMS och mejl till kunder: skicka, kvittera, stoppa och svara.
import { insertCustomers, visible } from "../support/forms";
import { asUser, cronUntil, db, localUrl, must, nextProviderAnswer, providerRequests, randomPhone, sentEmail, sentSms, smsReceipt, smsReply, unique } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { world } from "../support/world";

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

const row = (body: string) => must(db.from("sms_messages").select("id,status,error_message,provider_message_id").eq("body", body).single());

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
  await expect(entry).toContainText("Levererat");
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

test("en kund som säger STOPP medan ett SMS ligger i kön får inte det SMS:et, och sidan säger varför", async ({ as }) => {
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
  expect((await row(body)).status).toBe("cancelled");
  expect((await must(db.from("outbox_jobs").select("status").eq("aggregate_id", sms.id).single())).status, "inget att försöka igen").toBe("completed");
  const page = await as("a");
  await page.goto("/app/sms");
  await expect(page.locator(".activity-line", { hasText: body })).toContainText(/Stoppat: kunden (är spärrad|har sagt nej)/);
});

test("ett avvisat SMS står som inte skickat, ett som leverantören inte hann med skickas en gång vid nästa försök", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const rejected = unique("Avvisat");
  await nextProviderAnswer({ host: "sms.api.sinch.com", contains: rejected, status: 400, body: { code: "syntax_invalid_parameter_format", text: "Invalid number" } });
  await writeSms(page, customer.id, rejected);
  await cronUntil("process-outbox", async () => (await row(rejected)).status === "dead_letter", "SMS:et markeras som misslyckat");
  await page.reload();
  await expect(page.locator(".activity-line", { hasText: rejected })).toContainText("Inte skickat: leverantören avvisade meddelandet (400)");

  // 429 betyder att leverantören inte tog emot SMS:et: det skickas direkt vid nästa försök.
  const temporary = unique("Tillfälligt");
  await nextProviderAnswer({ host: "sms.api.sinch.com", contains: temporary, status: 429, body: {} });
  await writeSms(page, customer.id, temporary);
  const { id } = await row(temporary);
  await cronUntil("process-outbox", async () => (await must(db.from("outbox_jobs").select("attempts").eq("aggregate_id", id).single())).attempts > 0, "Första försöket");
  // Nästa försök är schemalagt; testet väntar inte in det.
  await db.from("outbox_jobs").update({ available_at: new Date(Date.now() - 1000).toISOString() }).eq("aggregate_id", id).throwOnError();
  await cronUntil("process-outbox", async () => Boolean((await row(temporary)).provider_message_id), "Andra försöket");
  expect((await providerRequests({ host: "sms.api.sinch.com", contains: temporary })).map((request) => request.status)).toEqual([429, 201]);
});

test("ett oklart svar från leverantören: SMS:et stäms av och skickas aldrig två gånger", async ({ as }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const body = unique("Oklart");
  await nextProviderAnswer({ host: "sms.api.sinch.com", contains: body, status: 503, body: {} });
  await writeSms(page, customer.id, body);
  const { id } = await row(body);
  const job = () => must(db.from("outbox_jobs").select("status,attempts,payload,last_error").eq("aggregate_id", id).single());
  const sent = async () => (await providerRequests({ host: "sms.api.sinch.com", contains: body })).filter((request) => request.method === "POST").map((request) => request.status);
  const retry = (payload = {}) => db.from("outbox_jobs").update({ available_at: new Date(Date.now() - 1000).toISOString(), ...payload }).eq("aggregate_id", id).throwOnError();
  await cronUntil("process-outbox", async () => (await job()).attempts > 0 && (await job()).status !== "processing", "Första försöket");

  // Strax efteråt kan SMS:et fortfarande vara på väg: det skickas inte igen.
  await retry();
  await cronUntil("process-outbox", async () => ((await job()).last_error ?? "").includes("awaiting_provider"), "Avstämningen väntar");
  expect(await sent()).toEqual([503]);

  // En kvart senare finns det bevisligen inte hos leverantören.
  const { payload } = await job();
  await retry({ payload: { ...payload, sms_submission: { ...payload.sms_submission, started_at: new Date(Date.now() - 16 * 60_000).toISOString() } } });
  await cronUntil("process-outbox", async () => (await sent()).length === 2 || ((await job()).status !== "processing" && (await retry(), false)), "SMS:et skickas igen");
  await expect.poll(async () => Boolean((await row(body)).provider_message_id)).toBe(true);
  expect((await row(body)).error_message, "inget gammalt fel står kvar på ett skickat SMS").toBeNull();
  expect(await sent()).toEqual([503, 201]);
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

test("kunden avregistrerar sig från reklam i mejlet, och bara från det företaget", async ({ as, anonymous }) => {
  const page = await as("a");
  const [customer] = await insertCustomers(world.a.id, 1);
  const subject = unique("Nyheter");
  await writeEmail(page, customer.id, subject);
  await cronUntil("process-outbox", async () => (await providerRequests({ host: "api.resend.com", contains: subject })).length > 0, "Mejlet skickas");
  const [request] = await providerRequests({ host: "api.resend.com", contains: subject });
  const mail = request.body as { text: string; headers: Record<string, string> };
  const link = mail.text.match(/https?:\/\/\S+\/avregistrera\/[0-9a-f-]{36}/)![0];
  expect(mail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  const objections = () => must(db.from("contact_permissions").select("tenant_id,purpose,status").eq("customer_id", customer.id));

  // Att öppna länken räcker inte: e-postfilter öppnar länkar på egen hand.
  const visitor = await anonymous();
  await visitor.goto(localUrl(link));
  await expect(visitor.getByRole("heading", { name: `Vill du sluta få reklam från ${world.a.name}` })).toBeVisible();
  expect(await objections()).toEqual([]);
  await visitor.getByRole("button", { name: "Ja, avregistrera mig" }).click();
  await expect(visitor.getByRole("heading", { name: "Du är avregistrerad" })).toBeVisible();
  expect(await objections()).toHaveLength(2);

  const { error } = await (await asUser(world.a.people.owner!)).rpc("queue_email_message", { p_customer_id: customer.id, p_subject: "Igen", p_body: "Igen", p_idempotency_key: unique("igen"), p_purpose: "direct_marketing" });
  const again = error ? null : await must(db.from("email_messages").select("id").eq("customer_id", customer.id).eq("subject", "Igen").single());
  if (again) {
    await cronUntil("process-outbox", async () => (await must(db.from("email_messages").select("status").eq("id", again.id).single())).status === "cancelled", "Nästa reklammejl stoppas");
    expect(await providerRequests({ host: "api.resend.com", contains: again.id })).toEqual([]);
  }

  // E-postprogrammets egen knapp, för ett nytt mejl till en annan kund.
  const [other] = await insertCustomers(world.b.id, 1);
  const advert = await must(db.from("email_messages").insert({ tenant_id: world.b.id, customer_id: other.id, direction: "outbound", from_address: "x@test.test", to_addresses: [other.email], subject: "Hej", body_text: "Hej", status: "sent", purpose: "direct_marketing" }).select("id").single());
  const oneClick = localUrl(mail.headers["List-Unsubscribe"].slice(1, -1)).replace(/[0-9a-f-]{36}$/, "");
  expect((await visitor.request.post(`${oneClick}${advert.id}`, { form: { "List-Unsubscribe": "One-Click" } })).status()).toBe(200);
  expect(await must(db.from("contact_permissions").select("tenant_id,status").eq("customer_id", other.id))).toEqual([{ tenant_id: world.b.id, status: "objected" }, { tenant_id: world.b.id, status: "objected" }]);
  expect((await visitor.request.post(`${oneClick}${other.id}`)).status(), "ett okänt id").toBe(404);
  await visitor.goto(localUrl(link).replace(/[0-9a-f-]{36}$/, other.id));
  await expect(visitor.getByRole("heading", { name: "Länken gäller inte" })).toBeVisible();
});
