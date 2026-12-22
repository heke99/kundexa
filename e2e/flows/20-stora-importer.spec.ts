// Två som importerar samtidigt, och filer med många rader. Provet har ett eget
// företag, så att kunderna inte hamnar i vägen för de andra proven.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { newCompany } from "../support/platform";
import { db, must, unique } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { expectError, expectMessage } from "../support/ui";

type Row = { company: string; phone: string; email: string; contact: string };

/** Samma kunder varje gång för samma nummerserie. */
const rows = (count: number, series: string): Row[] => Array.from({ length: count }, (_, index) => {
  const number = `${series}${String(index).padStart(5, "0")}`;
  return { company: `Bolag ${number}`, phone: `+46${number}`, email: `info@b${number}.test`, contact: `Kontakt ${number}` };
});
const csv = (list: Row[], city: string) =>
  ["Företagsnamn;Telefon;E-post;Ort;Kontaktperson", ...list.map((row) => [row.company, row.phone, row.email, city, row.contact].join(";"))].join("\n");

async function upload(page: Page, content: string) {
  await page.goto("/app/imports/new");
  await page.getByLabel("Importnamn").fill(unique("Stor"));
  await page.getByLabel("JSON, CSV eller XLSX").setInputFiles({ name: "kunder.csv", mimeType: "text/csv", buffer: Buffer.from(content) });
  await page.getByRole("button", { name: "Ladda upp och validera" }).click();
}
const commit = (page: Page) => page.getByRole("button", { name: "Godkänn och genomför import" }).click();

test("importer samtidigt, i stora filer och tillbaka igen", async ({ as, anonymous }) => {
  test.setTimeout(240_000);
  const first = await anonymous();
  const company = await newCompany(await as("platform"), first);
  const second = await first.context().newPage();
  const customers = (series: string) => must(db.from("customers").select("phone_e164,city,contact_people(full_name)").eq("tenant_id", company.id).is("deleted_at", null).like("phone_e164", `+46${series}%`));

  await test.step("två filer med samma nya kunder i samma ögonblick ger en kund var", async () => {
    const list = rows(60, "7011");
    for (const page of [first, second]) {
      await upload(page, csv(list, page === first ? "Lund" : "Malmö"));
      await expectMessage(page, "60 giltiga");
    }
    await Promise.all([commit(first), commit(second)]);
    await Promise.all([expectMessage(first, "Import klar"), expectMessage(second, "Import klar")]);
    const saved = await customers("7011");
    expect(saved).toHaveLength(60);
    expect(new Set(saved.map((row) => row.phone_e164)).size).toBe(60);
    expect(saved.every((row) => row.contact_people.length === 1)).toBe(true);
  });

  await test.step("samma kunder i omvänd ordning i samma ögonblick stoppar inte varandra", async () => {
    const list = rows(60, "7011");
    await upload(first, csv(list, "Ystad"));
    await expectMessage(first, "60 giltiga");
    await upload(second, csv([...list].reverse(), "Eslöv"));
    await expectMessage(second, "60 giltiga");
    await Promise.all([commit(first), commit(second)]);
    await Promise.all([expectMessage(first, "0 nya, 60 uppdaterade"), expectMessage(second, "0 nya, 60 uppdaterade")]);
    // Den som kom sist gäller, för alla kunder.
    expect(new Set((await customers("7011")).map((row) => row.city)).size).toBe(1);
  });

  await test.step("den som får vänta för länge får veta varför och kan försöka igen", async () => {
    await upload(first, csv(rows(3, "7044"), "Lund"));
    await expectMessage(first, "3 giltiga");
    // En annan import i företaget håller på i 25 sekunder; appen väntar i 20.
    const other = promisify(execFile)("docker", ["exec", "supabase_db_kundexa", "psql", "-U", "postgres", "-q", "-c", `begin; select pg_advisory_xact_lock(hashtextextended('${company.id}:customer-batch',0)); select pg_sleep(25); commit;`]);
    await first.waitForTimeout(1_000);
    await commit(first);
    await expect(first.locator(".form-error")).toContainText("En annan import eller utdelning pågår", { timeout: 40_000 });
    expect(await customers("7044")).toEqual([]);
    await other;
    await commit(first);
    await expectMessage(first, "Import klar: 3 nya");
  });

  await test.step("två tusen rader hinner klart, och går att ta tillbaka med kontaktpersonerna", async () => {
    await upload(first, csv(rows(2_000, "7022"), "Lund"));
    await expect(first.locator(".notice")).toContainText("2000 giltiga", { timeout: 60_000 });
    await commit(first);
    await expect(first.locator(".notice")).toContainText("Import klar: 2000 nya", { timeout: 60_000 });
    await first.getByRole("button", { name: "Säker rollback" }).click();
    await expect(first.locator(".notice")).toContainText("4000 ändringar återställdes och 0 hoppades över", { timeout: 60_000 });
    expect(await customers("7022")).toEqual([]);
    expect(await must(db.from("contact_people").select("id").eq("tenant_id", company.id).like("full_name", "Kontakt 7022%"))).toEqual([]);
  });

  await test.step("en fil över gränsen stoppas innan något sparas", async () => {
    await upload(first, csv(rows(5_001, "7033"), "Lund"));
    await expectError(first, /5001 poster och gränsen är 5000/);
    expect(await customers("7033")).toEqual([]);
  });
});
