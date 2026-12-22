// Avtal via SMS: länk och kod, leveranskvitton och kundens svar i ett SMS.
import { answer, contractRow, deliveredEmail, deliveredSms, sentContract } from "../support/contracts";
import { signedInSeller } from "../support/sellers";
import { db, must, randomPhone, smsReceipt, smsReply } from "../support/services";
import { expect, test } from "../support/test";
import { expectError } from "../support/ui";
import { readWorld } from "../support/world";

const world = readWorld();
test.describe.configure({ mode: "parallel" });

const wrong = (code: string) => (code.startsWith("A") ? "B" : "A") + code.slice(1);

test("avtalet kommer som SMS, och koden krävs för att acceptera", async ({ seller: { page, person }, anonymous }) => {
  const { id, customer } = await sentContract(page, person, "sms");
  const { sms, link, code } = await deliveredSms(id);
  expect(sms.to).toEqual([customer.phone]);
  expect(sms.body).toContain(`${world.a.name} Avtal AB`);
  expect(sms.body, "SMS-svar är avstängt för företaget, så kunden ska inte uppmanas att svara JA").not.toContain("Svara JA");
  expect(code).toBeTruthy();

  const visitor = await anonymous();
  await answer(visitor, link, { name: "Fel Kod", decision: "Acceptera avtalet", code: wrong(code!) });
  await expectError(visitor, "Acceptanskoden stämmer inte");
  expect((await contractRow(id)).status).not.toBe("accepted");

  await answer(visitor, link, { name: "Rätt Kod", decision: "Acceptera avtalet", code });
  await expect(visitor.getByRole("heading", { name: "Din acceptans är registrerad" })).toBeVisible();
  expect((await contractRow(id)).status).toBe("accepted");
});

test("koden går inte att gissa: försöken tar slut", async ({ seller: { page, person }, anonymous }) => {
  const { id } = await sentContract(page, person, "sms");
  const { link, code } = await deliveredSms(id);
  const visitor = await anonymous();
  const { id: requestId } = await must(db.from("contract_acceptance_requests").select("id").eq("contract_id", id).single());
  const counters = () => must(db.from("rate_limit_counters").select("window_started_at,request_count").eq("bucket_key", `public-accept:${requestId}`));
  await answer(visitor, link, { name: "Gissare", decision: "Acceptera avtalet", code: wrong(code!) });
  await expectError(visitor, "Acceptanskoden stämmer inte");
  await answer(visitor, link, { name: "Gissare", decision: "Acceptera avtalet", code: wrong(code!) });
  await expect.poll(async () => (await counters()).reduce((sum, row) => sum + row.request_count, 0), { message: "varje gissning räknas" }).toBe(2);

  // Gränsen är tio per klockminut. Räkna upp den här och nästa minut, så att
  // testet inte beror på när på minuten det körs.
  const minute = Math.floor(Date.now() / 60_000) * 60_000;
  await db.from("rate_limit_counters").upsert([0, 1, 2].map((offset) => ({
    tenant_id: world.a.id, bucket_key: `public-accept:${requestId}`, window_started_at: new Date(minute + offset * 60_000).toISOString(), request_count: 10,
  })), { onConflict: "tenant_id,bucket_key,window_started_at" }).throwOnError();
  await answer(visitor, link, { name: "Gissare", decision: "Acceptera avtalet", code });
  await expectError(visitor, "För många försök");
  expect((await contractRow(id)).status).not.toBe("accepted");
});

test("båda kanalerna: koden i SMS:et gäller, och mejlet skickas också", async ({ seller: { page, person }, anonymous }) => {
  const { id } = await sentContract(page, person, "both");
  const { link, code } = await deliveredSms(id);
  const { link: emailLink } = await deliveredEmail(id);
  expect(emailLink).toBe(link);
  const visitor = await anonymous();
  await answer(visitor, emailLink, { name: "Båda Vägarna", decision: "Acceptera avtalet", code });
  await expect(visitor.getByRole("heading", { name: "Din acceptans är registrerad" })).toBeVisible();
});

