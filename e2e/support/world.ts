// Det registreringsflödet skapar och de andra flödena återanvänder.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { workDir } from "./settings.mjs";

export const roles = ["owner", "admin", "team_lead", "sales", "sales2", "contract_manager", "quality", "backoffice", "finance", "viewer"] as const;
export type RoleKey = (typeof roles)[number];
export type Person = { email: string; name: string; userId: string; password: string };
export type Company = { id: string; name: string; teamId: string; secondTeamId: string; people: Partial<Record<RoleKey, Person>>; product?: { id: string; name: string } };
export type World = { run: string; platformOwner: Person; a: Company; b: Company };

const worldFile = path.join(workDir, "world.json");
const stateDir = path.join(workDir, "state");

/** Den inloggade webbläsarens kakor, en fil per person. */
export function stateFor(company: "a" | "b" | "platform", role: RoleKey | "owner" = "owner") {
  mkdirSync(stateDir, { recursive: true });
  return path.join(stateDir, `${company}-${role}.json`);
}

export function saveWorld(world: World) {
  mkdirSync(workDir, { recursive: true });
  writeFileSync(worldFile, JSON.stringify(world, null, 2));
}

export function readWorld(): World {
  if (!existsSync(worldFile)) throw new Error("Registreringsflödet har inte körts: .tmp-e2e/world.json saknas.");
  return JSON.parse(readFileSync(worldFile, "utf8")) as World;
}

/** Läses först när ett test använder den: filen finns inte när Playwright laddar flödena första gången. */
export const world: World = {
  get run() { return readWorld().run; },
  get platformOwner() { return readWorld().platformOwner; },
  get a() { return readWorld().a; },
  get b() { return readWorld().b; },
};
