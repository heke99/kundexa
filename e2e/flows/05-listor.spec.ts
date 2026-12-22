import { addToList, createActiveList, createCustomer, shareWithTeam, visible, type Customer } from "../support/forms";
import { asUser, db, must, unique } from "../support/services";
import { expect, test } from "../support/test";
import { card, expectError, expectMessage } from "../support/ui";
import { world } from "../support/world";

test.describe.configure({ mode: "serial" });

let list: { id: string; name: string };
let prospects: Customer[];

test("administratören skapar en lista, aktiverar den och lägger in kunder", async ({ as }) => {
  const page = await as("a", "admin");
  prospects = [await createCustomer(page), await createCustomer(page)];
  list = await createActiveList(page);
  await addToList(page, list.id, prospects);
  const members = await must(db.from("customer_list_members").select("customer_id").eq("list_id", list.id));
  expect(members.map((member) => member.customer_id).sort()).toEqual(prospects.map((prospect) => prospect.id).sort());
});

test("säljaren ser listan först när den delats med teamet", async ({ as }) => {
  const seller = await asUser(world.a.people.sales!);
  expect(await visible(seller, "customer_lists", list.id)).toBe(false);
  await shareWithTeam(await as("a", "admin"), list.id, world.a.teamId);
  expect(await visible(seller, "customer_lists", list.id)).toBe(true);
  const page = await as("a", "sales");
  await page.goto("/app/lists");
  await expect(page.getByRole("link", { name: list.name })).toBeVisible();
  await page.getByRole("row", { name: list.name }).getByRole("link", { name: "Ring" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/dialer/lists/${list.id}`));
});

test("säljaren får inte skapa eller ändra listor", async ({ as }) => {
  const page = await as("a", "sales");
  await page.goto("/app/lists");
  await expect(page.getByRole("heading", { name: "Ny lista" })).toHaveCount(0);
  const seller = await asUser(world.a.people.sales!);
  const { error } = await seller.rpc("update_customer_list_configuration", { p_list_id: list.id, p_name: "Kapad", p_description: "", p_status: "active", p_dialing_mode: "manual", p_priority: 1, p_start_time: "09:00", p_end_time: "18:00", p_max_attempts: 1, p_retry_delay_minutes: 1, p_auto_next_delay_seconds: 1, p_callback_policy: "both", p_allow_skip: true, p_allow_browse: true, p_lock_to_seller: true, p_script: "", p_timezone: "Europe/Stockholm", p_allowed_days: [1], p_recording_enabled: false, p_starts_at: null, p_ends_at: null });
  expect(error?.message).toContain("permission");
});

test("en pausad säljare tappar listan även om teamet har den", async ({ as }) => {
  const page = await as("a", "admin");
  await page.goto(`/app/lists/${list.id}`);
  const sellers = page.locator("form").filter({ has: page.getByRole("button", { name: "Synkronisera säljare" }) });
  await sellers.locator(`input[value="${world.a.people.sales!.userId}"]`).check();
  await sellers.getByRole("button", { name: "Synkronisera säljare" }).click();
  await expect(page).toHaveURL(/saved=1/);
  const setStatus = async (status: string) => {
    await page.goto(`/app/lists/${list.id}`);
    await page.getByText("Pausa eller begränsa en säljare").click();
    const row = page.locator(".assignment-settings form").filter({ hasText: world.a.people.sales!.name });
    await row.locator('[name="status"]').selectOption(status);
    await row.getByRole("button").click();
    await expect(page).toHaveURL(/saved=1/);
  };
  const seller = await asUser(world.a.people.sales!);
  await setStatus("paused");
  expect(await visible(seller, "customer_lists", list.id)).toBe(false);
  await setStatus("active");
  expect(await visible(seller, "customer_lists", list.id)).toBe(true);
});

test("teamledaren skapar en lista för sitt team men inte för ett annat", async ({ as }) => {
  const page = await as("a", "team_lead");
  const own = await createActiveList(page, { team: "Säljteam Nord" });
  expect(await must(db.from("customer_lists").select("team_id").eq("id", own.id).single())).toEqual({ team_id: world.a.teamId });
  await page.goto("/app/lists");
  const form = card(page, "Ny lista");
  // Teamet får gärna saknas i valet. Finns det där ska servern säga nej.
  const other = form.getByLabel("Team").locator("option", { hasText: "Säljteam Syd" });
  if (await other.count() === 0) return;
  await form.getByLabel("Listnamn").fill(unique("Fel team"));
  await form.getByLabel("Team").selectOption({ label: "Säljteam Syd" });
  await form.getByRole("button", { name: "Skapa och konfigurera" }).click();
  await expectError(page, /.+/);
});

test("ett eget utfall går att lägga till och prospekt med utfallet inte intresserad går att lägga tillbaka", async ({ as }) => {
  const page = await as("a", "admin");
  await page.goto(`/app/lists/${list.id}`);
  const outcome = page.locator("form").filter({ has: page.getByLabel("Nyckel") });
  await outcome.getByLabel("Nyckel").fill("offert_skickad");
  await outcome.getByLabel("Namn").fill("Offert skickad");
  await outcome.getByRole("button").click();
  await expect(page).toHaveURL(/saved=1/);
  await expect(page.getByText("Offert skickad").first()).toBeVisible();

  const { error } = await db.from("customer_list_members").update({ state: "completed", outcome: "not_interested", completed_at: new Date().toISOString() }).eq("list_id", list.id).eq("customer_id", prospects[1].id);
  expect(error).toBeNull();
  await page.goto(`/app/lists/${list.id}`);
  const requeue = page.locator("form").filter({ has: page.getByRole("button", { name: "Lägg tillbaka i listan" }) });
  await requeue.locator('input[value="not_interested"]').check();
  await requeue.getByRole("button", { name: "Lägg tillbaka i listan" }).click();
  await expectMessage(page, "1 prospekt är lagda tillbaka");
});

test("kampanjer skapas och en lista kan delas via kampanjen", async ({ as }) => {
  const page = await as("a", "admin");
  const name = unique("Kampanj");
  await page.goto("/app/campaigns");
  await page.getByLabel(/^(Namn|Kampanjnamn)/).first().fill(name);
  await page.getByRole("button", { name: /Skapa/ }).first().click();
  await expect(page.getByText(name).first()).toBeVisible();
  const campaign = await must(db.from("campaigns").select("id,tenant_id").eq("name", name).single());
  expect(campaign.tenant_id).toBe(world.a.id);
  await page.goto(`/app/lists/${list.id}`);
  await page.getByLabel("Kampanj (valfritt)").selectOption(campaign.id);
  await page.getByRole("button", { name: "Spara delning" }).click();
  await expectMessage(page, "Listan är delad");
});

test("ett annat företag ser varken listan eller medlemmarna", async () => {
  const outsider = await asUser(world.b.people.owner!);
  expect(await visible(outsider, "customer_lists", list.id)).toBe(false);
  const { data } = await outsider.from("customer_list_members").select("id").eq("list_id", list.id);
  expect(data).toEqual([]);
  const { error } = await outsider.rpc("add_customers_to_list", { p_list_id: list.id, p_customer_ids: [prospects[0].id] });
  expect(error).not.toBeNull();
});
