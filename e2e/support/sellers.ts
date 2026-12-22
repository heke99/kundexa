// En egen säljare per test.
//
// En säljare har en enda telefon, så två tester som ringer med samma person
// stör varandra. Vägen via inbjudan är prövad i 01-registrering; här läggs
// personen upp direkt i databasen, med samma rader som en antagen inbjudan ger.
import { execFileSync } from "node:child_process";
import { db, unique } from "./services";
import { PASSWORD, signIn } from "./ui";
import { expect, type Browser, type Page } from "@playwright/test";
import { readWorld, type Person } from "./world";

/** Medlemskap och team måste skrivas i samma transaktion, annars nekar databasen. */
function sql(statement: string) {
  execFileSync("docker", ["exec", "-i", "supabase_db_kundexa", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q"], { input: statement, stdio: ["pipe", "ignore", "pipe"] });
}

export async function newSeller(company: "a" | "b"): Promise<Person> {
  const { id: tenantId, teamId } = readWorld()[company];
  const name = unique("Säljare");
  const email = `${name.split(" ")[1]}@saljare.test`;
  const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: name }, app_metadata: {} });
  if (error) throw error;
  const userId = data.user.id;
  sql(`begin;
    insert into public.tenant_memberships(tenant_id,user_id,role,status,joined_at,primary_team_id) values('${tenantId}','${userId}','sales','active',now(),'${teamId}');
    insert into public.team_members(tenant_id,team_id,user_id,role,is_primary) values('${tenantId}','${teamId}','${userId}','member',true);
    update public.profiles set full_name='${name}', active_tenant_id='${tenantId}' where id='${userId}';
    commit;`);
  return { email, name, userId, password: PASSWORD };
}

export async function signedInSeller(browser: Browser, company: "a" | "b"): Promise<{ page: Page; person: Person }> {
  const person = await newSeller(company);
  const page = await (await browser.newContext()).newPage();
  await signIn(page, person.email);
  await expect(page).toHaveURL(/\/app\/dialer/);
  return { page, person };
}
