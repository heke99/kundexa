// Säljaren ringer från kundkortet.
import { createCustomer, visible, type Customer } from "../support/forms";
import { callRow, Phone, providerEnded, providerIncoming, tryToCall } from "../support/phone";
import { asUser, db, must, randomPhone, sinchEvent } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { signedInSeller } from "../support/sellers";
import { world } from "../support/world";

// Varje test har sin egen säljare och kan därför köras samtidigt med de andra.
test.describe.configure({ mode: "parallel" });

async function openCustomer(page: Page) {
  const phone = await Phone.on(page);
  const customer = await createCustomer(page);
  await phone.ready();
  return { phone, customer };
}

async function dial(page: Page, phone: Phone) {
  const before = await phone.count();
  await page.getByRole("button", { name: "Ring via telefoni" }).click();
  return phone.nextCall(before);
}

/** En timme fram i företagets tid, som ett `datetime-local`-fält vill ha den. */
const inOneHour = () => new Date(Date.now() + 3_600_000).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }).slice(0, 16).replace(" ", "T");

const afterCall = (page: Page) => page.locator(".manual-after-call");

async function saveOutcome(page: Page, outcome: string, note?: string) {
  await expect(afterCall(page)).toBeVisible();
  await afterCall(page).getByRole("radio", { name: outcome }).click();
  if (note) await afterCall(page).getByLabel("Anteckning").fill(note);
  await afterCall(page).getByRole("button", { name: "Spara efterarbete" }).click();
  await expect(afterCall(page)).toHaveCount(0);
}

test("ett besvarat samtal: ringer, svarar, läggs på och efterarbetas", async ({ seller: { page, person } }) => {
  const { phone, customer } = await openCustomer(page);
  const call = await dial(page, phone);
  expect(call.to).toBe(customer.phone);
  const number = await must(db.from("phone_numbers").select("number_e164").eq("tenant_id", world.a.id).single());
  expect(call.cli).toBe(number.number_e164);

  const ice = await providerIncoming(call.id, await phone.userId(), customer.phone);
  expect(ice.body).toMatchObject({ action: { name: "connectPstn", number: customer.phone, cli: number.number_e164 } });
  await phone.emit("onCallRinging");
  await phone.answer(call);
  await expect(page.getByText("Samtalet är uppkopplat i webbläsaren")).toBeVisible();
  await expect.poll(async () => (await callRow(call.callId)).status).toBe("answered");

  await page.getByRole("button", { name: /Lägg på/ }).click();
  await expect.poll(async () => (await phone.latest()).ended).toBe(true);
  await providerEnded(call.id, "ANSWERED", 42);
  await saveOutcome(page, "Inte intresserad", "Har redan leverantör");
  expect(await callRow(call.callId)).toMatchObject({
    status: "completed", disposition: "not_interested", notes: "Har redan leverantör", duration_seconds: 42,
    user_id: person.userId, customer_id: customer.id, tenant_id: world.a.id, to_number: customer.phone,
  });
  await page.goto(`/app/customers/${customer.id}`);
  await expect(page.getByText("Utgående samtal")).toBeVisible();
  await expect(page.getByText("Har redan leverantör").first()).toBeVisible();
  await page.goto("/app/calls");
  await expect(page.getByText(customer.name).first()).toBeVisible();
});

test("mikrofonen går att stänga av och knappval går fram", async ({ seller: { page } }) => {
  const { phone } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.answer(call);
  await page.getByRole("button", { name: "Stäng av mikrofonen" }).click();
  await expect.poll(async () => (await phone.latest()).muted).toBe(true);
  await page.getByRole("button", { name: "Slå på mikrofonen" }).click();
  await expect.poll(async () => (await phone.latest()).muted).toBe(false);
  await page.locator(".dtmf-pad").getByRole("button", { name: "5" }).click();
  await expect.poll(async () => (await phone.latest()).dtmf).toBe("5");
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED");
  await saveOutcome(page, "Inte intresserad");
});

test("inget svar och upptaget blir rätt utfall", async ({ seller: { page } }) => {
  const { phone } = await openCustomer(page);
  for (const [result, status, outcome, key] of [["NOANSWER", "unanswered", "Inget svar", "no_answer"], ["BUSY", "busy", "Upptaget", "busy"]] as const) {
    const call = await dial(page, phone);
    await phone.emit("onCallRinging");
    await phone.end("NoAnswer");
    await providerEnded(call.id, result);
    await saveOutcome(page, outcome);
    expect(await callRow(call.callId)).toMatchObject({ status, disposition: key, answered_at: null });
  }
});

test("leverantörens besked väger tyngre än webbläsarens", async ({ seller: { page } }) => {
  const { phone } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.emit("onCallEstablished");
  await expect.poll(async () => (await callRow(call.callId)).answered_at).not.toBeNull();
  await phone.end("HungUp");
  await providerEnded(call.id, "NOANSWER");
  await expect.poll(async () => (await callRow(call.callId))).toMatchObject({ status: "unanswered", answered_at: null });
  await saveOutcome(page, "Inget svar");
});

