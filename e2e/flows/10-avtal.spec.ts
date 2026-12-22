// Från samtalet till kundens svar.
import { answer, contractRow, createDraft, customerWithCall, deliveredEmail, interestedCall, quietHours, send, sentContract } from "../support/contracts";
import { insertCustomers, visible } from "../support/forms";
import { documentText } from "../support/pdf";
import { Phone, providerEnded } from "../support/phone";
import { signedInSeller } from "../support/sellers";
import { asUser, cronUntil, db, must, providerRequests } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { expectError, expectMessage } from "../support/ui";
import { world, type Person } from "../support/world";

test.describe.configure({ mode: "parallel" });

test("hela vägen: samtal, avtal, mejl, kunden accepterar, avtalet aktiveras", async ({ seller: { page, person }, as, anonymous }) => {
  const [customer] = await insertCustomers(world.a.id, 1);
  await db.from("customers").update({ assigned_user_id: person.userId }).eq("id", customer.id).throwOnError();
  const phone = await Phone.on(page);
  await page.goto(`/app/customers/${customer.id}`);
  await phone.ready();
  await page.getByRole("button", { name: "Ring via telefoni" }).click();
  const call = await phone.nextCall(0);
  await phone.answer(call);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED", 95);
  await page.locator(".manual-after-call").getByRole("radio", { name: "Intresserad", exact: false }).first().click();
  await page.getByRole("button", { name: "Spara och skapa avtal" }).click();

  // Avtalet öppnas i en ram på samma sida så att telefonen lever kvar.
  const frame = page.frameLocator(`iframe[title="Avtal för ${customer.name}"]`);
  await frame.locator('select[name="product_id"]').selectOption(world.a.product!.id);
  await frame.getByRole("button", { name: "Skapa avtalet och visa det" }).click();
  await expect(frame.getByRole("heading", { name: "Granska och skicka" })).toBeVisible();
  const contract = await must(db.from("contracts").select("id,status,source_call_id,owner_user_id,value").eq("customer_id", customer.id).single());
  expect(contract).toMatchObject({ source_call_id: call.callId, owner_user_id: person.userId });
  expect(Number(contract.value)).toBe(399);
  await frame.getByRole("button", { name: "Visa ifyllt avtal" }).click();
  await expect(frame.locator('iframe[title="Ifyllt avtal"]')).toBeVisible();
  await frame.getByLabel("Kanal").selectOption("email");
  await frame.getByLabel("Personlig introduktion").fill("Tack för samtalet!");
  await frame.getByRole("button", { name: "Lås och skicka" }).click();
  await expect(frame.getByText("utskicket har köats")).toBeVisible();

  const { mail, link } = await deliveredEmail(contract.id);
  expect(mail.to).toEqual([customer.email]);
  expect(mail.from).toContain(`${world.a.name} Avtal AB`);
  expect(mail.reply_to).toBe("svar.a@foretag.test");
  expect(mail.html).toContain("Tack för samtalet!");
  expect(Buffer.from(mail.attachments![0].content, "base64").subarray(0, 5).toString()).toBe("%PDF-");

  const visitor = await anonymous();
  await visitor.goto(link);
  await expect(visitor.getByText(world.a.product!.name).first()).toBeVisible();
  await expect(visitor.getByText("Bindningstid: 12 månader. Uppsägningstid: 1 månad.")).toBeVisible();
  const pdf = await visitor.request.get(link.replace("/accept/", "/api/public/contracts/") + "/document");
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  await answer(visitor, link, { name: "Karin Kund", decision: "Acceptera avtalet" });
  await expect(visitor.getByRole("heading", { name: "Din acceptans är registrerad" })).toBeVisible();
  await expect.poll(async () => (await contractRow(contract.id)).status).toBe("accepted");

  const acceptance = await must(db.from("contract_acceptances").select("status,acceptance_phrase,canonical_document_sha256").eq("contract_id", contract.id).single());
  expect(acceptance).toMatchObject({ status: "accepted_via_web", acceptance_phrase: "Karin Kund" });
  await cronUntil("process-outbox", async () => {
    const { data } = await db.from("evidence_packages").select("status").eq("contract_id", contract.id);
    return data?.some((row) => ["ready", "completed", "sealed", "generated"].includes(row.status));
  }, "Bevispaketet skapas");

  const owner = await as("a", "owner");
  await owner.goto(`/app/contracts/${contract.id}`);
  await expect(owner.getByRole("heading", { name: "Dokumenterat godkännande" })).toBeVisible();
  await owner.getByRole("button", { name: "Aktivera efter beviskontroll" }).click();
  await expect.poll(async () => (await contractRow(contract.id)).status).toBe("active");
});

