// Leveranskvitton från e-posttjänsten: det enda som visar säljaren att mejlet kom fram.
import { contractRow, deliveredEmail, sentContract } from "../support/contracts";
import { db, must, resendEvent } from "../support/services";
import { expect, test } from "../support/test";
import { world } from "../support/world";

test.describe.configure({ mode: "parallel" });

const providerId = async (contractId: string) => (await must(db.from("email_messages").select("provider_message_id").eq("contract_id", contractId).eq("status", "sent").single())).provider_message_id as string;
const delivery = async (contractId: string) => (await must(db.from("contract_deliveries").select("status").eq("contract_id", contractId).single())).status;

test("levererat och öppnat följer med till avtalet", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  const email = await providerId(id);
  expect((await resendEvent(world.a.id, "email.delivered", email)).status).toBe(200);
  expect(await delivery(id)).toBe("delivered");
  expect((await contractRow(id)).status).toBe("delivered");
  expect((await resendEvent(world.a.id, "email.opened", email)).status).toBe(200);
  expect(await delivery(id)).toBe("opened");
  expect((await resendEvent(world.a.id, "email.delivered", email)).status).toBe(200);
  expect(await delivery(id), "ett sent kvitto backar inte statusen").toBe("opened");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByText("Öppnad", { exact: false }).first()).toBeVisible();
});

test("kvitton för samma mejl i samma ögonblick tas alla emot", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  const email = await providerId(id);
  const receipts = await Promise.all(["sent", "delivered", "opened", "sent", "delivered", "opened"].map((type) => resendEvent(world.a.id, `email.${type}`, email)));
  expect(receipts.map((receipt) => receipt.status)).toEqual([200, 200, 200, 200, 200, 200]);
  expect(await must(db.from("email_delivery_events").select("id,email_messages!inner(contract_id)").eq("email_messages.contract_id", id))).toHaveLength(6);
  // Vilket av dem som hände sist är slump här. Nästa kvitto räknas som vanligt.
  expect((await resendEvent(world.a.id, "email.opened", email)).status).toBe(200);
  expect(await delivery(id)).toBe("opened");
});

test("ett mejl som studsar syns som misslyckat, så att säljaren kan agera", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  expect((await resendEvent(world.a.id, "email.bounced", await providerId(id), { data: { bounce: { message: "Adressen finns inte" } } })).status).toBe(200);
  expect(await delivery(id)).toBe("bounced");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByText("Studsade", { exact: false }).first()).toBeVisible();
});

test("fel signatur, gammal tidsstämpel och okänt mejl", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  const email = await providerId(id);
  const forged = `whsec_${Buffer.from("inte rätt nyckel").toString("base64")}`;
  expect((await resendEvent(world.a.id, "email.delivered", email, { secret: forged })).status).toBe(401);
  expect((await resendEvent(world.a.id, "email.delivered", email, { timestamp: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
  expect(await delivery(id)).toBe("sent");
  expect((await resendEvent(world.a.id, "email.delivered", "finns-inte")).body).toMatchObject({ unmatched: true });
  const event = `msg_${id}`;
  expect((await resendEvent(world.a.id, "email.delivered", email, { id: event })).body).not.toHaveProperty("duplicate");
  expect((await resendEvent(world.a.id, "email.delivered", email, { id: event })).body).toMatchObject({ duplicate: true });
});

test("alla företag delar konto: ett kvitto till företag B:s adress hamnar på rätt avtal", async ({ seller: { page, person } }) => {
  const { id } = await sentContract(page, person);
  await deliveredEmail(id);
  expect((await resendEvent(world.b.id, "email.delivered", await providerId(id))).status).toBe(200);
  expect(await delivery(id)).toBe("delivered");
});
