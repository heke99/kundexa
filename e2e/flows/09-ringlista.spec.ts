// Säljaren arbetar av en ringlista: hand för hand och automatiskt.
import { addToList, createActiveList, insertCustomers, shareWithTeam, type Customer } from "../support/forms";
import { AFTER_CALL_TIMEOUT, callRow, Phone, providerEnded } from "../support/phone";
import { signedInSeller } from "../support/sellers";
import { db, must } from "../support/services";
import { knownIssue } from "../support/known-issues";
import { expect, test, type Page } from "../support/test";
import { readWorld } from "../support/world";

const world = readWorld();
// Varje test har egna säljare och en egen lista.
test.describe.configure({ mode: "parallel" });

type Fixture = { list: { id: string; name: string }; customers: Customer[] };

async function sharedList(page: Page, count: number, mode: "manual" | "automatic"): Promise<Fixture> {
  const customers = await insertCustomers(world.a.id, count);
  const list = await createActiveList(page, { mode });
  await addToList(page, list.id, customers);
  await shareWithTeam(page, list.id, world.a.teamId);
  return { list, customers };
}

async function startSession(page: Page, listId: string) {
  const phone = await Phone.on(page);
  await page.goto(`/app/dialer/lists/${listId}`);
  await phone.ready();
  await page.getByRole("button", { name: "Starta", exact: true }).click();
  return phone;
}

const members = async (listId: string) => must(db.from("customer_list_members").select("customer_id,state,outcome,attempts,claimed_by,next_attempt_at").eq("list_id", listId));
const afterCall = (page: Page) => page.locator(".after-call-panel");
const currentCustomer = (page: Page) => page.locator(".dialer-customer-card h2");

test("manuell lista: hoppa över, ring, efterarbeta och få nästa prospekt", async ({ as, seller: { page, person } }) => {
  const { list, customers } = await sharedList(await as("a", "admin"), 3, "manual");
  const phone = await startSession(page, list.id);
  await expect(currentCustomer(page)).toBeVisible();
  const skipped = await currentCustomer(page).innerText();
  await page.getByRole("button", { name: "Hoppa över" }).click();
  await expect(currentCustomer(page)).not.toHaveText(skipped);

  const first = customers.find((customer) => customer.name === skipped)!;
  const name = await currentCustomer(page).innerText();
  const called = customers.find((customer) => customer.name === name)!;
  expect(called.id).not.toBe(first.id);
  await page.locator(".dialer-call-controls .call-button").click();
  const call = await phone.nextCall(0);
  expect(call.to).toBe(called.phone);
  await phone.answer(call);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED", 30);
  await expect(afterCall(page)).toBeVisible({ timeout: AFTER_CALL_TIMEOUT });
  await afterCall(page).getByRole("radio", { name: "Inte intresserad" }).click();
  await afterCall(page).getByRole("button", { name: "Spara och hämta nästa" }).click();
  await expect(currentCustomer(page)).not.toHaveText(name);
  expect(await callRow(call.callId)).toMatchObject({ status: "completed", disposition: "not_interested", user_id: person.userId });
  const member = (await members(list.id)).find((row) => row.customer_id === called.id)!;
  expect(member).toMatchObject({ outcome: "not_interested", attempts: 1, claimed_by: null });
  await page.getByRole("button", { name: "Pausa" }).click();
  await expect(page.getByText("Ringsessionen är pausad")).toBeVisible();
  await page.getByRole("button", { name: "Avsluta session" }).click();
  await expect(page.getByText("Ringsessionen är avslutad")).toBeVisible();
  expect((await members(list.id)).every((row) => row.claimed_by === null)).toBe(true);
});

