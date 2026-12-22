import { visible } from "../support/forms";
import { asUser, db, must, randomPhone, unique } from "../support/services";
import { expect, test, type Page } from "../support/test";
import { expectError, expectMessage } from "../support/ui";
import { readWorld } from "../support/world";

const world = readWorld();
test.describe.configure({ mode: "serial" });

async function upload(page: Page, input: { name: string; file: string; content: string; mimeType?: string; newList?: string }) {
  await page.goto("/app/imports/new");
  await page.getByLabel("Importnamn").fill(input.name);
  if (input.newList) await page.getByLabel("Ny ringlista (valfritt)").fill(input.newList);
  await page.getByLabel("JSON, CSV eller XLSX").setInputFiles({ name: input.file, mimeType: input.mimeType ?? "text/csv", buffer: Buffer.from(input.content) });
  await page.getByRole("button", { name: "Ladda upp och validera" }).click();
}

const names = [unique("Import Ett"), unique("Import Två")];
const phones = [randomPhone(), randomPhone()];
const csv = `Företagsnamn;Telefon;E-post;Ort\n${names[0]};${phones[0].replace("+46", "0")};ett@import.test;Malmö\n${names[1]};${phones[1].replace("+46", "0")};tva@import.test;Lund\n`;
const listName = unique("Importlista");
let runId: string;

test("en CSV-fil granskas innan något sparas", async ({ as }) => {
  const page = await as("a", "admin");
  await upload(page, { name: unique("CSV"), file: "kunder.csv", content: csv, newList: listName });
  await expectMessage(page, "2 giltiga, 0 varningar och 0 fel");
  runId = page.url().match(/imports\/([0-9a-f-]{36})/)![1];
  expect(await must(db.from("customers").select("id").in("display_name", names))).toEqual([]);
});

test("importen skapar kunderna och fyller den nya listan", async ({ as }) => {
  const page = await as("a", "admin");
  await page.goto(`/app/imports/${runId}`);
  await page.getByRole("button", { name: "Godkänn och genomför import" }).click();
  await expectMessage(page, "Import klar: 2 nya");
  const customers = await must(db.from("customers").select("id,display_name,phone_e164,city,tenant_id").in("display_name", names));
  expect(customers.map((row) => [row.display_name, row.phone_e164, row.city, row.tenant_id]).sort()).toEqual([[names[0], phones[0], "Malmö", world.a.id], [names[1], phones[1], "Lund", world.a.id]].sort());
  const list = await must(db.from("customer_lists").select("id,status").eq("name", listName).single());
  expect(await must(db.from("customer_list_members").select("customer_id").eq("list_id", list.id))).toHaveLength(2);
});

test("samma telefonnummer i en ny fil varnar och uppdaterar i stället för att dubblera", async ({ as }) => {
  const page = await as("a", "admin");
  await upload(page, { name: unique("Dubblett"), file: "igen.csv", content: `Företagsnamn;Telefon;Ort\n${names[0]};${phones[0]};Helsingborg\n` });
  await expect(page.getByRole("heading", { name: "Nummer som redan finns" })).toBeVisible();
  await page.getByRole("button", { name: "Godkänn och genomför import" }).click();
  await expectMessage(page, "0 nya");
  expect(await must(db.from("customers").select("id").eq("phone_e164", phones[0]))).toHaveLength(1);
});

test("importen går att ångra", async ({ as }) => {
  const page = await as("a", "admin");
  const name = unique("Ångras");
  await upload(page, { name: unique("Ångra"), file: "angra.csv", content: `Företagsnamn;Telefon\n${name};${randomPhone()}\n` });
  await page.getByRole("button", { name: "Godkänn och genomför import" }).click();
  await expectMessage(page, "Import klar: 1 nya");
  await page.getByRole("button", { name: "Säker rollback" }).click();
  await expectMessage(page, "1 ändringar återställdes");
  const rows = await must(db.from("customers").select("deleted_at").eq("display_name", name));
  expect(rows.filter((row) => row.deleted_at === null)).toEqual([]);
});

test("JSON-filer fungerar", async ({ as }) => {
  const page = await as("a", "team_lead");
  await upload(page, { name: unique("JSON"), file: "kunder.json", mimeType: "application/json", content: JSON.stringify([{ company_name: unique("Json AB"), phone: randomPhone(), city: "Ystad" }]) });
  await expectMessage(page, "1 giltiga");
});

test("rader med fel nummer visas som fel och tomma filer får ett begripligt besked", async ({ as }) => {
  const page = await as("a", "admin");
  await upload(page, { name: unique("Fel"), file: "fel.csv", content: `Företagsnamn;Telefon\n${unique("Felaktig")};12\n${unique("Riktig")};${randomPhone()}\n` });
  await expectMessage(page, /1 giltiga, (1 varningar och 0 fel|0 varningar och 1 fel)/);
  await upload(page, { name: unique("Tom"), file: "tom.csv", content: "Företagsnamn;Telefon\n" });
  await expectError(page, "inga rader");
});

test("en fil med virus stoppas och sparas inte", async ({ as }) => {
  const page = await as("a", "admin");
  const name = unique("Smittad");
  await upload(page, { name, file: "virus.csv", content: `Företagsnamn;Telefon\n${name};${randomPhone()}\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*;1\n` });
  await expectError(page, "virusskanningen");
  expect(await must(db.from("import_runs").select("id").eq("name", name))).toEqual([]);
});

test("säljaren kommer inte åt importen och ett annat företag ser den inte", async ({ as }) => {
  const page = await as("a", "sales");
  await page.goto("/app/imports/new");
  await expect(page.getByRole("button", { name: "Ladda upp och validera" })).toHaveCount(0);
  expect(await visible(await asUser(world.b.people.owner!), "import_runs", runId)).toBe(false);
});
