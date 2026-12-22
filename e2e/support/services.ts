// Det testerna ser bakom webbläsaren: databasen, posten, leverantörerna och
// bakgrundsjobben.
import { createDecipheriv, createHash, createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect } from "@playwright/test";
import { savedSecret, totp } from "./mfa";
import { readStack, secrets, urls } from "./settings.mjs";

const stack = readStack();
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };

/** Läser och förbereder testdata förbi RLS. Får aldrig ersätta ett flöde som ska prövas. */
export const db: SupabaseClient = createClient(stack.apiUrl, stack.serviceRoleKey, clientOptions);

/** En riktig användares egen databasuppkoppling, med RLS påslagen. */
export async function asUser(person: { email: string; password: string }): Promise<SupabaseClient> {
  const client = createClient(stack.apiUrl, stack.anonKey, clientOptions);
  const { error } = await client.auth.signInWithPassword({ email: person.email, password: person.password });
  if (error) throw error;
  const secret = savedSecret(person.email);
  if (secret) {
    const { data: factors, error: factorError } = await client.auth.mfa.listFactors();
    if (factorError) throw factorError;
    const { error: codeError } = await client.auth.mfa.challengeAndVerify({ factorId: factors.totp[0].id, code: totp(secret) });
    if (codeError) throw codeError;
  }
  return client;
}

/** En rad eller ett begripligt fel; ett tyst `null` hade gjort testet meningslöst. */
export async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  if (data === null || data === undefined) throw new Error("Databasen svarade utan data");
  return data;
}

// --- Post från Supabase Auth ------------------------------------------------

