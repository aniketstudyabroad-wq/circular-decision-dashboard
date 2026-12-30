/**
 * Temporary diagnostic: why named VAT final rows differ from Python baseline strategy.
 * Run: node --experimental-strip-types scripts/diagnose-named-vat-strategies.mjs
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

const TECH_DVS = [
  "Functional Recovery pass/fail",
  "Structural Integrity Condition pass/fail",
  "Geometric Compatibility pass/fail",
];
const RESTORATION_DV = "Remaining restoration requirement";

function dvOutput(evals, name) {
  const d = evals.dvs.find((x) => x.decision_variable === name);
  return d?.output ?? "(missing)";
}

const [dsm, vatCaps, vatMap, vatFeas, dvMap, partInputs, vatProc, stratUtil] =
  await Promise.all([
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

const baselineByKey = new Map();
for (const b of baseline) {
  if (b.part && b.defect_state && b.vat) baselineByKey.set(`${b.part}||${b.defect_state}||${b.vat}`, b);
}

const rows = [];
for (const { part, defect_state } of pairs) {
  const inputPart = resolvePartForInput(part);
  const res = evaluate(part, defect_state, {
    ...sharedData,
    partInput: partInputByPart.get(part) ?? partInputByPart.get(inputPart) ?? null,
  });
  rows.push(...toFinalScenarioRows(part, defect_state, res));
}

const named = rows.filter((r) => r.vat !== "None");

console.log("\n=== Named VAT final rows (vat !== None) ===\n");
for (const r of named) {
  const c = r.computed;
  const b = baselineByKey.get(`${r.part}||${r.defect_state}||${r.vat}`);
  const python = b?.enabled_circular_strategy ?? "(no baseline)";
  const match = python === c.enabledStrategy ? "Y" : "N";
  console.log(
    [
      r.part,
      r.defect_state,
      r.vat,
      dvOutput(c, TECH_DVS[0]),
      dvOutput(c, TECH_DVS[1]),
      dvOutput(c, TECH_DVS[2]),
      dvOutput(c, RESTORATION_DV),
      c.technicalPass,
      c.technicalFail,
      c.correctedTriggered,
      c.screening.overall,
      c.enabledStrategy,
      python,
      match,
    ].join("\t")
  );
}

const mismatches = named.filter((r) => {
  const b = baselineByKey.get(`${r.part}||${r.defect_state}||${r.vat}`);
  return !b || b.enabled_circular_strategy !== r.computed.enabledStrategy;
});
console.log(`\nNamed VAT strategy mismatches: ${mismatches.length}`);
