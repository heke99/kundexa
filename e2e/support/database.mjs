// Startar en egen lokal Supabase för testerna: `node e2e/support/database.mjs start|stop`.
//
// Mappen byggs om från `supabase/` varje gång, så testerna körs alltid mot
// repots migrationer. `E2E_MIGRATIONS_DIR` pekar i stället ut en annan
// uppsättning, till exempel en kopia av det schema produktionen faktiskt har.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { repoRoot, stackFile, workDir } from "./settings.mjs";

const SUPABASE_CLI = "supabase@2.109.1";
// Bara det flödena använder. Bakgrundsjobben körs av `edge-runner.mjs` i stället
// för av edge-runtime-containern, så att deras anrop utåt går att styra om.
const EXCLUDED = "studio,logflare,vector,imgproxy,postgres-meta,supavisor,edge-runtime";

function supabase(args, options = {}) {
  return spawnSync("npx", ["-y", SUPABASE_CLI, ...args, "--workdir", workDir], { encoding: "utf8", ...options });
}

function prepare() {
  const target = path.join(workDir, "supabase");
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(path.join(repoRoot, "supabase/templates"), path.join(target, "templates"), { recursive: true });
  const migrations = process.env.E2E_MIGRATIONS_DIR ?? path.join(repoRoot, "supabase/migrations");
  if (!existsSync(migrations)) throw new Error(`Migrationsmappen finns inte: ${migrations}`);
  cpSync(migrations, path.join(target, "migrations"), { recursive: true });
  // Produktionsprojektet skapades när Supabase gav API-rollerna rättigheter på
  // nya tabeller och funktioner automatiskt, och migrationerna räknar med det.
  // Nya projekt gör inte det längre, så här återskapas produktionens förval.
  writeFileSync(path.join(target, "migrations/00000000000000_e2e_production_default_privileges.sql"), `
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;
`);
  // Testerna loggar in och öppnar inbjudningar tätare än en människa gör, och
  // alla kommer från samma adress. Spärren mot det är Supabase egen och är
  // inte det som prövas här.
  //
  // `[auth.email] enable_signup = false` stänger av all inloggning med e-post,
  // inte bara registrering. Produktionen har den påslagen; registreringen är
  // stängd med `[auth] enable_signup = false`.
  //
  // Tvåstegsverifiering är av lokalt om den inte slås på, men på i produktionen.
  const config = readFileSync(path.join(repoRoot, "supabase/config.toml"), "utf8")
    .replace(/(\[auth\.email\]\nenable_signup = )false/, "$1true");
  writeFileSync(path.join(target, "config.toml"), `${config.trimEnd()}

[auth.rate_limit]
sign_in_sign_ups = 10000
token_verifications = 10000
token_refresh = 10000

[auth.mfa.totp]
enroll_enabled = true
verify_enabled = true
`);
  return migrations;
}

function writeStack(migrations) {
  const status = supabase(["status", "-o", "env"]);
  if (status.status !== 0) throw new Error(`supabase status misslyckades: ${status.stderr}`);
  const values = Object.fromEntries(status.stdout.split("\n").flatMap((line) => {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    return match ? [[match[1], match[2]]] : [];
  }));
  if (!values.API_URL || !values.ANON_KEY || !values.SERVICE_ROLE_KEY) throw new Error("supabase status saknar nycklar");
  writeFileSync(stackFile, `${JSON.stringify({
    apiUrl: values.API_URL,
    dbUrl: values.DB_URL,
    mailUrl: values.MAILPIT_URL ?? values.INBUCKET_URL,
    anonKey: values.ANON_KEY,
    serviceRoleKey: values.SERVICE_ROLE_KEY,
    migrations: path.relative(repoRoot, migrations),
  }, null, 2)}\n`);
}

const command = process.argv[2] ?? "start";
if (command === "start") {
  const migrations = prepare();
  const started = supabase(["start", "-x", EXCLUDED], { stdio: "inherit" });
  if (started.status !== 0) process.exit(started.status ?? 1);
  writeStack(migrations);
  console.log(`Lokal databas klar (migrationer: ${path.relative(repoRoot, migrations)}).`);
} else if (command === "stop") {
  // Utan säkerhetskopia: databasen är engångs och byggs om från migrationerna.
  const stopped = supabase(["stop", "--no-backup"], { stdio: "inherit" });
  rmSync(stackFile, { force: true });
  process.exit(stopped.status ?? 1);
} else {
  console.error("Användning: node e2e/support/database.mjs start|stop");
  process.exit(2);
}