test("automatisk lista: inget svar registreras själv, nästa rings upp och listan tar slut", async ({ as, seller: { page } }) => {
  const { list, customers } = await sharedList(await as("a", "admin"), 2, "automatic");
  const phone = await startSession(page, list.id);
  const first = await phone.nextCall(0);
  await phone.emit("onCallRinging");
  await phone.end("NoAnswer");
  await providerEnded(first.id, "NOANSWER");
  await expect(page.getByText("registrerat automatiskt")).toBeVisible({ timeout: AFTER_CALL_TIMEOUT });
  const second = await phone.nextCall(1);
  expect([first.to, second.to].sort()).toEqual(customers.map((customer) => customer.phone).sort());
  await phone.answer(second);
  await phone.end("HungUp");
  await providerEnded(second.id, "ANSWERED", 12);
  await afterCall(page).getByRole("radio", { name: "Inte intresserad" }).click();
  await afterCall(page).getByRole("button", { name: "Spara och ring nästa" }).click();
  await expect(page.getByText("Listan är färdig för tillfället")).toBeVisible();
  const rows = await members(list.id);
  const unanswered = rows.find((row) => row.customer_id === customers.find((customer) => customer.phone === first.to)!.id)!;
  expect(unanswered).toMatchObject({ outcome: "no_answer", attempts: 1 });
  expect(new Date(unanswered.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);
});

test("ett tekniskt fel hos leverantören stoppar den automatiska listan i stället för att bränna prospekt", async ({ as, seller: { page } }) => {
  const { list } = await sharedList(await as("a", "admin"), 2, "automatic");
  const phone = await startSession(page, list.id);
  const call = await phone.nextCall(0);
  await phone.end("Failure");
  await providerEnded(call.id, "FAILED");
  await expect.poll(async () => (await callRow(call.callId)).status).toBe("failed");
  await expect(page.getByText("Ringsessionen är pausad")).toBeVisible({ timeout: AFTER_CALL_TIMEOUT });
  expect(await phone.count()).toBe(1);
  expect((await members(list.id)).map((row) => row.outcome)).toEqual([null, null]);
});

test("två säljare får aldrig samma prospekt", async ({ as, browser, seller: { page: one } }) => {
  const { page: two } = await signedInSeller(browser, "a");
  const { list } = await sharedList(await as("a", "admin"), 2, "manual");
  await Promise.all([startSession(one, list.id), startSession(two, list.id)]);
  await expect(currentCustomer(one)).toBeVisible();
  await expect(currentCustomer(two)).toBeVisible();
  expect(await currentCustomer(one).innerText()).not.toBe(await currentCustomer(two).innerText());
  await two.context().close();
});

test("en återkomst i listan kommer tillbaka när det är dags", async ({ as, seller: { page } }) => {
  const { list, customers } = await sharedList(await as("a", "admin"), 1, "manual");
  const phone = await startSession(page, list.id);
  await page.locator(".dialer-call-controls .call-button").click();
  const call = await phone.nextCall(0);
  await phone.answer(call);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED");
  await expect(afterCall(page)).toBeVisible({ timeout: AFTER_CALL_TIMEOUT });
  await afterCall(page).getByRole("radio", { name: "Återkomst bokad" }).click();
  await afterCall(page).locator('input[type="datetime-local"]').fill(new Date(Date.now() + 3_600_000).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" }).slice(0, 16).replace(" ", "T"));
  await afterCall(page).getByLabel("Anteckning").fill("Ring igen om en timme");
  await afterCall(page).getByRole("button", { name: "Spara och hämta nästa" }).click();
  await expect(page.getByText("Listan är färdig för tillfället")).toBeVisible();
  // Timmen går.
  const { error } = await db.from("activities").update({ due_at: new Date(Date.now() - 60_000).toISOString() }).eq("customer_id", customers[0].id).eq("type", "callback");
  expect(error).toBeNull();
  await page.getByRole("button", { name: "Kontrollera igen" }).click();
  await expect(currentCustomer(page)).toHaveText(customers[0].name);
});

test("efterarbetet öppnas direkt när det första samtalet i listan är slut", async ({ as, seller: { page } }) => {
  knownIssue("KF-08");
  const { list } = await sharedList(await as("a", "admin"), 1, "manual");
  const phone = await startSession(page, list.id);
  await page.locator(".dialer-call-controls .call-button").click();
  const call = await phone.nextCall(0);
  await phone.answer(call);
  await page.waitForTimeout(2_000);
  await phone.end("HungUp");
  await providerEnded(call.id, "ANSWERED");
  await expect(afterCall(page)).toBeVisible({ timeout: 8_000 });
});
