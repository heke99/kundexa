import { NextResponse } from "next/server";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAppContext } from "@/lib/auth";
import { assertPermission, can } from "@/lib/permissions";
import { canonicalImportMimeTypes, parseImportFile } from "@/lib/imports/file-parser";
import { normalizeImportedRow } from "@/lib/imports/normalize-row";
import { scanImportFile } from "@/lib/imports/malware-scan";
import { importFieldMappingSchema } from "@/lib/imports/import-profile";
import { bulkWorkError } from "@/lib/customers/bulk-error";
import { inferFieldMapping } from "@/lib/imports/field-mapping";

export const runtime = "nodejs";
const MAX_BYTES = 50 * 1024 * 1024;
export const maxDuration = 60;
// Så många kunder hinner databasen skriva inom API:ts längsta tid, med god marginal.
const MAX_ROWS = 5_000;

function jsonValue(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

/**
 * Skälet till att en uppladdning stoppades, på svenska. Tidigare fick
 * användaren bara ett referensnummer och fick fråga en administratör vad som
 * hänt, även när det var en tom fil.
 */
function uploadFailureMessage(code: string): string | null {
  if (code === "invalid_or_oversized_import_file") return "Filen är tom eller större än 50 MB.";
  if (code === "invalid_header_row") return "Rubrikraden måste vara mellan 1 och 100.";
  if (code === "import_file_contains_no_rows") return "Filen innehåller inga rader under rubrikraden.";
  if (code === "import_file_infected") return "Filen stoppades av virusskanningen och har inte sparats.";
  if (code === "import_file_scan_failed") return "Filen kunde inte skannas. Försök igen om en stund.";
  if (code === "target_list_not_found_or_forbidden") return "Du får inte importera till den valda listan.";
  if (code === "import_list_create_failed") return "Den nya ringlistan kunde inte skapas. Försök igen eller välj en befintlig lista.";
  if (code === "import_profile_not_found" || code === "import_profile_version_not_found") return "Importprofilen finns inte eller är inaktiv.";
  if (code.startsWith("unsupported_") || code.includes("file_type")) return "Filtypen stöds inte. Använd CSV, Excel eller JSON.";
  if (code === "xlsx_header_row_empty") return "Rubrikraden i Excelfilen är tom. Välj rätt rubrikrad.";
  if (code === "xlsx_contains_no_data_rows") return "Excelfilen innehåller inga rader under rubrikraden.";
  if (code.startsWith("xlsx_")) return "Excelfilen kunde inte läsas säkert. Spara om den som .xlsx eller CSV.";
  return null;
}

function redirectWith(request: Request, path: string, key: "message" | "error", value: string) {
  const url = new URL(path, request.url);
  url.searchParams.set(key, value);
  return NextResponse.redirect(url, 303);
}

export async function POST(request: Request) {
  let cleanupClient: Awaited<ReturnType<typeof createClient>> | null = null;
  let uploadedPath: string | null = null;
  let createdRunId: string | null = null;
  let failedTenantId: string | null = null;
  try {
    const ctx = await getAppContext();
    failedTenantId = ctx.tenantId;
    assertPermission(ctx.role, "imports.manage");
    const form = await request.formData();
    const file = form.get("file");
    const name = String(form.get("name") ?? "Filimport").trim();
    const profileId = String(form.get("profile_id") ?? "").trim() || null;
    const recordsPath = String(form.get("records_path") ?? "").trim() || null;
    const worksheetName = String(form.get("worksheet_name") ?? "").trim() || null;
    const headerRow = Number(form.get("header_row") ?? 1);
    const requestedTargetListId = String(form.get("target_list_id") ?? "").trim() || null;
    // Ny ringlista direkt i importen. Tidigare måste listan skapas i förväg på en
    // annan sida, och en import utan lista hamnade bara i kundregistret.
    const newListName = String(form.get("new_list_name") ?? "").trim().slice(0, 120) || null;
    if (newListName && !requestedTargetListId && !can(ctx.role, "lists.manage")) throw new Error("target_list_not_found_or_forbidden");
    const simulate = form.get("simulate") === "on";

    if (!(file instanceof File) || file.size <= 0 || file.size > MAX_BYTES) throw new Error("invalid_or_oversized_import_file");
    if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > 100) throw new Error("invalid_header_row");

    const supabase = await createClient();
    cleanupClient = supabase;
    // Importtabellerna är skrivskyddade för användare, så att ingen kan markera
    // en oskannad fil som ren. Servern skriver efter behörighetskontrollen ovan,
    // alltid i användarens egen tenant.
    const writer = createAdminClient();
    let profile: {
      id: string;
      source_provider: string;
      source_website: string | null;
      worksheet_name: string | null;
      header_row: number;
      records_path: string | null;
      target_list_id: string | null;
      automatic_commit: boolean;
      current_version: number;
    } | null = null;
    let profileVersion: { id: string; version: number; config: Json; field_mapping: Json } | null = null;

    if (profileId) {
      const { data, error } = await supabase.from("import_profiles").select("id,source_provider,source_website,worksheet_name,header_row,records_path,target_list_id,automatic_commit,current_version").eq("id", profileId).eq("active", true).single();
      if (error || !data) throw new Error(error?.message ?? "import_profile_not_found");
      profile = data;
      const versionResult = await supabase.from("import_profile_versions").select("id,version,config,field_mapping").eq("import_profile_id", profile.id).eq("version", profile.current_version).single();
      if (versionResult.error || !versionResult.data) throw new Error(versionResult.error?.message ?? "import_profile_version_not_found");
      profileVersion = versionResult.data;
    }

    let targetListId = requestedTargetListId ?? profile?.target_list_id ?? null;
    const createListForImport = Boolean(newListName && !targetListId);
    if (targetListId) {
      const mayManage = await supabase.rpc("can_manage_customer_list", { p_list_id: targetListId });
      if (mayManage.error || mayManage.data !== true) throw new Error("target_list_not_found_or_forbidden");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const scan = await scanImportFile(buffer, file.name, file.type);
    if (scan.status === "infected") throw new Error("import_file_infected");
    if (scan.status === "failed") throw new Error("import_file_scan_failed");

    const parserConfiguration = profileVersion?.id ?? [
      recordsPath ?? profile?.records_path ?? "root",
      worksheetName ?? profile?.worksheet_name ?? "first_sheet",
      profile?.header_row ?? headerRow,
    ].map((value) => encodeURIComponent(String(value))).join(":");
    let validationFingerprint = `file:${scan.sha256}:${parserConfiguration}:${targetListId ?? "crm"}`;
    let executionIdempotencyKey = simulate ? null : `commit:${validationFingerprint}`;
    let idempotencyKey = `${simulate ? "preview" : "commit"}:${validationFingerprint}`;
    // En ny lista är alltid ett nytt mål, så dubblettkontrollen gäller bara befintliga mål.
    if (!createListForImport) {
      const existing = await supabase.from("import_runs").select("id,status").eq("idempotency_key", idempotencyKey).not("status", "in", "(failed,rolled_back,cancelled)").maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      if (existing.data) return redirectWith(request, `/app/imports/${existing.data.id}`, "message", "Samma fil, profil och mål har redan behandlats. Befintlig import visas.");
    }

    const parsed = await parseImportFile(buffer, file.name, file.type, {
      recordsPath: recordsPath ?? profile?.records_path,
      worksheetName: worksheetName ?? profile?.worksheet_name,
      headerRow: profile?.header_row ?? headerRow,
      maxRows: MAX_ROWS,
    });
    if (!parsed.rows.length) throw new Error("import_file_contains_no_rows");
    if (parsed.truncated) {
      throw new Error(`import_row_limit_exceeded:${parsed.sourceRowCount}:${MAX_ROWS}`);
    }

    // Listan skapas först när filen är godkänd, så en trasig fil inte lämnar en
    // tom lista efter sig. Den skapas som utkast med listans vanliga standardvärden
    // och standardutfall; den aktiveras och delas med team på listsidan.
    if (createListForImport && newListName) {
      const created = await supabase.rpc("create_managed_customer_list", {
        p_name: newListName, p_description: `Skapad vid import: ${name}`, p_list_type: "import", p_team_id: null,
        p_dialing_mode: "manual", p_priority: 100, p_start_time: "09:00", p_end_time: "18:00", p_max_attempts: 7,
        p_retry_delay_minutes: 1440, p_auto_next_delay_seconds: 4, p_callback_policy: "both", p_allow_skip: true,
        p_allow_browse: false, p_script: "",
      });
      if (created.error || !created.data) throw new Error(created.error?.message.includes("permission") ? "target_list_not_found_or_forbidden" : "import_list_create_failed");
      targetListId = String(created.data);
      validationFingerprint = `file:${scan.sha256}:${parserConfiguration}:${targetListId}`;
      executionIdempotencyKey = simulate ? null : `commit:${validationFingerprint}`;
      idempotencyKey = `${simulate ? "preview" : "commit"}:${validationFingerprint}`;
    }

    const mapping = profileVersion
      ? importFieldMappingSchema.parse(profileVersion.field_mapping)
      : inferFieldMapping(parsed.rows[0]);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${ctx.tenantId}/${crypto.randomUUID()}-${safeName}`;
    const storedMimeType = canonicalImportMimeTypes[parsed.sourceType];
    const upload = await supabase.storage.from("imports").upload(path, buffer, { contentType: storedMimeType, upsert: false });
    if (upload.error) throw new Error(upload.error.message);
    uploadedPath = path;

    const { data: run, error } = await writer.from("import_runs").insert({
      tenant_id: ctx.tenantId,
      name,
      source_type: parsed.sourceType,
      source_file_path: path,
      status: "validating",
      uploaded_by: ctx.userId,
      total_rows: parsed.sourceRowCount,
      source_row_count: parsed.sourceRowCount,
      parsed_row_count: parsed.parsedRowCount,
      accepted_row_count: parsed.acceptedRowCount,
      rejected_row_count: parsed.rejectedRowCount,
      truncated: parsed.truncated,
      truncation_reason: parsed.truncationReason,
      simulation: simulate,
      file_mime_type: file.type || "application/octet-stream",
      file_size_bytes: file.size,
      scan_status: scan.status,
      scan_provider: scan.provider,
      scan_sha256: scan.sha256,
      scan_completed_at: new Date().toISOString(),
      file_sha256: scan.sha256,
      idempotency_key: idempotencyKey,
      validation_fingerprint: validationFingerprint,
      execution_idempotency_key: executionIdempotencyKey,
      import_profile_id: profile?.id ?? null,
      import_profile_version_id: profileVersion?.id ?? null,
      profile_version: profileVersion?.version ?? null,
      profile_snapshot: jsonValue({ profile, version: profileVersion?.version ?? null, config: profileVersion?.config ?? {}, mapping }),
      field_mapping: jsonValue(mapping),
      source_provider: profile?.source_provider ?? "file",
      source_website: profile?.source_website ?? null,
      worksheet_name: parsed.selectedWorksheet,
      header_row: parsed.headerRow,
      records_path: parsed.recordsPath,
      target_list_id: targetListId,
      validation_report: jsonValue({
        parser_errors: parsed.parserErrors,
        malware_scan: scan.details,
        columns: parsed.columns,
        worksheets: parsed.worksheets,
        source_row_count: parsed.sourceRowCount,
        parsed_row_count: parsed.parsedRowCount,
        truncated: parsed.truncated,
        truncation_reason: parsed.truncationReason,
      }),
    }).select("id").single();
    if (error || !run) throw new Error(error?.message ?? "import_run_create_failed");
    createdRunId = run.id;

    let valid = 0;
    let warnings = 0;
    let errors = 0;
    const rows = parsed.rows.map((row, index) => {
      const result = normalizeImportedRow(row, mapping);
      if (result.errors.length) errors += 1;
      else if (result.warnings.length) warnings += 1;
      else valid += 1;
      return {
        tenant_id: ctx.tenantId,
        import_run_id: run.id,
        row_number: index + (parsed.sourceType === "xlsx" || parsed.sourceType === "csv" ? parsed.headerRow + 1 : 1),
        raw_data: jsonValue(row),
        normalized_data: jsonValue(result.normalized),
        decision: result.errors.length ? "error" : result.warnings.length ? "warning" : "ready",
        row_status: result.errors.length ? "invalid" : result.warnings.length ? "warning" : "valid",
        error_code: result.errors[0] ?? null,
        errors: jsonValue(result.issues.filter((issue) => result.errors.includes(issue.code))),
        warning_codes: jsonValue(result.warnings),
        source_external_id: typeof result.normalized.source_external_id === "string" ? result.normalized.source_external_id : null,
      };
    });
    for (let index = 0; index < rows.length; index += 500) {
      const inserted = await writer.from("import_rows").insert(rows.slice(index, index + 500));
      if (inserted.error) throw new Error(inserted.error.message);
    }

    const finalStatus = errors === rows.length ? "mapping_required" : "preview_ready";
    const updated = await writer.from("import_runs").update({
      status: finalStatus,
      error_count: errors,
      warning_count: warnings + parsed.parserErrors.length,
      accepted_row_count: valid + warnings,
      rejected_row_count: errors,
      validation_report: jsonValue({
        valid_rows: valid,
        warning_rows: warnings,
        error_rows: errors,
        parser_errors: parsed.parserErrors,
        columns: parsed.columns,
        worksheets: parsed.worksheets,
        selected_worksheet: parsed.selectedWorksheet,
        records_path: parsed.recordsPath,
        malware_scan: { status: scan.status, provider: scan.provider, sha256: scan.sha256 },
        source_row_count: parsed.sourceRowCount,
        parsed_row_count: parsed.parsedRowCount,
        accepted_row_count: valid + warnings,
        rejected_row_count: errors,
        truncated: parsed.truncated,
        truncation_reason: parsed.truncationReason,
      }),
    }).eq("tenant_id", ctx.tenantId).eq("id", run.id);
    if (updated.error) throw new Error(updated.error.message);

    if (profile?.automatic_commit && !simulate && errors === 0 && ["owner", "admin"].includes(ctx.role)) {
      const committed = await supabase.rpc("process_import_run", { p_import_run_id: run.id });
      if (committed.error) {
        // Filen är granskad och ligger kvar, så den går att genomföra om en stund.
        const reason = bulkWorkError(committed.error);
        if (reason) return redirectWith(request, `/app/imports/${run.id}`, "error", reason);
        throw new Error(committed.error.message);
      }
      const outcome = committed.data as { failed?: boolean } | null;
      if (outcome?.failed) {
        return redirectWith(request, `/app/imports/${run.id}`, "error", "Importen validerades men kunde inte verkställas automatiskt. Orsaken står på importen.");
      }
    }
    return redirectWith(request, `/app/imports/${run.id}`, "message", `Importen validerades: ${valid} giltiga, ${warnings} varningar och ${errors} fel.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown_error";
    if (message.startsWith("import_row_limit_exceeded:")) {
      const [, sourceRows, limit] = message.split(":");
      return redirectWith(request, "/app/imports", "error", `Filen innehåller ${sourceRows} poster och gränsen är ${limit}. Importen stoppades utan att någon post kapades.`);
    }
    const known = uploadFailureMessage(message);
    const referenceId = crypto.randomUUID();
    console.error("Import failed", { referenceId, message, createdRunId });
    if (cleanupClient && createdRunId) {
      await createAdminClient().from("import_runs").update({
        status: "failed",
        completed_at: new Date().toISOString(),
        // Orsaken sparas på körningen, inte bara i serverloggen.
        validation_report: jsonValue({ failure_reference: referenceId, failure_reason: known ?? message }),
      }).eq("tenant_id", failedTenantId ?? "").eq("id", createdRunId);
    } else if (cleanupClient && uploadedPath) {
      // Användare har ingen raderingsrätt i importhinken, så användarens klient
      // tog tyst bort ingenting och filen blev liggande (FAILURE-0129).
      const removed = await createAdminClient().storage.from("imports").remove([uploadedPath]);
      if (removed.error) console.error("Import upload cleanup failed", { referenceId, uploadedPath, error: removed.error.message });
    }
    return redirectWith(request, "/app/imports", "error", known ?? `Importen kunde inte behandlas. Referens: ${referenceId}`);
  }
}