test("kunden avstår", async ({ seller: { page, person }, anonymous }) => {
  const { id } = await sentContract(page, person);
  const { link } = await deliveredEmail(id);
  const visitor = await anonymous();
  await answer(visitor, link, { name: "Nils Nej", decision: "Avstå från avtalet" });
  await expect(visitor.getByRole("heading", { name: "Ditt besked är registrerat" })).toBeVisible();
  expect((await contractRow(id)).status).toBe("declined");
  await visitor.goto(link);
  await expect(visitor.getByRole("button", { name: "Acceptera avtalet" })).toHaveCount(0);
});

test("ett avtal utan samtal går att skapa men inte att skicka", async ({ seller: { page, person } }) => {
  const [customer] = await insertCustomers(world.a.id, 1);
  await db.from("customers").update({ assigned_user_id: person.userId }).eq("id", customer.id).throwOnError();
  const id = await createDraft(page, { customerId: customer.id });
  await expect(page.getByText("Utskick blockerat:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Lås och skicka" })).toBeDisabled();
  expect((await contractRow(id)).source_call_id).toBeNull();
  const callId = await interestedCall(world.a.id, person.userId, customer);
  await page.reload();
  await page.getByLabel("Giltigt tidigare samtal").selectOption(callId);
  await page.getByRole("button", { name: "Länka samtal" }).click();
  await expect(page.getByText("Utskick blockerat:")).toHaveCount(0);
  await send(page, id, "email");
});

test("ett nytt utskick stänger den gamla länken", async ({ seller: { page, person }, anonymous }) => {
  const { id } = await sentContract(page, person);
  const first = await deliveredEmail(id);
  await send(page, id, "email");
  const second = await deliveredEmail(id, 2);
  expect(second.link).not.toBe(first.link);
  const visitor = await anonymous();
  await visitor.goto(first.link);
  await expect(visitor.getByText("Denna länk är inte längre aktiv.")).toBeVisible();
  await answer(visitor, second.link, { name: "Karin Kund", decision: "Acceptera avtalet" });
  await expect(visitor.getByRole("heading", { name: "Din acceptans är registrerad" })).toBeVisible();
});

test("en utgången länk går inte att acceptera, och svarsdatumet går att förlänga", async ({ seller: { page, person }, as, anonymous }) => {
  const { id } = await sentContract(page, person);
  const { link } = await deliveredEmail(id);
  const owner = await as("a", "owner");
  await owner.goto(`/app/contracts/${id}`);
  const later = new Date(Date.now() + 20 * 86_400_000).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }).slice(0, 16).replace(" ", "T");
  await owner.getByLabel("Förläng sista svarsdatum").fill(later);
  await owner.getByRole("button", { name: "Förläng svarsdatum" }).click();
  await expect.poll(async () => new Date((await contractRow(id)).expires_at).getTime()).toBeGreaterThan(Date.now() + 19 * 86_400_000);
  const visitor = await anonymous();
  await visitor.goto(link);
  await visitor.getByLabel("Ditt fullständiga namn").fill("Sena Sven");
  await visitor.getByRole("checkbox").check();
  // Tiden går ut medan sidan står öppen.
  await db.from("contract_acceptance_requests").update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("contract_id", id).throwOnError();
  await visitor.getByRole("button", { name: "Acceptera avtalet" }).click();
  await expect(visitor.getByText(/löpt ut|inte längre aktiv/).first()).toBeVisible();
  expect(await must(db.from("contract_acceptances").select("id").eq("contract_id", id))).toHaveLength(0);
});

test("namn med bokstäver utanför svenskan står rätt i avtalet och i beviset", async ({ seller: { page, person }, anonymous }) => {
  const { customer, callId } = await customerWithCall(person, "a", "Łukasz Öberg-Petrović");
  const id = await createDraft(page, { customerId: customer.id, callId });
  await send(page, id, "email");
  const { link } = await deliveredEmail(id);
  await answer(await anonymous(), link, { name: "Ayşe Yıldız", decision: "Acceptera avtalet" });
  await cronUntil("process-outbox", async () => (await must(db.from("evidence_packages").select("status").eq("contract_id", id))).length > 0, "Beviset skapas");
  expect(await documentText(id, "generated_pdf")).toContain(customer.name);
  const evidence = await documentText(id, "evidence_pdf");
  const { seller_snapshot: issuer } = await must(db.from("contracts").select("seller_snapshot").eq("id", id).single());
  expect(evidence).toContain(`${(issuer as { legal_name: string }).legal_name} och ${customer.name}`);
  expect(evidence).toContain("Ayşe Yıldız");
  expect(evidence, "det sista avsnittet får plats").toMatch(/Manifest SHA-256 ?[0-9a-f]{64}/);
});

