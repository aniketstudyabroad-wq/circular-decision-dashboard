/**
 * Offline validation sweep (final scenario rows vs Python baseline).
 * Run: node --experimental-strip-types scripts/run-validation-sweep.mjs
 */
import fs from "fs";
import {
  evaluate,
  resolvePartForInput,
  toFinalScenarioRows,
} from "../src/lib/evaluator.ts";

const url = "https://your-supabase-project-id.supabase.co";
const key =
  "YOUR_SUPABASE_PUBLISHABLE_KEY";
const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function fetchTable(table, select) {
  const res = await fetch(`${url}/rest/v1/${table}?select=${encodeURIComponent(select)}`, { headers });
  if (!res.ok) throw new Error(`${table}: ${res.status}`);
  return res.json();
}

const [dsm, vatCaps, vatMap, vatFeas, dvMap, partInputs, vatProc, stratUtil] = await Promise.all([
  fetchTable("defect_state_mapping", "part,defect_state,defect_attribute,output"),
  fetchTable("vat_capabilities", "vat,vat_capability_attribute,value"),
  fetchTable("vat_mapping_attributes", "defect_attribute,screening_criterion,required_vat_capability,trace_reason"),
  fetchTable("vat_implementation_feasibility", "vat,implementation_feasible"),
  fetchTable("decision_variable_mapping", "defect_attribute,decision_variable,required_vat_capability,trace_reason"),
  fetchTable("part_input_data", "part,mass_m_kg,baseline_virgin_feedstock_kg,recycling_recovery_rate,unrecoverable_eol_fraction,new_subpart_replacement_cost,new_replacement_mass_kg"),
  fetchTable("vat_process_input", "vat,vat_process_cost,virgin_material_input_factor_of_m,fixed_material_input_kg,process_waste_factor_of_m,fixed_process_waste_kg,material_input_counts_as_v"),
  fetchTable("strategy_utility_assumptions", "circular_strategy,utility_factor_x"),
]);

const rawBaseline = JSON.parse(fs.readFileSync("public/baseline/scenario_results.json", "utf8"));
const baseline = rawBaseline.map((b) => ({
  part: b.Part,
  defect_state: b["Defect State"],
  vat: b.VAT ?? "None",
  enabled_circular_strategy: b["Enabled circular strategy"],
  economic_result: b.Economic_result,
  circularity_result: b.Circularity_result,
  mci_delta: b.MCI_delta,
  trace_reason: b["Strategy trace reason"],
}));

const partInputByPart = new Map();
for (const r of partInputs) if (r.part) partInputByPart.set(r.part, r);

const pairKeys = new Set();
const pairs = [];
for (const r of dsm) {
  if (!r.part || !r.defect_state) continue;
  const k = `${r.part}||${r.defect_state}`;
  if (!pairKeys.has(k)) {
    pairKeys.add(k);
    pairs.push({ part: r.part, defect_state: r.defect_state });
  }
}

const sharedData = {
  defectStateMapping: dsm,
  vatCapabilities: vatCaps,
  vatMappingAttributes: vatMap,
  vatFeasibility: vatFeas,
  decisionVariableMapping: dvMap,
  vatProcessInput: vatProc,
  strategyUtility: stratUtil,
};

const rows = [];
let candidateRows = 0;
let candidateScreeningPass = 0;

for (const { part, defect_state } of pairs) {
  const inputPart = resolvePartForInput(part);
  const res = evaluate(part, defect_state, {
    ...sharedData,
    partInput: partInputByPart.get(part) ?? partInputByPart.get(inputPart) ?? null,
  });
  candidateRows += res.evaluations.length;
  candidateScreeningPass += res.evaluations.filter((e) => e.screening.overall === "Pass").length;
  rows.push(...toFinalScenarioRows(part, defect_state, res));
}

const baselineByKey = new Map();
for (const b of baseline) {
  if (b.part && b.defect_state && b.vat) baselineByKey.set(`${b.part}||${b.defect_state}||${b.vat}`, b);
}

const count = (pred) => rows.filter(pred).length;
const aggregates = {
  totalRows: rows.length,
  vatScreeningSurvivors: count((r) => r.vat !== "None"),
  remanEnabledVat: count((r) => r.vat !== "None" && r.computed.enabledStrategy === "Remanufacturing Integration"),
  namedVatRecycling: count((r) => r.vat !== "None" && r.computed.enabledStrategy === "Recycling / Material Recovery"),
  noVatRecyclingFallback: count((r) => r.vat === "None"),
  recyclingTotal: count((r) => r.computed.enabledStrategy === "Recycling / Material Recovery"),
};

let rowMismatchCount = 0;
for (const r of rows) {
  const b = baselineByKey.get(`${r.part}||${r.defect_state}||${r.vat}`);
  if (!b) {
    rowMismatchCount++;
    continue;
  }
  const stratMatch = b.enabled_circular_strategy === r.computed.enabledStrategy;
  const econMatch = b.economic_result === r.computed.economic.result;
  const circMatch = b.circularity_result === r.computed.mci.result;
  const mciMatch =
    (b.mci_delta == null && r.computed.mci.delta == null) ||
    (b.mci_delta != null && r.computed.mci.delta != null && Math.abs(b.mci_delta - r.computed.mci.delta) < 1e-6);
  if (!(stratMatch && econMatch && circMatch && mciMatch)) rowMismatchCount++;
}

console.log(JSON.stringify({ aggregates, candidateAudit: { candidateRows, candidateScreeningPass }, rowMismatchCount }, null, 2));
