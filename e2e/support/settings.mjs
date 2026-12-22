// Gemensamma inställningar för e2e-miljön. Allt här är lokala testvärden: ingen
// nyckel gäller mot en riktig tjänst, och `reroute-fetch.mjs` stoppar varje
// anrop som försöker lämna maskinen.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const workDir = path.join(repoRoot, ".tmp-e2e");
export const stackFile = path.join(workDir, "stack.json");

export const ports = { app: 3000, stub: 4010, edge: 4011 };
export const urls = {
  // Webbläsaren går till localhost. Länkar som lämnar systemet (avtalslänkar,
  // webhookadresser) byggs däremot på en publik https-adress, precis som i drift:
  // Kundexa vägrar en localhost-adress där, och den vägran ska vara påslagen.
  app: `http://localhost:${ports.app}`,
  publicApp: "https://app.kundexa.test",
  stub: `http://127.0.0.1:${ports.stub}`,
  edge: `http://127.0.0.1:${ports.edge}`,
};

export const secrets = {
  encryptionKey: Buffer.from("kundexa-e2e-encryption-key-32byt").toString("base64"),
  webhookPepper: "e2e-webhook-pepper-not-a-real-secret",
  cronSecret: "e2e-cron-secret-not-a-real-secret",
  sinchApplicationKey: "00000000-0000-4000-8000-00000000e2e0",
  sinchApplicationSecret: Buffer.from("e2e-sinch-secret").toString("base64"),
  smsServicePlanId: "e2e-service-plan",
};

export function readStack() {
  if (!existsSync(stackFile)) {
    throw new Error("Den lokala databasen är inte startad. Kör: npm run test:e2e:db");
  }
  return JSON.parse(readFileSync(stackFile, "utf8"));
}

/** Miljön för webbappen, både när den byggs och när den körs. */
export function appEnv(stack = readStack()) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: stack.apiUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: stack.anonKey,
    NEXT_PUBLIC_APP_URL: urls.publicApp,
    SUPABASE_SERVICE_ROLE_KEY: stack.serviceRoleKey,
    KUNDEXA_ENCRYPTION_KEY: secrets.encryptionKey,
    KUNDEXA_WEBHOOK_PEPPER: secrets.webhookPepper,
    ENFORCE_SMS_IP_ALLOWLIST: "false",
    CRON_SECRET: secrets.cronSecret,
    RESEND_API_KEY: "re_e2e_not_a_real_key",
    DEFAULT_EMAIL_FROM_NAME: "Kundexa",
    DEFAULT_EMAIL_FROM_ADDRESS: "avtal@kundexa.test",
    SINCH_APPLICATION_KEY: secrets.sinchApplicationKey,
    SINCH_APPLICATION_SECRET: secrets.sinchApplicationSecret,
    SINCH_RTC_ENVIRONMENT_HOST: "ocra.api.sinch.com",
    SINCH_PROJECT_ID: "e2e-project",
    SINCH_KEY_ID: "e2e-key-id",
    SINCH_KEY_SECRET: "e2e-key-secret",
    SMS_PROVIDER: "sinch",
    SMS_SERVICE_PLAN_ID: secrets.smsServicePlanId,
    SMS_API_TOKEN: "e2e-sms-token",
    SMS_REGION: "eu",
    TELEPHONY_PROVIDER: "sinch",
    IMPORT_SCANNER_URL: "https://virusskanner.test/scan",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

/** Miljön för bakgrundsjobben (Supabase Edge Functions). */
export function edgeEnv(stack = readStack()) {
  return {
    SUPABASE_URL: stack.apiUrl,
    SUPABASE_SERVICE_ROLE_KEY: stack.serviceRoleKey,
    CRON_SECRET: secrets.cronSecret,
    KUNDEXA_ENCRYPTION_KEY: secrets.encryptionKey,
    KUNDEXA_WEBHOOK_PEPPER: secrets.webhookPepper,
    RESEND_API_KEY: "re_e2e_not_a_real_key",
    DEFAULT_EMAIL_FROM_NAME: "Kundexa",
    DEFAULT_EMAIL_FROM_ADDRESS: "avtal@kundexa.test",
    SMS_PROVIDER: "sinch",
    SMS_SERVICE_PLAN_ID: secrets.smsServicePlanId,
    SMS_API_TOKEN: "e2e-sms-token",
    SMS_REGION: "eu",
    APP_URL: urls.publicApp,
  };
}
