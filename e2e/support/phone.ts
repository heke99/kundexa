// Säljarens webbtelefon utan Sinch.
//
// Allt i Kundexa körs på riktigt; bara leverantörens bibliotek `sinch-rtc` byts
// mot en låtsastelefon i webbläsaren. Leverantörens egna besked (ICE, ACE, DiCE)
// skickar testet till den riktiga webhooken, signerade som Sinch signerar dem.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "./settings.mjs";
import { db, must, sinchEvent } from "./services";
import { expect, type Page } from "./test";

export type EndCause = "NoAnswer" | "Failure" | "HungUp" | "Canceled" | "Denied";
const END_CAUSES = ["None", "Timeout", "Denied", "NoAnswer", "Failure", "HungUp", "Canceled"];

type FakeCall = { id: string; to: string; muted: boolean; dtmf: string; ended: boolean };
type FakeWindow = Window & { e2ePhone: { calls: (FakeCall & { emit: (event: string) => void; end: (cause: number) => void })[]; userId: string; cli: string; token: string; started: boolean; failRegistration: boolean; registrationDelay: number; rejectCalls: boolean } };

/** Var webpack lade `sinch-rtc` i den byggda appen. */
function sinchModule() {
  const dir = path.join(repoRoot, ".next/static/chunks");
  const files = readdirSync(dir, { recursive: true }).map(String).filter((file) => file.endsWith(".js"));
  let moduleId: string | undefined;
  for (const file of files) {
    const match = /\{Sinch:\w+\}=await [^;]{0,120}?\.bind\(\w,(\d+)/.exec(readFileSync(path.join(dir, file), "utf8"));
    if (match) moduleId = match[1];
  }
  const chunk = files.find((file) => moduleId && new RegExp(`[,{]${moduleId}:`).test(readFileSync(path.join(dir, file), "utf8")));
  if (!moduleId || !chunk) throw new Error("Hittar inte sinch-rtc i det byggda programmet. Har importen i use-sinch-webphone.ts ändrats?");
  return { moduleId, chunk: path.basename(chunk), source: readFileSync(path.join(dir, chunk), "utf8") };
}

function installFakeSinch(options: { failRegistration: boolean; registrationDelay: number }) {
  const state = { calls: [] as unknown[], userId: "", cli: "", token: "", started: false, rejectCalls: false, ...options };
  (window as unknown as FakeWindow).e2ePhone = state as unknown as FakeWindow["e2ePhone"];
  class Call {
    id = crypto.randomUUID(); muted = false; dtmf = ""; ended = false; established = false;
    details: { endCause?: number } = {};
    listeners: Record<string, ((call: Call) => void) | undefined>[] = [];
    constructor(public to: string) {}
    addListener(listener: Call["listeners"][number]) { this.listeners.push(listener); }
    emit(event: string) { if (event === "onCallEstablished") this.established = true; for (const listener of this.listeners) listener[event]?.(this); }
    end(cause: number) { if (this.ended) return; this.ended = true; this.details.endCause = cause; this.emit("onCallEnded"); }
    hangup() { this.end(this.established ? 5 : 6); }
    mute() { this.muted = true; }
    unmute() { this.muted = false; }
    sendDtmf(digit: string) { this.dtmf += digit; }
  }
  type Listener = { onCredentialsRequired: (client: unknown, registration: unknown) => void; onClientStarted: (client: unknown) => void; onClientFailed: (client: unknown, error: unknown) => void };
  const listeners: Listener[] = [];
  const client = {
    addListener: (listener: Listener) => listeners.push(listener),
    callClient: {
      setAudioTrackConstraints: () => undefined,
      addListener: () => undefined, // Inkommande samtal till webbtelefonen; simuleras inte.
      callPhoneNumber: async (to: string) => {
        if (state.rejectCalls) throw new Error("Samtalet nekades av leverantören");
        const call = new Call(to);
        state.calls.push(call);
        return call;
      },
    },
    start: () => listeners.forEach((listener) => listener.onCredentialsRequired(client, {
      register: (token: string) => { state.token = token; setTimeout(() => {
        if (state.failRegistration) return listener.onClientFailed(client, new Error("Unable to create instance!"));
        listener.onClientStarted(client);
        state.started = true;
      }, state.registrationDelay); },
      registerFailed: () => listener.onClientFailed(client, new Error("registerFailed")),
    })),
  };
  const builder: Record<string, unknown> = { build: () => client };
  for (const name of ["applicationKey", "environmentHost", "fetchApi", "mediaStreamFactory"]) builder[name] = () => builder;
  builder.userId = (value: string) => { state.userId = value; return builder; };
  builder.callerIdentifier = (value: string) => { state.cli = value; return builder; };
  (window as unknown as { e2eSinch: unknown }).e2eSinch = { getSinchClientBuilder: () => builder };
}

export class Phone {
  private constructor(readonly page: Page) {}

  static async on(page: Page, options: { failRegistration?: boolean; registrationDelay?: number } = {}) {
    const { moduleId, chunk, source } = sinchModule();
    await page.addInitScript(installFakeSinch, { failRegistration: options.failRegistration ?? false, registrationDelay: options.registrationDelay ?? 0 });
    await page.route(`**/_next/static/chunks/**/${chunk}`, (route) => route.fulfill({
      contentType: "application/javascript; charset=utf-8",
      body: `${source}\n;self.webpackChunk_N_E.push([["e2e-sinch"],{${moduleId}:(e,t)=>{Object.defineProperty(t,"__esModule",{value:!0});t.Sinch=self.e2eSinch;}}]);`,
    }));
    return new Phone(page);
  }

  private state<T>(read: (phone: FakeWindow["e2ePhone"]) => T) {
    return this.page.evaluate(`(${read.toString()})(window.e2ePhone)`) as Promise<T>;
  }

  /** Telefonen är registrerad hos leverantören och går att ringa från. */
  ready = () => expect.poll(() => this.page.evaluate(() => (window as unknown as FakeWindow).e2ePhone?.started), { message: "Webbtelefonen registreras" }).toBe(true);
  userId = () => this.state((phone) => phone.userId);
  count = () => this.state((phone) => phone.calls.length);
  latest = () => this.state((phone) => { const { id, to, muted, dtmf, ended } = phone.calls.at(-1)!; return { id, to, muted, dtmf, ended }; });

  /** Väntar tills telefonen ringer upp nästa nummer och samtalet är kopplat till en rad i databasen. */
  async nextCall(after: number) {
    await expect.poll(this.count, { message: "Webbtelefonen ringer upp" }).toBeGreaterThan(after);
    const call = await this.latest();
    let row: { call_id: string; status: string; tenant_id: string; source_number_e164: string } | null = null;
    await expect.poll(async () => {
      row = (await db.from("dial_attempts").select("call_id,status,tenant_id,source_number_e164").eq("external_call_id", call.id).maybeSingle()).data;
      return Boolean(row);
    }, { message: "Samtalets id hos leverantören sparas" }).toBe(true);
    return { ...call, callId: row!.call_id, tenantId: row!.tenant_id, cli: row!.source_number_e164 };
  }

  emit = (event: "onCallRinging" | "onCallAnswered" | "onCallEstablished") =>
    this.page.evaluate((name) => (window as unknown as FakeWindow).e2ePhone.calls.at(-1)!.emit(name), event);

  end = (cause: EndCause) =>
    this.page.evaluate((code) => (window as unknown as FakeWindow).e2ePhone.calls.at(-1)!.end(code), END_CAUSES.indexOf(cause));

  /** Kunden svarar: både webbläsaren och leverantören säger det. */
  async answer(call: { id: string }) {
    await this.emit("onCallEstablished");
    expect((await providerAnswered(call.id)).body).toMatchObject({ action: { name: "continue" } });
  }
}

const at = (offsetSeconds = 0) => new Date(Date.now() + offsetSeconds * 1000).toISOString();

export const providerIncoming = (id: string, user: string, to: string) =>
  sinchEvent({ event: "ice", callid: id, timestamp: at(), version: 1, user, cli: "", to: { type: "number", endpoint: to }, domain: "pstn", originationType: "MXP" });

export const providerAnswered = (id: string) => sinchEvent({ event: "ace", callid: id, timestamp: at(), version: 1 });

export const providerEnded = (id: string, result: "ANSWERED" | "NOANSWER" | "BUSY" | "FAILED", duration = result === "ANSWERED" ? 42 : 0) =>
  sinchEvent({ event: "dice", callid: id, timestamp: at(), version: 1, reason: result === "ANSWERED" ? "CALLERHANGUP" : result === "FAILED" ? "GENERALERROR" : "TIMEOUT", result, duration, debit: { currencyId: "EUR", amount: 0.01 } });

export const callRow = (callId: string) =>
  must(db.from("calls").select("status,disposition,notes,duration_seconds,answered_at,ended_at,to_number,from_number,user_id,customer_id,tenant_id").eq("id", callId).single());

/**
 * Så länge väntar ett test på efterarbetet i ringlistan. Borde vara någon
 * sekund, men det första samtalet hittas först av reservkontrollen var 30:e
 * sekund (KF-08).
 */
export const AFTER_CALL_TIMEOUT = 40_000;

/** Ringer via API:t med användarens egen inloggning, som en ändrad klient skulle göra. */
export async function tryToCall(page: Page, customer: { id: string; phone: string }) {
  return page.evaluate(async (body) => {
    const response = await fetch("/api/v1/calls", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as { error?: string; message?: string } };
  }, { customerId: customer.id, targetPhone: customer.phone, clientRequestId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() });
}