export async function mailTo(email: string, subject: string) {
  let found: { ID: string } | undefined;
  await expect.poll(async () => {
    const response = await fetch(`${stack.mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}" subject:"${subject}"`)}`);
    found = ((await response.json()) as { messages: { ID: string }[] }).messages[0];
    return Boolean(found);
  }, { message: `Mejl "${subject}" till ${email}`, timeout: 20_000 }).toBe(true);
  const message = await (await fetch(`${stack.mailUrl}/api/v1/message/${found!.ID}`)).json() as { HTML: string; Text: string };
  return message;
}

export function firstLink(html: string) {
  const href = /href="([^"]+)"/.exec(html)?.[1];
  if (!href) throw new Error("Mejlet saknar länk");
  return href.replaceAll("&amp;", "&");
}

// --- Leverantörerna ---------------------------------------------------------

export type ProviderRequest = {
  at: string; host: string; method: string; path: string; query: Record<string, string>;
  headers: Record<string, string>; body: Record<string, unknown> | null; raw: string; status: number; unexpected: boolean;
};

export async function providerRequests(filter: { host?: string; path?: string; contains?: string }): Promise<ProviderRequest[]> {
  const response = await fetch(`${urls.stub}/__requests?${new URLSearchParams(filter as Record<string, string>)}`);
  return await response.json() as ProviderRequest[];
}

export async function waitForProviderRequest(filter: { host?: string; path?: string; contains?: string }): Promise<ProviderRequest> {
  let rows: ProviderRequest[] = [];
  await expect.poll(async () => { rows = await providerRequests(filter); return rows.length; }, { message: `Anrop till leverantör ${JSON.stringify(filter)}` }).toBeGreaterThan(0);
  return rows.at(-1)!;
}

/** Bestämmer hur leverantören svarar på nästa matchande anrop. */
export async function nextProviderAnswer(rule: { host: string; path?: string; method?: string; contains?: string; status: number; body?: unknown; times?: number }) {
  await fetch(`${urls.stub}/__rules`, { method: "POST", body: JSON.stringify(rule) });
}

/** Mejl som Kundexa skickade via Resend. */
export async function sentEmail(contains: string) {
  const request = await waitForProviderRequest({ host: "api.resend.com", path: "/emails", contains });
  return request.body as { from: string; to: string[]; subject: string; html: string; text?: string; reply_to?: string; attachments?: { filename: string; content: string }[] };
}

/** Den publika adressen i mejl och SMS, öppnad på testmiljöns egen adress. */
export function localUrl(link: string) {
  return link.replaceAll("&amp;", "&").replace(urls.publicApp, urls.app);
}

// --- Bakgrundsjobben, startade som Vercel Cron startar dem ------------------

export type WorkerName = "automation-runner" | "data-worker" | "ingestion-worker" | "compliance-worker" | "parsehub-worker" | "maintenance-worker" | "process-outbox";

export async function cron(worker: WorkerName | "signing-reconcile") {
  const path = worker === "process-outbox" || worker === "signing-reconcile" ? `/api/cron/${worker}` : `/api/cron/edge-workers/${worker}`;
  const response = await fetch(`${urls.app}${path}`, { headers: { authorization: `Bearer ${secrets.cronSecret}` } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : {} };
}

/** Kör en arbetare tills villkoret är uppfyllt. Parallella tester delar kö. */
export async function cronUntil<T>(worker: WorkerName | "signing-reconcile", read: () => Promise<T | null | undefined | false>, message: string): Promise<T> {
  let value: T | null | undefined | false;
  await expect.poll(async () => { await cron(worker); value = await read(); return Boolean(value); }, { message, timeout: 45_000, intervals: [250, 500, 1000] }).toBe(true);
  return value as T;
}

// --- Sinch: signerade samtalshändelser --------------------------------------

export async function sinchEvent(payload: Record<string, unknown>, options: { secret?: string; timestamp?: string } = {}) {
  const body = JSON.stringify(payload);
  const path = "/api/webhooks/sinch";
  const contentType = "application/json; charset=utf-8";
  const timestamp = options.timestamp ?? new Date().toISOString();
  const toSign = ["POST", createHash("md5").update(body, "utf8").digest("base64"), contentType, `x-timestamp:${timestamp}`, path].join("\n");
  const signature = createHmac("sha256", Buffer.from(options.secret ?? secrets.sinchApplicationSecret, "base64")).update(toSign, "utf8").digest("base64");
  const response = await fetch(`${urls.app}${path}`, {
    method: "POST", body,
    headers: { "content-type": contentType, "x-timestamp": timestamp, authorization: `application ${secrets.sinchApplicationKey}:${signature}` },
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : {} };
}

// --- SMS-leverantören: leveranskvitton och svar från kunden ------------------

/** Webbhooken anropas på den adress Kundexa själv angav, precis som leverantören gör. */
async function postJson(url: string, payload: Record<string, unknown>) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
  await response.text();
  return response.status;
}

export type SmsBatch = { from: string; to: string[]; body: string; callback_url: string; client_reference: string };

/** SMS som Kundexa lämnade till leverantören. */
export async function sentSms(contains: string) {
  return (await waitForProviderRequest({ host: "sms.api.sinch.com", path: "/batches", contains })).body as SmsBatch;
}

export const smsReceipt = (sms: SmsBatch, status: "Delivered" | "Failed" | "Dispatched", url = localUrl(sms.callback_url)) =>
  postJson(url, { type: "recipient_delivery_report_sms", batch_id: `sms-${sms.client_reference}`, client_reference: sms.client_reference, status, code: status === "Failed" ? 401 : 0 });

/** Kunden svarar på ett SMS. Token är numrets egen, tagen ur kvittoadressen. */
export const smsReply = (sms: SmsBatch, body: string, options: { id?: string; token?: string; from?: string } = {}) => {
  const token = options.token ?? new URL(sms.callback_url).searchParams.get("token")!;
  return postJson(`${urls.app}/api/webhooks/sms/inbound?token=${encodeURIComponent(token)}`, {
    type: "mo_text", id: options.id ?? randomUUID(), from: (options.from ?? sms.to[0]).replace("+", ""), to: sms.from.replace("+", ""), body, received_at: new Date().toISOString(),
  });
};

// --- Resend: signerade leveranskvitton ---------------------------------------

function decrypt(payload: string) {
  const bytes = Buffer.from(payload, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", createHash("sha256").update(secrets.encryptionKey).digest(), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")) as Record<string, string>;
}

/** Skickar en händelse om ett mejl till den adress företaget registrerade hos Resend. */
export async function resendEvent(tenantId: string, type: string, emailId: string, options: { id?: string; secret?: string; timestamp?: number; data?: Record<string, unknown> } = {}) {
  const row = await must(db.from("tenant_integrations").select("credentials_ciphertext").eq("tenant_id", tenantId).eq("provider", "resend").single());
  const credentials = decrypt(row.credentials_ciphertext);
  const id = options.id ?? `msg_${randomUUID()}`;
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ type, created_at: new Date().toISOString(), data: { email_id: emailId, ...options.data } });
  const signature = createHmac("sha256", Buffer.from((options.secret ?? credentials.webhookSigningSecret).slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  const response = await fetch(`${urls.app}/api/webhooks/resend/${credentials.webhookPathToken}`, {
    method: "POST", body, headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` },
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

// --- Testdata ---------------------------------------------------------------

/** Ett svenskt mobilnummer i det intervall PTS reserverat för fiktiva nummer räcker inte till; dessa är slumpade men lämnar aldrig maskinen. */
export function randomPhone() {
  return `+4670${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
}

export const unique = (prefix: string) => `${prefix} ${randomUUID().slice(0, 8)}`;