test("ett samtal utan reservation, från fel person eller till fel nummer kopplas inte", async ({ seller: { page } }) => {
  const { phone, customer } = await openCustomer(page);
  const user = await phone.userId();
  expect((await providerIncoming(crypto.randomUUID(), user, randomPhone())).body).toMatchObject({ action: { name: "hangup" } });
  const call = await dial(page, phone);
  expect((await providerIncoming(call.id, world.b.people.sales!.userId, customer.phone)).body).toMatchObject({ action: { name: "hangup" } });
  expect((await providerIncoming(call.id, user, randomPhone())).body).toMatchObject({ action: { name: "hangup" } });
  await phone.end("Canceled");
  await providerEnded(call.id, "NOANSWER");
  await saveOutcome(page, "Inget svar");
});

test("händelser med fel signatur eller gammal tid avvisas", async () => {
  const event = { event: "ace", callid: crypto.randomUUID(), timestamp: new Date().toISOString() };
  expect((await sinchEvent(event, { secret: Buffer.from("fel-hemlighet-fel-hemlighet").toString("base64") })).status).toBe(403);
  expect((await sinchEvent(event, { timestamp: new Date(Date.now() - 3_600_000).toISOString() })).status).toBe(403);
});

test("samma händelse två gånger ändrar ingenting", async ({ seller: { page } }) => {
  const { phone } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.answer(call);
  await phone.end("HungUp");
  const payload = { event: "dice", callid: call.id, timestamp: new Date().toISOString(), reason: "CALLEEHANGUP", result: "ANSWERED", duration: 17 };
  expect((await sinchEvent(payload)).body).toMatchObject({ duplicate: false, matched: true });
  expect((await sinchEvent(payload)).body).toMatchObject({ duplicate: true });
  await saveOutcome(page, "Inte intresserad");
  expect((await callRow(call.callId)).duration_seconds).toBe(17);
});

test("en personlig återkomst bokas i efterarbetet och bockas av i kön", async ({ seller: { page, person } }) => {
  const { phone, customer } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.answer(call);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED");
  await expect(afterCall(page)).toBeVisible();
  await afterCall(page).getByRole("radio", { name: "Återkomst" }).click();
  await afterCall(page).locator(".field", { hasText: "Tid för återkomst" }).getByRole("button").first().click();
  await afterCall(page).getByRole("button", { name: "Spara efterarbete" }).click();
  await expect(afterCall(page)).toHaveCount(0);
  const activity = await must(db.from("activities").select("id,assigned_user_id,callback_scope,status").eq("customer_id", customer.id).eq("type", "callback").single());
  expect(activity).toMatchObject({ assigned_user_id: person.userId, callback_scope: "personal", status: "open" });
  await page.goto("/app/callbacks");
  const row = page.getByRole("row", { name: customer.name });
  await expect(row).toBeVisible();
  await row.getByText("Fler val").click();
  await row.getByRole("button", { name: "Markera klar" }).click();
  await expect.poll(async () => (await must(db.from("activities").select("status").eq("id", activity.id).single())).status).toBe("completed");
});

test("kundkortets återkomst till hela teamet kan tas av en kollega", async ({ as, seller: { page } }) => {
  const { customer } = await openCustomer(page);
  await page.getByText("Boka återkomst").click();
  await page.getByLabel("Tidpunkt").fill(inOneHour());
  await page.getByLabel("Vem ringer tillbaka?").selectOption("global");
  await page.getByRole("button", { name: "Skapa återkomst" }).click();
  await expect(page).toHaveURL(/callback=created/);
  const colleague = await as("a", "sales2");
  await colleague.goto("/app/callbacks");
  await expect(colleague.getByRole("heading", { name: "Återkomster" })).toBeVisible();
  const row = colleague.getByRole("row", { name: customer.name });
  await expect(row).toContainText(customer.phone);
  await expect(row.getByRole("button", { name: "Ta återkomst" }), "tiden är inte inne").toBeDisabled();
  await db.from("activities").update({ due_at: new Date(Date.now() - 60_000).toISOString() }).eq("customer_id", customer.id).eq("type", "callback").throwOnError();
  await colleague.reload();
  await row.getByRole("button", { name: "Ta återkomst" }).click();
  await expect.poll(async () => (await must(db.from("activities").select("claimed_by").eq("customer_id", customer.id).eq("type", "callback").single())).claimed_by).toBe(world.a.people.sales2!.userId);
});

test("administratören kan skjuta upp och omfördela en återkomst", async ({ as, seller: { page } }) => {
  const { customer } = await openCustomer(page);
  await page.getByText("Boka återkomst").click();
  await page.getByLabel("Tidpunkt").fill(inOneHour());
  await page.getByRole("button", { name: "Skapa återkomst" }).click();
  await expect(page).toHaveURL(/callback=created/);
  const activity = () => must(db.from("activities").select("assigned_user_id,snoozed_until,status").eq("customer_id", customer.id).eq("type", "callback").single());
  const admin = await as("a", "admin");
  const open = async () => {
    await admin.goto("/app/callbacks");
    const row = admin.getByRole("row", { name: customer.name });
    await row.getByText("Fler val").click();
    return row;
  };
  await (await open()).getByRole("button", { name: "Snooza" }).click();
  await expect.poll(async () => (await activity()).snoozed_until).not.toBeNull();
  const row = await open();
  await row.getByLabel("Omfördela").selectOption(world.a.people.sales2!.userId);
  await row.getByRole("button", { name: "Omfördela" }).click();
  await expect.poll(async () => (await activity()).assigned_user_id).toBe(world.a.people.sales2!.userId);
});

