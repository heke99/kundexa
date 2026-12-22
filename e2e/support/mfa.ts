// Engångskoder, som en autentiseringsapp gör dem.
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { workDir } from "./settings.mjs";

export function totp(secret: string, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, "").toUpperCase()].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[19] & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const file = (email: string) => path.join(workDir, "mfa", encodeURIComponent(email));

export function saveSecret(email: string, secret: string) {
  mkdirSync(path.dirname(file(email)), { recursive: true });
  writeFileSync(file(email), secret);
}

export const savedSecret = (email: string) => existsSync(file(email)) ? readFileSync(file(email), "utf8") : null;
