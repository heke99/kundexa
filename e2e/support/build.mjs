// Bygger webbappen mot den lokala databasen. Supabase-adressen bakas in i
// webbläsarkoden vid bygget, så ett bygge gjort för en annan miljö duger inte.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appEnv, repoRoot, workDir } from "./settings.mjs";

const built = spawnSync("npm", ["run", "build:next"], { cwd: repoRoot, stdio: "inherit", env: { ...process.env, ...appEnv() } });
if (built.status !== 0) process.exit(built.status ?? 1);
mkdirSync(workDir, { recursive: true });
writeFileSync(path.join(workDir, "build.json"), JSON.stringify({ apiUrl: appEnv().NEXT_PUBLIC_SUPABASE_URL, at: new Date().toISOString() }));
