import { createServerFn } from "@tanstack/react-start";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const ALLOWED_TABLES = [
  "defect_state_mapping",
  "vat_capabilities",
  "vat_mapping_attributes",
  "vat_implementation_feasibility",
  "decision_variable_mapping",
  "part_input_data",
  "vat_process_input",
  "strategy_utility_assumptions",
  "scenario_results_baseline",
] as const;

type AllowedTable = (typeof ALLOWED_TABLES)[number];

const NUMERIC_COLUMNS: Record<string, true> = {
  mass_m_kg: true,
  new_replacement_mass_kg: true,
  baseline_virgin_feedstock_kg: true,
  recycling_recovery_rate: true,
  unrecoverable_eol_fraction: true,
  new_subpart_replacement_cost: true,
  virgin_material_input_factor_of_m: true,
  fixed_material_input_kg: true,
  process_waste_factor_of_m: true,
  fixed_process_waste_kg: true,
  vat_process_cost: true,
  utility_factor_x: true,
  mci_delta: true,
};

function coerceRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const key = k.trim();
    if (!key || key === "id" || key === "created_at") continue;
    let val: unknown = typeof v === "string" ? v.trim() : v;
    if (val === "" || val === undefined) val = null;
    if (val !== null && NUMERIC_COLUMNS[key]) {
      const n = Number(val);
      val = Number.isFinite(n) ? n : null;
    }
    out[key] = val;
  }
  return out;
}

export const importCsv = createServerFn({ method: "POST" })
  .inputValidator(
    (input: { table: string; rows: Record<string, unknown>[]; replace?: boolean }) => {
      if (!ALLOWED_TABLES.includes(input.table as AllowedTable)) {
        throw new Error(`Table '${input.table}' is not importable.`);
      }
      if (!Array.isArray(input.rows) || input.rows.length === 0) {
        throw new Error("No rows to import.");
      }
      if (input.rows.length > 5000) {
        throw new Error("Max 5000 rows per import.");
      }
      return input as { table: AllowedTable; rows: Record<string, unknown>[]; replace?: boolean };
    },
  )
  .handler(async ({ data }) => {
    const cleaned = data.rows.map(coerceRow);

    if (data.replace) {
      const { error: delErr } = await supabaseAdmin
        .from(data.table)
        .delete()
        .not("id", "is", null);
      if (delErr) throw new Error(`Clear failed: ${delErr.message}`);
    }

    const { error } = await supabaseAdmin.from(data.table).insert(cleaned as never);
    if (error) throw new Error(error.message);
    return { inserted: cleaned.length };
  });

export const getTableCounts = createServerFn({ method: "GET" }).handler(async () => {
  const counts: Record<string, number> = {};
  await Promise.all(
    ALLOWED_TABLES.map(async (t) => {
      const { count, error } = await supabaseAdmin
        .from(t)
        .select("*", { count: "exact", head: true });
      counts[t] = error ? -1 : (count ?? 0);
    }),
  );
  return counts;
});
