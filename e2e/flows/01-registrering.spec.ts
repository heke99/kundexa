// Registrering, inbjudan och inloggning. Körs först: företagen och användarna
// som skapas här används av alla andra flöden.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appEnv, repoRoot } from "../support/settings.mjs";
import { asUser, db, firstLink, mailTo, must } from "../support/services";
import { knownIssue } from "../support/known-issues";
import { expect, test, type Page } from "../support/test";
import { acceptInvitation, card, expectError, expectMessage, PASSWORD, signIn } from "../support/ui";
import { saveWorld, stateFor, type Company, type RoleKey, type World } from "../support/world";

test.describe.configure({ mode: "serial" });

const run = randomUUID().slice(0, 8);
const emailFor = (company: string, role: string) => `${role.replaceAll("_", "-")}.${company}.${run}@e2e.test`;
const emptyCompany = (name: string): Company => ({ id: "", name, teamId: "", secondTeamId: "", people: {} });
const world: World = {
  run,
  platformOwner: { email: `plattform.${run}@e2e.test`, name: "Petra Plattform", userId: "", password: PASSWORD },
  a: emptyCompany(`Alfa Sälj ${run}`),
  b: emptyCompany(`Beta Sälj ${run}`),
};

async function userIdFor(email: string) {
  const { data } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const user = data.users.find((entry) => entry.email === email);
  if (!user) throw new Error(`Auth-användaren ${email} saknas`);
  return user.id;
}

async function rememberSignedIn(page: Page, key: "a" | "b", role: RoleKey, name: string) {
  const email = emailFor(key, role);
  world[key].people[role] = { email, name, userId: await userIdFor(email), password: PASSWORD };
  await page.context().storageState({ path: stateFor(key, role) });
}

async function createCompany(page: Page, key: "a" | "b", organizationNumber: string) {
  await page.goto("/app/platform");
  const form = card(page, /Skapa tenant och ägare|Ny tenant|Skapa tenant/);
  await form.getByLabel("Visningsnamn").fill(world[key].name);
  await form.getByLabel("Juridiskt namn").fill(`${world[key].name} AB`);
  await form.getByLabel("Organisationsnummer").fill(organizationNumber);
  await form.getByLabel("Ägarens förnamn").fill("Olga");
  await form.getByLabel("Ägarens efternamn").fill(`Ägare ${key.toUpperCase()}`);
  await form.getByLabel("Tenantägarens e-post").fill(emailFor(key, "owner"));
  await form.getByRole("button", { name: "Skapa tenant och ägare" }).click();
  await expectMessage(page, "Tenant och ägare skapades");
}

async function createTeam(page: Page, name: string) {
  await page.goto("/app/teams");
  const form = card(page, "Nytt team");
  await form.getByLabel("Teamnamn").fill(name);
  await form.getByRole("button", { name: "Skapa team" }).click();
  await expectMessage(page, "Teamet skapades");
}

async function inviteUser(page: Page, key: "a" | "b", role: RoleKey, dbRole: string, firstName: string, team?: string) {
  await page.goto("/app/users");
  const form = card(page, "Skapa användare");
  await form.getByLabel("Förnamn").fill(firstName);
  await form.getByLabel("Efternamn").fill("Testsson");
  await form.getByLabel("E-post").fill(emailFor(key, role));
  await form.getByLabel("Roll").selectOption(dbRole);
  if (team) await form.getByLabel("Primärt team").selectOption({ label: team });
  await form.getByRole("button", { name: "Skapa användare" }).click();
  await expectMessage(page, "Användaren skapades");
}

test("utloggade och självregistrering släpps inte in", async ({ page }) => {
  await page.goto("/app/customers");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fcustomers/);
  await page.goto("/register");
  await expect(page).toHaveURL(/\/login/);
  // Bara den del av texten som saknar åäö: sidan skickar meddelandet okodat i
  // Location-huvudet. Vercel skriver det som UTF-8, `next start` som latin-1.
  await expectMessage(page, "Publik registrering");
  await signIn(page, `finns.inte.${run}@e2e.test`, "Fel-Losenord-123!");
  await expectError(page, "Inloggningen misslyckades");
});

