// Plattformsägarens vardag: centrala listor och företagens status.
import { knownIssue } from "../support/known-issues";
import { asUser, db, must, randomPhone, unique } from "../support/services";
import { expect, test } from "../support/test";
import { newCompany, setStatus } from "../support/platform";
import { card, expectMessage, signIn } from "../support/ui";
import { world } from "../support/world";

test.describe.configure({ mode: "parallel" });

test("plattformsägaren ser plattformssidan direkt efter inloggning", async ({ page }) => {
  knownIssue("KF-01");
  await signIn(page, world.platformOwner.email);
  await expect(page).toHaveURL(/\/app\/platform/);
  await expect(page.getByRole("heading", { name: "Plattformsadministration" })).toBeVisible({ timeout: 5_000 });
});

test("en central lista importeras, tilldelas ett företag, delas ut och återkallas", async ({ as }) => {
  const page = await as("platform");
  const name = unique("Central");
  const rows = Array.from({ length: 5 }, (_, index) => `${unique("Bolag")},${randomPhone()},${index < 4 ? "Malmö" : "Lund"}`);
  await page.goto("/app/platform/lists");
  const form = card(page, "Importera central lista");
  await form.getByLabel("Listnamn").fill(name);
  await form.locator('input[type="file"]').setInputFiles({ name: "central.csv", mimeType: "text/csv", buffer: Buffer.from(`Företagsnamn,Telefon,Ort\n${rows.join("\n")}\n`) });
  await form.getByRole("button", { name: "Importera till listbanken" }).click();
  await expect(page.getByRole("row", { name })).toContainText("5");

  const allocate = card(page, "Tilldela till tenant");
  await allocate.getByLabel("Central lista").selectOption({ label: `${name} · 5 tillgängliga` });
  await allocate.locator('select[name="tenant_id"]').selectOption(world.a.id);
  const local = unique("Tilldelad");
  await allocate.getByLabel("Namn i tenantens system").fill(local);
  await allocate.locator('input[name="count"]').fill("10");
  await allocate.getByLabel("Ort").fill("Malmö");
  await allocate.getByRole("button", { name: "Materialisera och tilldela" }).click();
  await expectMessage(page, "Listan tilldelades");
  const list = await must(db.from("customer_lists").select("id").eq("tenant_id", world.a.id).eq("name", local).single());
  const members = () => must(db.from("customer_list_members").select("id,customer_id,state").eq("list_id", list.id));
  expect(await members(), "bara de fyra i Malmö").toHaveLength(4);
  expect(await must((await asUser(world.b.people.owner!)).from("customer_lists").select("id").eq("id", list.id)), "ett annat företag ser den inte").toHaveLength(0);

  const allocation = page.locator(".activity-line", { hasText: local });
  // Med tangentbordet, eftersom rubriken är täckt för musen (KF-20).
  await allocation.getByText(/^Dela ut/).focus();
  await page.keyboard.press("Enter");
  await allocation.locator(`input[name="team_ids"][value="${world.a.teamId}"]`).check();
  await allocation.getByLabel("Aktiv i ringvyn").check();
  await allocation.getByRole("button", { name: "Spara utdelning" }).press("Enter");
  await expect.poll(async () => (await must(db.from("customer_lists").select("status").eq("id", list.id).single())).status).toBe("active");
  const seller = await as("a", "sales");
  await seller.goto("/app/lists");
  await expect(seller.getByText(local).first()).toBeVisible();

  await db.from("customer_list_members").update({ state: "completed" }).eq("id", (await members())[0].id).throwOnError();
  await page.goto("/app/platform/lists");
  await allocation.getByPlaceholder("Anledning till återkallelse").fill("Testet är klart");
  await allocation.getByRole("button", { name: "Återkalla obearbetade" }).click();
  await expectMessage(page, "3 obearbetade poster återkallades");
});

test("utdelningen av en lista går att öppna med musen", async ({ as }) => {
  knownIssue("KF-20");
  const page = await as("platform");
  const platformList = await must(db.from("platform_lists").insert({ name: unique("Täckt"), source_provider: "manual", status: "active", created_by: world.platformOwner.userId }).select("id").single());
  const list = await must(db.from("customer_lists").insert({ tenant_id: world.a.id, name: unique("Täckt") }).select("id,name").single());
  await db.from("platform_list_allocations").insert({ platform_list_id: platformList.id, tenant_id: world.a.id, target_list_id: list.id, name: list.name, exclusivity_mode: "exclusive", requested_count: 1, allocated_count: 0, status: "active" }).throwOnError();
  await page.goto("/app/platform/lists");
  await page.locator(".activity-line", { hasText: list.name }).getByText(/^Dela ut/).click({ timeout: 3_000 });
});

test("ett pausat företag når inga kunder och släpps in igen när det aktiveras", async ({ as, anonymous }) => {
  const platform = await as("platform");
  const owner = await anonymous();
  const company = await newCompany(platform, owner);
  const customers = owner.getByRole("heading", { name: "Kunder", exact: true });
  await owner.goto("/app/customers");
  await expect(customers).toBeVisible();
  await setStatus(platform, company.name, "suspended");
  // Webbläsaren kan visa ett eget fel här (KF-17); det som prövas är att inget syns.
  await owner.goto("/app/customers").catch(() => undefined);
  await expect(customers).toHaveCount(0);
  await setStatus(platform, company.name, "active");
  await owner.goto("/app/customers");
  await expect(customers).toBeVisible();
});

test("den som arbetar i ett pausat företag får veta varför det är stängt", async ({ as, anonymous }) => {
  knownIssue("KF-17");
  const platform = await as("platform");
  const owner = await anonymous();
  const company = await newCompany(platform, owner);
  await setStatus(platform, company.name, "suspended");
  await owner.goto("/app/customers");
  await expect(owner.getByText("Tenantkontot är pausat eller avslutat")).toBeVisible();
});

test("ett företags ägare kommer inte åt plattformen", async ({ as }) => {
  const owner = await as("a");
  for (const path of ["/app/platform", "/app/platform/lists"]) {
    await owner.goto(path);
    await expect(owner.getByRole("heading", { name: /Plattform|Listbank/ })).toHaveCount(0);
  }
  const client = await asUser(world.a.people.owner!);
  const { error } = await client.rpc("set_tenant_platform_status", { p_tenant_id: world.b.id, p_status: "suspended", p_reason: "Försök utifrån" });
  expect(error).toBeTruthy();
  expect((await must(db.from("tenants").select("status").eq("id", world.b.id).single())).status).not.toBe("suspended");
});