test("leveranskvittot syns på avtalet, och ett sent kvitto backar inte statusen", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person, "sms");
  const { sms } = await deliveredSms(id);
  const delivery = () => must(db.from("contract_deliveries").select("status").eq("contract_id", id).single());

  expect(await smsReceipt(sms, "Delivered", sms.callback_url.replace(/token=[^&]+/, "token=fel").replace("https://app.kundexa.test", "http://localhost:3000")), "fel token").toBe(403);
  expect((await delivery()).status).toBe("created");
  expect(await smsReceipt(sms, "Delivered")).toBe(204);
  expect((await delivery()).status).toBe("delivered");
  expect(await smsReceipt(sms, "Dispatched")).toBe(204);
  expect((await delivery()).status).toBe("delivered");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByText("Levererat", { exact: false }).first()).toBeVisible();
});

test("ett SMS som inte kom fram visas som misslyckat", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person, "sms");
  const { sms } = await deliveredSms(id);
  expect(await smsReceipt(sms, "Failed")).toBe(204);
  expect((await must(db.from("contract_deliveries").select("status").eq("contract_id", id).single())).status).toBe("failed");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByText("Misslyckad", { exact: false }).first()).toBeVisible();
});

test("ett JA i SMS räknas inte när företaget inte tar emot SMS-svar, men sparas i konversationen", async ({ seller: { page, person } }) => {
  const { id, customer } = await sentContract(page, person, "sms");
  const { sms, code } = await deliveredSms(id);
  expect(await smsReply(sms, `JA ${code}`)).toBe(204);
  expect((await contractRow(id)).status).not.toBe("accepted");
  const messages = await must(db.from("sms_messages").select("body,direction").eq("customer_id", customer.id).eq("direction", "inbound"));
  expect(messages).toEqual([{ body: `JA ${code}`, direction: "inbound" }]);
});

test.describe("företag som tar emot svar via SMS", () => {
  test.describe.configure({ mode: "serial" });
  const setSmsAcceptance = (enabled: boolean) => db.from("tenant_features").update({ enabled }).eq("tenant_id", world.b.id).eq("feature_key", "sms_acceptance").throwOnError();
  test.beforeAll(() => setSmsAcceptance(true));
  test.afterAll(() => setSmsAcceptance(false));

  test("JA med koden accepterar avtalet, en gång", async ({ browser }) => {
    const { page, person } = await signedInSeller(browser, "b");
    const { id } = await sentContract(page, person, "sms", "b");
    const { sms, code } = await deliveredSms(id);
    expect(sms.body).toContain(`Svara JA ${code}`);
    expect(await smsReply(sms, `JA ${code}`, { token: "fel" }), "fel token").toBe(403);
    expect(await smsReply(sms, `JA ${code}`, { from: randomPhone() }), "svar från ett annat nummer").toBe(204);
    expect((await contractRow(id)).status).not.toBe("accepted");

    const reply = `mo-${id}`;
    expect(await smsReply(sms, `ja ${code!.toLowerCase()}`, { id: reply })).toBe(204);
    expect((await contractRow(id)).status).toBe("accepted");
    expect(await smsReply(sms, `ja ${code!.toLowerCase()}`, { id: reply }), "omleverans").toBe(204);
    expect(await must(db.from("contract_acceptances").select("status").eq("contract_id", id))).toEqual([{ status: "accepted_via_sms" }]);
    await page.context().close();
  });

  test("NEJ med koden avböjer, och ett otydligt svar går till manuell granskning", async ({ browser }) => {
    const { page, person } = await signedInSeller(browser, "b");
    const declined = await sentContract(page, person, "sms", "b");
    const first = await deliveredSms(declined.id);
    expect(await smsReply(first.sms, `Nej ${first.code}`)).toBe(204);
    expect((await contractRow(declined.id)).status).toBe("declined");

    const unclear = await sentContract(page, person, "sms", "b");
    const second = await deliveredSms(unclear.id);
    expect(await smsReply(second.sms, "Kanske, ring mig")).toBe(204);
    expect((await contractRow(unclear.id)).status).not.toBe("accepted");
    expect(await must(db.from("contract_acceptances").select("status").eq("contract_id", unclear.id))).toEqual([]);
    await page.goto(`/app/contracts/${unclear.id}`);
    await expect(page.getByText("Kanske, ring mig")).toBeVisible();
    // Ett otydligt svar får inte stänga dörren för ett tydligt.
    expect(await smsReply(second.sms, `JA ${second.code}`)).toBe(204);
    expect((await contractRow(unclear.id)).status).toBe("accepted");
    await page.context().close();
  });
});
