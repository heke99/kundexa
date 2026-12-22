// Från samtalet till kundens svar.
import { answer, contractRow, createDraft, customerWithCall, deliveredEmail, interestedCall, send, sentContract } from "../support/contracts";
import { insertCustomers, visible } from "../support/forms";
import { Phone, providerEnded } from "../support/phone";
import { asUser, cronUntil, db, must } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { expectError, expectMessage } from "../support/ui";
import { readWorld, type Person } from "../support/world";

const world = readWorld();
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

test("en påminnelse skickas en gång", async ({ seller: { page, person } }) => {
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
