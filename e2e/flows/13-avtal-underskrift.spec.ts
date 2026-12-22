// Ritad underskrift i företagets egen PDF, från mall till signerat avtal.
import { PDFDocument } from "pdf-lib";
import { contractRow, createDraft, customerWithCall } from "../support/contracts";
import { cron, cronUntil, db, localUrl, must, sentEmail, unique } from "../support/services";
import { documentText } from "../support/pdf";
import { expect, test, type Page } from "../support/test";
import { card, expectMessage } from "../support/ui";
import { world, type Person } from "../support/world";

test.describe.configure({ mode: "serial" });

let product: { id: string; name: string };

/** Ett drag med musen över underskriftsrutan. */
async function drawSignature(page: Page) {
  const canvas = page.getByRole("img", { name: "Rita din underskrift" });
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 150);
  await page.mouse.down();
  for (const [x, y] of [[90, 60], [120, 160], [160, 50], [200, 165], [260, 80], [320, 140], [400, 70]]) await page.mouse.move(box.x + x, box.y + y, { steps: 6 });
  await page.mouse.up();
}

async function sentForSigning(page: Page, person: Person) {
  const { customer, callId } = await customerWithCall(person);
  const id = await createDraft(page, { customerId: customer.id, callId, product: product.id });
  await page.getByRole("button", { name: "Lås och skicka för underskrift" }).click();
  await expectMessage(page, "Signeringsinbjudan har köats");
  const { contract_number: number } = await contractRow(id);
  await cronUntil("process-outbox", async () => (await must(db.from("email_messages").select("status").eq("contract_id", id))).some((row) => row.status === "sent"), "Inbjudan skickas");
  const mail = await sentEmail(number);
  const link = /https:\/\/app\.kundexa\.test\/sign\/[A-Za-z0-9_-]+/.exec(mail.html)?.[0];
  if (!link) throw new Error("Mejlet saknar signeringslänk");
  return { id, customer, mail, link: localUrl(link) };
}

test("avtalsansvarig laddar upp en PDF och placerar kundens namn och underskrift", async ({ as }) => {
  const owner = await as("a");
  const name = unique("Underskrift");
  await owner.goto("/app/products");
  const productForm = card(owner, "Ny produkt");
  await productForm.getByLabel("Namn", { exact: true }).fill(name);
  await productForm.getByLabel("Månadsavgift").fill("250");
  await productForm.getByRole("button", { name: "Skapa produkt och prisversion" }).click();
  await expectMessage(owner, `${name} är skapad`);
  product = { name, id: (await must(db.from("products").select("id").eq("tenant_id", world.a.id).eq("name", name).single())).id };

  const document = await PDFDocument.create();
  document.addPage([595, 842]).drawText("Avtal", { x: 60, y: 780, size: 20 });
  const form = card(owner, "Nytt avtal för en produkt");
  await form.getByLabel("Avtalstyp").fill("abonnemang");
  await form.getByLabel("Målgrupp").selectOption("BOTH");
  await form.getByLabel("Fullständiga villkor").fill("Avtalet gäller från {{today}} och löper tills vidare.");
  await form.getByLabel("Signering").selectOption("external_esign");
  await form.getByLabel("Ladda upp PDF-mall").setInputFiles({ name: "avtal.pdf", mimeType: "application/pdf", buffer: Buffer.from(await document.save()) });
  await form.getByRole("button", { name: "Lägg till fält" }).click();
  await form.getByRole("button", { name: "Lägg till fält" }).click();
  await form.getByLabel("Etikett").fill("Underskrift");
  await form.locator("label", { hasText: /^Typ / }).getByRole("combobox").selectOption("signature");
  await form.getByLabel("Överkant (%)").fill("60");
  await form.getByLabel("Höjd (%)").fill("10");
  await form.getByRole("button", { name: "Spara som utkast" }).click();
  await expectMessage(owner, "Sparat som utkast");
  await owner.goto("/app/products");
  await owner.getByRole("row", { name }).getByRole("link", { name: "Avtal väntar på godkännande" }).click();
  await owner.getByRole("button", { name: "Godkänn version 1" }).click();
  await expectMessage(owner, "Versionen är godkänd");
});

test("kunden läser avtalet, ritar sin underskrift och avtalet blir signerat", async ({ seller: { page, person }, anonymous }) => {
  const { id, customer, mail, link } = await sentForSigning(page, person);
  expect(mail.to).toEqual([customer.email]);
  expect(mail.attachments).toHaveLength(1);

  const visitor = await anonymous();
  await visitor.goto(link);
  await expect(visitor.getByLabel("Avtalets sida 1")).toBeVisible();
  const submit = visitor.getByRole("button", { name: "Skriv under avtalet" });
  await visitor.getByLabel("Ditt fullständiga namn").fill("Karin 😀");
  await visitor.getByRole("checkbox").check();
  await expect(submit, "utan ritad underskrift går det inte att skriva under").toBeDisabled();
  await drawSignature(visitor);
  await submit.click();
  await expect(visitor.getByText("Namnet innehåller ett tecken som inte kan skrivas i avtalet.")).toBeVisible();
  await visitor.getByLabel("Ditt fullständiga namn").fill("Łucja Åkesson");
  await submit.click();
  await expect(visitor.getByRole("heading", { name: "Tack, din underskrift är mottagen." })).toBeVisible({ timeout: 30_000 });

  await expect.poll(async () => (await contractRow(id)).status).toBe("signed");
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Avtalet är undertecknat" })).toBeVisible();

  // Den signerade kopian finns och skickas till kunden.
  const documents = await must(db.from("contract_documents").select("document_type,storage_path").eq("contract_id", id));
  expect(documents.length).toBeGreaterThanOrEqual(3);
  expect(await documentText(id, "signed_pdf")).toContain("Undertecknare: Łucja Åkesson");
  await cronUntil("process-outbox", async () => (await must(db.from("email_messages").select("status").eq("contract_id", id))).filter((row) => row.status === "sent").length >= 2, "Bekräftelsen skickas");
  await page.goto(`/app/contracts/${id}`);
  await expect(page.getByText("Signerad", { exact: false }).first()).toBeVisible();
});

test("säljaren avbryter signeringen: länken slutar gälla", async ({ seller: { page, person }, anonymous }) => {
  const { id, link } = await sentForSigning(page, person);
  await page.goto(`/app/contracts/${id}`);
  await page.getByRole("button", { name: "Avbryt signeringen" }).click();
  await expectMessage(page, "Signeringen har avbrutits");
  const visitor = await anonymous();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Signeringslänken är inte tillgänglig" })).toBeVisible();
  expect((await visitor.request.get(link.replace("/sign/", "/api/sign/"))).status()).toBe(410);
});

test("signeringen löper ut via bakgrundsjobbet", async ({ seller: { page, person }, anonymous }) => {
  const { id, link } = await sentForSigning(page, person);
  const envelope = await must(db.from("signing_envelopes").select("id,provider_evidence").eq("contract_id", id).single());
  await db.from("signing_envelopes").update({ provider_evidence: { ...envelope.provider_evidence, expires_at: new Date(Date.now() - 60_000).toISOString() }, updated_at: "2020-01-01T00:00:00Z" }).eq("id", envelope.id).throwOnError();
  expect((await cron("signing-reconcile")).status).toBe(200);
  await expect.poll(async () => (await must(db.from("signing_envelopes").select("status").eq("id", envelope.id).single())).status).toBe("expired");
  const visitor = await anonymous();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Signeringslänken är inte tillgänglig" })).toBeVisible();
});