test("den som får en omfördelad återkomst ser kunden och kan ringa", async ({ browser, seller: { page } }) => {
  const { customer } = await openCustomer(page);
  const holder = await signedInSeller(browser, "a");
  await db.from("activities").insert({ tenant_id: world.a.id, customer_id: customer.id, type: "callback", status: "open", title: "Återkomst", due_at: new Date(Date.now() + 3_600_000).toISOString(), callback_scope: "personal", assigned_user_id: holder.person.userId }).throwOnError();
  const colleague = holder.page;
  const phone = await Phone.on(colleague);
  await colleague.goto("/app/callbacks");
  await colleague.getByRole("row", { name: customer.name }).getByRole("link", { name: "Ring", exact: true }).click();
  await phone.ready();
  const call = await dial(colleague, phone);
  expect(call.to).toBe(customer.phone);
  await phone.answer(call);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED");
  await saveOutcome(colleague, "Inte intresserad");
  const activity = await must(db.from("activities").select("status").eq("customer_id", customer.id).eq("type", "callback").single());
  expect(activity.status).toBe("completed");
  // Klart: kunden hör fortfarande till sin säljare och syns inte längre för kollegan.
  expect(await visible(await asUser(holder.person), "customers", customer.id)).toBe(false);
  await holder.page.context().close();
});

test("Ring inte igen och NIX spärrar kunden och servern vägrar nästa samtal", async ({ seller: { page } }) => {
  for (const outcome of ["Ring inte igen", "NIX-registrerad"]) {
    const { phone, customer } = await openCustomer(page);
    const call = await dial(page, phone);
    await phone.answer(call);
    await phone.end("HungUp");
    await providerEnded(call.id, "ANSWERED");
    await saveOutcome(page, outcome, "Vill inte bli uppringd");
    const policy = await must(db.rpc("evaluate_contact_policy_for_tenant", { p_tenant_id: world.a.id, p_customer_id: customer.id, p_channel: "call" }));
    expect(policy).toMatchObject({ allowed: false });
    const refused = await tryToCall(page, customer);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.message).toBeTruthy();
  }
});

test("en stängd flik mitt i samtalet låser inte säljaren", async ({ seller: { page } }) => {
  const context = page.context();
  const { phone } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.answer(call);
  await page.close();
  await providerEnded(call.id, "ANSWERED");
  const next = await context.newPage();
  const fresh = await openCustomer(next);
  const second = await dial(next, fresh.phone);
  await fresh.phone.end("Canceled");
  await providerEnded(second.id, "NOANSWER");
  await saveOutcome(next, "Inget svar");
});

test("en telefon som inte kan registrera sig säger det i stället för att ringa", async ({ seller: { page } }) => {
  await Phone.on(page, { failRegistration: true });
  await createCustomer(page);
  await expect(page.getByText("Webbtelefonen kunde inte registrera sig. Ladda om sidan och försök igen.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Ring via telefoni" })).toBeDisabled();
  expect(await must(db.from("calls").select("id").eq("customer_id", page.url().match(/customers\/([0-9a-f-]{36})/)![1]))).toHaveLength(0);
});

test("ringknappen är spärrad tills telefonen är registrerad", async ({ seller: { page } }) => {
  const phone = await Phone.on(page, { registrationDelay: 6_000 });
  await createCustomer(page);
  await expect(page.getByText("Ringer Kund")).toBeVisible();
  await page.waitForTimeout(2_000);
  await expect(page.getByRole("button", { name: "Ring via telefoni" })).toBeDisabled({ timeout: 1_000 });
  await expect(page.getByText("Webbtelefonen startar…")).toBeVisible();
  await phone.ready();
  await expect(page.getByRole("button", { name: "Ring via telefoni" })).toBeEnabled();
});

test("ett annat företag ser inte samtalet och kan inte ringa kunden", async ({ as, seller: { page } }) => {
  const { phone, customer }: { phone: Phone; customer: Customer } = await openCustomer(page);
  const call = await dial(page, phone);
  await phone.end("Canceled");
  await providerEnded(call.id, "NOANSWER");
  await saveOutcome(page, "Inget svar");
  const outsider = await asUser(world.b.people.owner!);
  expect(await visible(outsider, "calls", call.callId)).toBe(false);
  const other = await as("b", "sales");
  await other.goto("/app/dialer");
  expect((await tryToCall(other, customer)).status).toBeGreaterThanOrEqual(400);
  expect(await must(db.from("calls").select("id").eq("customer_id", customer.id))).toHaveLength(1);
  expect(await visible(await asUser(world.a.people.quality!), "calls", call.callId)).toBe(true);
});