test("en påminnelse skickas en gång", async ({ seller: { page, person } }) => {
  await quietHours(world.a.id, false);
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  await page.goto(`/app/contracts/${id}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Skicka påminnelse" }) });
  await form.getByLabel("Kanal").selectOption("email");
  await form.getByLabel("Personligt meddelande").fill("Hann du titta?");
  await form.getByRole("button", { name: "Skicka påminnelse" }).click();
  await expectMessage(page, "Påminnelsen är köad");
  await cronUntil("process-outbox", async () => {
    const { data } = await db.from("contract_reminders").select("status").eq("contract_id", id).eq("kind", "manual");
    return data?.length === 1 && data[0].status === "sent";
  }, "Påminnelsen skickas");
  const reminder = async () => (await must(db.from("email_messages").select("subject,status").eq("contract_id", id).eq("purpose", "contract_reminder"))).find((row) => row.status === "sent");
  const { subject } = await cronUntil("process-outbox", reminder, "Mejlet med påminnelsen går i väg");
  const [sent] = await providerRequests({ host: "api.resend.com", contains: subject });
  expect((sent.body as { reply_to?: string }).reply_to, "kundens svar når företaget").toBe("svar.a@foretag.test");
});

test("en kund som inte svarat påminns automatiskt, men inte den som svarat", async ({ seller: { page, person }, anonymous }) => {
  const [waiting, answered] = [await sentContract(page, person), await sentContract(page, person)];
  await deliveredEmail(waiting.id);
  const { link } = await deliveredEmail(answered.id);
  await answer(await anonymous(), link, { name: "Karin Kund", decision: "Acceptera avtalet" });
  const reminders = (id: string) => must(db.from("contract_reminders").select("id,status").eq("contract_id", id).eq("kind", "automatic").eq("channel", "email").order("scheduled_at"));
  expect((await reminders(waiting.id)).length).toBeGreaterThan(0);
  await cronUntil("process-outbox", async () => (await reminders(answered.id)).every((row) => row.status === "cancelled"), "Svaret stänger påminnelserna");
  // Tiden går: den första påminnelsen blir aktuell.
  await quietHours(world.a.id, false);
  const [first] = await reminders(waiting.id);
  await db.from("contract_reminders").update({ scheduled_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", first.id).throwOnError();
  await cronUntil("process-outbox", async () => (await must(db.from("contract_reminders").select("status").eq("id", first.id).single())).status === "sent", "Påminnelsen skickas");
  expect(await must(db.from("email_messages").select("id").eq("contract_id", waiting.id))).toHaveLength(2);
});

test("en påminnelse som infaller på kvällen skickas nästa morgon", async ({ browser }) => {
  const { page, person } = await signedInSeller(browser, "b");
  const { id } = await sentContract(page, person, "email", "b");
  await deliveredEmail(id);
  await quietHours(world.b.id, true);
  const reminder = await must(db.from("contract_reminders").select("id").eq("contract_id", id).eq("kind", "automatic").order("scheduled_at").limit(1).single());
  await db.from("contract_reminders").update({ scheduled_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", reminder.id).throwOnError();
  const job = () => must(db.from("outbox_jobs").select("id,status,attempts,available_at").eq("aggregate_id", reminder.id).maybeSingle());
  await cronUntil("process-outbox", async () => (await job())?.status === "failed", "Första försöket stoppas av tyst tid");
  // Natten kostar ett enda försök: nästa sker när den tysta tiden är slut, inte var timme.
  const waiting = (await job())!;
  const { quiet_hours_end: end } = await must(db.from("contract_reminder_policies").select("quiet_hours_end").eq("tenant_id", world.b.id).single());
  const planned = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" }).format(new Date(waiting.available_at));
  expect(planned, "nästa försök").toBe(String(end).slice(0, 5));
  expect(new Date(waiting.available_at).getTime() - Date.now()).toBeLessThan(61 * 60_000);
  expect(waiting.attempts).toBe(1);
  // Morgon.
  await quietHours(world.b.id, false);
  await db.from("outbox_jobs").update({ available_at: new Date(Date.now() - 1_000).toISOString() }).eq("id", waiting.id).throwOnError();
  await cronUntil("process-outbox", async () => (await must(db.from("contract_reminders").select("status").eq("id", reminder.id).single())).status === "sent", "Påminnelsen skickas på morgonen");
});

test("säljaren kan inte ändra priset, inte ens genom att kringgå formuläret", async ({ seller: { page, person } }) => {
  const { customer, callId } = await customerWithCall(person);
  await page.goto(`/app/contracts/new?customer_id=${customer.id}&source_call_id=${callId}`);
  await page.getByText("Fler val").click();
  await expect(page.getByText("Pris, valuta och villkor hämtas från produktens godkända prisversion.")).toBeVisible();
  await expect(page.getByLabel("Avtalsvärde")).toHaveCount(0);
  await page.locator('select[name="product_id"]').selectOption(world.a.product!.id);
  await page.locator('form:has(select[name="product_id"])').evaluate((form) => {
    for (const [name, value] of [["contract_value", "1"], ["binding_months", "0"], ["special_terms", "Gratis"]]) {
      const field = Object.assign(document.createElement("input"), { type: "hidden", name, value });
      form.append(field);
    }
  });
  await page.getByRole("button", { name: "Skapa avtalet och visa det" }).click();
  await expectError(page, "Din roll får inte ändra produktens godkända p");
  expect(await must(db.from("contracts").select("id").eq("customer_id", customer.id))).toHaveLength(0);
});

test("flera avtal på samma produkt går att skapa i samma ögonblick", async ({ as }) => {
  const first = await as("a");
  const customers = await insertCustomers(world.a.id, 6);
  const pages = [first, ...await Promise.all(customers.slice(1).map(() => first.context().newPage()))];
  await Promise.all(pages.map(async (page, index) => {
    await page.goto(`/app/contracts/new?customer_id=${customers[index].id}`);
    await page.locator('select[name="product_id"]').selectOption(world.a.product!.id);
  }));
  // Avtalen låste varandra i databasen och försöktes igen utan slut, tills ingen kunde använda Kundexa.
  await Promise.all(pages.map((page) => page.getByRole("button", { name: "Skapa avtalet och visa det" }).click()));
  await Promise.all(pages.map((page) => expect(page).toHaveURL(/\/app\/contracts\/[0-9a-f-]{36}/)));
});

test("ett samtal utanför Kundexa registreras för hand och räcker för att skicka avtalet", async ({ seller: { page, person } }) => {
  const [customer] = await insertCustomers(world.a.id, 1);
  await db.from("customers").update({ assigned_user_id: person.userId }).eq("id", customer.id).throwOnError();
  await page.goto(`/app/contracts/new?customer_id=${customer.id}`);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Registrera granskningsbart samtal" }) });
  await form.locator('select[name="disposition"]').selectOption({ index: 1 });
  await form.locator('[name="note"]').fill("Kunden ringde upp från mobilen och vill ha avtalet.");
  await form.locator('input[name="confirmed"]').check();
  await form.getByRole("button", { name: "Registrera granskningsbart samtal" }).click();
  await expect(page.getByText("Avtalsgrundande", { exact: true }).first()).toBeVisible();
  const call = await must(db.from("calls").select("id,status").eq("customer_id", customer.id).single());
  expect(call.status).toBe("completed");
  const id = await createDraft(page, { customerId: customer.id, callId: call.id });
  await send(page, id, "email");
  await deliveredEmail(id);
});

test("avbrutet avtal: länken slutar gälla och avtalet kan inte raderas", async ({ seller: { page, person }, as, anonymous }) => {
  const { id } = await sentContract(page, person);
  const { link } = await deliveredEmail(id);
  await page.goto(`/app/contracts/${id}`);
  await page.getByRole("button", { name: "Avbryt avtalet" }).click();
  await expectMessage(page, "är avbrutet");
  const visitor = await anonymous();
  await visitor.goto(link);
  await expect(visitor.getByText("Denna länk är inte längre aktiv.")).toBeVisible();
  const owner = await as("a", "owner");
  await owner.goto(`/app/contracts/${id}`);
  await owner.getByRole("button", { name: "Radera avtalet" }).click();
  await expectError(owner, "kan därför inte raderas");
  expect((await contractRow(id)).status).toBe("cancelled");
});

test("ett ingånget avtal går inte att avbryta eller skicka igen", async ({ seller: { page, person }, anonymous }) => {
  const { id } = await sentContract(page, person);
  const { link } = await deliveredEmail(id);
  await answer(await anonymous(), link, { name: "Karin Kund", decision: "Acceptera avtalet" });
  await expect.poll(async () => (await contractRow(id)).status).toBe("accepted");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByRole("button", { name: "Avbryt avtalet" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Lås och skicka" })).toBeDisabled();
});

test("ett annat företag når varken avtalet eller dokumentet", async ({ seller: { page, person }, as }) => {
  const { id } = await sentContract(page, person);
  const document = await must(db.from("contract_documents").select("id").eq("contract_id", id).limit(1).single());
  const outsider = await asUser(world.b.people.owner!);
  expect(await visible(outsider, "contracts", id)).toBe(false);
  expect(await visible(outsider, "contract_documents", document.id)).toBe(false);
  const other = await as("b", "owner");
  expect((await other.request.get(`/api/v1/contracts/${id}/documents/${document.id}`)).status()).toBeGreaterThanOrEqual(400);
  expect((await page.request.get(`/api/v1/contracts/${id}/documents/${document.id}`)).headers()["content-type"]).toContain("application/pdf");
  await other.goto(`/app/contracts/${id}`);
  await expect(other.getByText(/finns inte|kunde inte hittas|404/i).first()).toBeVisible();
});
