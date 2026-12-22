export type Stack = {
  apiUrl: string; dbUrl: string; mailUrl: string; anonKey: string; serviceRoleKey: string; migrations: string;
};
export const repoRoot: string;
export const workDir: string;
export const stackFile: string;
export const ports: { app: number; stub: number; edge: number };
export const urls: { app: string; publicApp: string; stub: string; edge: string };
export const secrets: {
  encryptionKey: string; webhookPepper: string; cronSecret: string;
  sinchApplicationKey: string; sinchApplicationSecret: string; smsServicePlanId: string;
};
export function readStack(): Stack;
export function appEnv(stack?: Stack): Record<string, string>;
export function edgeEnv(stack?: Stack): Record<string, string>;