test("plattformsägaren skapas med repots kommando och kan logga in", async ({ page }) => {
  const { data, error } = await db.auth.admin.createUser({ email: world.platformOwner.email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  world.platformOwner.userId = data.user.id;
  execFileSync("node", ["scripts/bootstrap-platform-owner.mjs", `--email=${world.platformOwner.email}`], { cwd: repoRoot, env: { ...process.env, ...appEnv() } });

  await signIn(page, world.platformOwner.email);
  await expect(page).toHaveURL(/\/app\/platform/);
  // Omladdningen går runt KF-01, som har ett eget test nedan.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Plattformsadministration" })).toBeVisible();
  await page.context().storageState({ path: stateFor("platform") });
});

test("plattformsägaren ser plattformssidan direkt efter inloggning", async ({ page }) => {
  knownIssue("KF-01");
  await signIn(page, world.platformOwner.email);
  await expect(page).toHaveURL(/\/app\/platform/);
  await expect(page.getByRole("heading", { name: "Plattformsadministration" })).toBeVisible({ timeout: 5_000 });
});

test.describe("företaget och dess ägare", () => {
  test("plattformsägaren skapar två företag", async ({ as, anonymous }) => {
    const page = await as("platform");
    await createCompany(page, "a", "556677-8899");
    await createCompany(page, "b", "559012-3453");
    for (const key of ["a", "b"] as const) {
      const tenant = await must(db.from("tenants").select("id,status,onboarding_status").eq("name", world[key].name).single());
      world[key].id = tenant.id as string;
    }
  });

  test("ägaren öppnar inbjudan, får svagt lösenord avvisat och aktiverar kontot", async ({ as, anonymous }) => {
    const page = await anonymous();
    const email = emailFor("a", "owner");
    const link = firstLink((await mailTo(email, "Du är inbjuden till Kundexa")).HTML);
    await page.goto(link);
    await expect(page).toHaveURL(/\/change-password/);

    // Webbläsarens egen kontroll stoppar korta lösenord; ett långt men svagt når servern.
    await page.getByLabel("Nytt lösenord", { exact: true }).fill("bara-sma-bokstaver");
    await page.getByLabel("Bekräfta nytt lösenord").fill("bara-sma-bokstaver");
    await page.getByRole("button", { name: "Aktivera konto" }).click();
    await expectError(page, "uppfyller inte säkerhetskraven");

    await page.getByLabel("Nytt lösenord", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Bekräfta nytt lösenord").fill(`${PASSWORD}x`);
    await page.getByRole("button", { name: "Aktivera konto" }).click();
    await expectError(page, "matchar inte");

    // Innan lösenordet är valt får kontot inte nå något i företaget.
    await page.goto("/app/customers");
    await expect(page).toHaveURL(/\/change-password/);

    await page.getByLabel("Nytt lösenord", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Bekräfta nytt lösenord").fill(PASSWORD);
    await page.getByRole("button", { name: "Aktivera konto" }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator(".tenant-chip")).toContainText(world.a.name);
    await rememberSignedIn(page, "a", "owner", "Olga Ägare A");

    const tenant = await must(db.from("tenants").select("status,onboarding_status").eq("id", world.a.id).single());
    expect(tenant).toMatchObject({ status: "trial", onboarding_status: "active" });

    // Länken gäller en gång.
    const second = await anonymous();
    await second.goto(link);
    await expect(second).toHaveURL(/\/login\?error=/);
  });

  test("det andra företagets ägare aktiverar sitt konto", async ({ as, anonymous }) => {
    const page = await anonymous();
    await acceptInvitation(page, emailFor("b", "owner"));
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.locator(".tenant-chip")).toContainText(world.b.name);
    await rememberSignedIn(page, "b", "owner", "Olga Ägare B");
  });
});

test.describe("team och användare", () => {
  test("ägaren skapar team", async ({ as, anonymous }) => {
    const page = await as("a");
    await createTeam(page, "Säljteam Nord");
    await createTeam(page, "Säljteam Syd");
    const other = await as("b");
    await createTeam(other, "Säljteam Beta");
    const teams = await must(db.from("teams").select("id,name,tenant_id").in("tenant_id", [world.a.id, world.b.id]));
    const find = (tenant: string, name: string) => teams.find((team) => team.tenant_id === tenant && team.name === name)!.id as string;
    world.a.teamId = find(world.a.id, "Säljteam Nord");
    world.a.secondTeamId = find(world.a.id, "Säljteam Syd");
    world.b.teamId = find(world.b.id, "Säljteam Beta");
  });

  const invited: [RoleKey, string, string, string?][] = [
    ["admin", "admin", "Adam"],
    ["team_lead", "team_lead", "Tea", "Säljteam Nord"],
    ["sales", "sales", "Sara", "Säljteam Nord"],
    ["contract_manager", "contract_manager", "Conny"],
    ["quality", "quality", "Kvalle"],
    ["backoffice", "backoffice", "Bosse"],
    ["finance", "finance", "Fia"],
    ["viewer", "viewer", "Vera"],
  ];
  for (const [role, dbRole, firstName, team] of invited) {
    test(`ägaren bjuder in rollen ${dbRole}, som aktiverar sitt konto`, async ({ as, anonymous }) => {
      const page = await as("a");
      await inviteUser(page, "a", role, dbRole, firstName, team);
      const person = await anonymous();
      await acceptInvitation(person, emailFor("a", role));
      // Säljare landar direkt i dialern, övriga på översikten.
      await expect(person).toHaveURL(role === "sales" ? /\/app\/dialer$/ : /\/app$/);
      await expect(person.locator(".tenant-chip")).toContainText(world.a.name);
      await rememberSignedIn(person, "a", role, `${firstName} Testsson`);
      const membership = await must(db.from("tenant_memberships").select("role,status,primary_team_id").eq("tenant_id", world.a.id).eq("user_id", world.a.people[role]!.userId).single());
      expect(membership).toMatchObject({ role: dbRole, status: "active", primary_team_id: team ? world.a.teamId : null });
    });
  }

  test("den som bjuds in som teamledare leder teamet", async () => {
    const row = await must(db.from("team_members").select("role").eq("team_id", world.a.teamId).eq("user_id", world.a.people.team_lead!.userId).single());
    // Rollen teamledare ska räcka: den som bjuds in som teamledare för ett team leder det.
    expect(row.role).toBe("manager");
  });

  test("teamledaren får bjuda in en säljare men ingen annan roll", async ({ as, anonymous }) => {
    const page = await as("a", "team_lead");
    await page.goto("/app/users");
    const form = card(page, "Skapa användare");
    await expect(form.getByLabel("Roll").locator("option")).toHaveText(["Säljare"]);
    await inviteUser(page, "a", "sales2", "sales", "Stina", "Säljteam Nord");
    const person = await anonymous();
    await acceptInvitation(person, emailFor("a", "sales2"));
    await expect(person).toHaveURL(/\/app\/dialer$/);
    await rememberSignedIn(person, "a", "sales2", "Stina Testsson");
  });

  test("det andra företaget får en säljare", async ({ as, anonymous }) => {
    const page = await as("b");
    await inviteUser(page, "b", "sales", "sales", "Bea", "Säljteam Beta");
    const person = await anonymous();
    await acceptInvitation(person, emailFor("b", "sales"));
    await expect(person).toHaveURL(/\/app\/dialer$/);
    await rememberSignedIn(person, "b", "sales", "Bea Testsson");
  });

  test("samma e-post går inte att bjuda in två gånger", async ({ as, anonymous }) => {
    const page = await as("a");
    await page.goto("/app/users");
    const form = card(page, "Skapa användare");
    await form.getByLabel("Förnamn").fill("Sara");
    await form.getByLabel("Efternamn").fill("Igen");
    await form.getByLabel("E-post").fill(emailFor("a", "sales"));
    await form.getByLabel("Primärt team").selectOption({ label: "Säljteam Nord" });
    await form.getByRole("button", { name: "Skapa användare" }).click();
    await expect(page.locator(".form-error")).toBeVisible();
    const memberships = await must(db.from("tenant_memberships").select("user_id").eq("tenant_id", world.a.id).eq("user_id", world.a.people.sales!.userId));
    expect(memberships).toHaveLength(1);
  });
});

test("användarna ser bara det egna företaget", async () => {
  const seller = await asUser(world.a.people.sales!);
  const { data: tenants } = await seller.from("tenants").select("id");
  expect(tenants?.map((tenant) => tenant.id)).toEqual([world.a.id]);
  const { data: foreignMembers } = await seller.from("tenant_memberships").select("user_id").eq("tenant_id", world.b.id);
  expect(foreignMembers).toEqual([]);
  // Att själv byta till det andra företaget ska nekas av databasen.
  const { error } = await seller.rpc("switch_active_tenant", { p_tenant_id: world.b.id });
  expect(error).not.toBeNull();
});

test("inloggning, utloggning och pausad användare", async ({ as, anonymous }) => {
  const page = await anonymous();
  const email = emailFor("a", "viewer");
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app$/);
  await page.getByRole("button", { name: "Logga ut" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);

  const owner = await as("a");
  const setStatus = async (status: string) => {
    await owner.goto("/app/users");
    const form = owner.locator("form", { has: owner.locator(`input[name=user_id][value="${world.a.people.viewer!.userId}"]`) });
    await form.getByLabel("Status").selectOption(status);
    await form.getByRole("button", { name: "Uppdatera medlem" }).click();
    await expectMessage(owner, "uppdaterades");
  };
  await setStatus("suspended");
  await signIn(page, email);
  // Ingen väg in i företaget: vänterummet, inte arbetsytan.
  await expect(page).not.toHaveURL(/\/app$/);
  const suspended = await asUser(world.a.people.viewer!);
  const { data: customers } = await suspended.from("tenants").select("id");
  expect(customers).toEqual([]);

  await setStatus("active");
  const again = await anonymous();
  await signIn(again, email);
  await expect(again).toHaveURL(/\/app$/);
  await again.context().storageState({ path: stateFor("a", "viewer") });
});

test.afterAll(() => {
  if (world.b.people.sales) saveWorld(world);
});
