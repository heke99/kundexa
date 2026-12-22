// Svaret på "fungerar allt?" i klartext, sist i varje körning.
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { knownIssues, type KnownIssue } from "./known-issues";
import { workDir } from "./settings.mjs";

const plain = (text = "") => text.replace(/\u001b\[[0-9;]*m/g, "");

/** Den rad i felet som säger mest: avvikelsen om det finns en, annars första raden. */
function reason(result: TestResult) {
  const lines = plain(result.error?.message).split("\n").map((line) => line.trim()).filter(Boolean);
  const difference = lines.filter((line) => /^\+\s+"/.test(line)).map((line) => line.replace(/^\+\s+/, ""));
  if (difference.length) return difference.join(" ").slice(0, 300);
  const element = lines.find((line) => /^(Locator:|- waiting for )/.test(line))?.replace(/^(Locator:|- waiting for )\s*/, "");
  return `${lines[0] ?? ""}${element ? ` → ${element}` : ""}`.slice(0, 300);
}

export default class SummaryReporter implements Reporter {
  private last = new Map<TestCase, TestResult>();

  onTestEnd(test: TestCase, result: TestResult) {
    this.last.set(test, result);
  }

  onEnd(result: FullResult) {
    const all = [...this.last];
    const issue = (test: TestCase) => test.annotations.find((note) => note.type === "fail")?.description?.split(":")[0] as KnownIssue | undefined;
    const name = (test: TestCase) => `${path.basename(test.location.file, ".spec.ts")} – ${test.title}`;
    const broken = all.filter(([test, run]) => run.status !== "skipped" && test.expectedStatus === "failed" && run.status === "failed");
    const working = all.filter(([test, run]) => run.status === "passed" && test.expectedStatus === "passed");
    const fixed = all.filter(([test, run]) => run.status === "passed" && test.expectedStatus === "failed");
    const failing = all.filter(([test, run]) => ["failed", "timedOut", "interrupted"].includes(run.status) && !broken.some(([other]) => other === test));
    const skipped = all.filter(([, run]) => run.status === "skipped");

    const lines = ["", "SAMMANFATTNING", `  Fungerar:           ${working.length} prov`, `  Kända fel:          ${broken.length} prov`, `  Nytt trasigt:       ${failing.length} prov`, `  Kända fel som löst: ${fixed.length} prov`, `  Ej körda:           ${skipped.length} prov`];
    const list = (title: string, rows: string[]) => { if (rows.length) lines.push("", title, ...rows); };
    list("Nytt trasigt:", failing.map(([test, run]) => `  ${name(test)}\n      ${reason(run)}`));
    list("Lösta – ta bort knownIssue(...) i testet:", fixed.map(([test]) => `  ${issue(test) ?? "?"}  ${name(test)}`));
    list("Kända fel, och vad provet såg:", broken.map(([test, run]) => { const id = issue(test); return `  ${id ?? "?"}  ${id ? knownIssues[id] : name(test)}\n      ${reason(run)}`; }).sort());
    list("Ej körda:", skipped.map(([test]) => `  ${name(test)}`));
    lines.push("", result.status !== "passed" ? "Resultat: något har ändrats sedan sist, se ovan."
      : broken.length ? "Resultat: inget nytt är trasigt, men de kända felen ovan återstår." : "Resultat: allt fungerar.", "");
    const text = lines.join("\n");
    process.stdout.write(`${text}\n`);
    writeFileSync(path.join(workDir, "sammanfattning.txt"), text);
  }
}
