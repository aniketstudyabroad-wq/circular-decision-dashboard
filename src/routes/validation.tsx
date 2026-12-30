import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CheckCircle2, XCircle, Loader2, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  evaluate,
  resolvePartForInput,
  toFinalScenarioRows,
  type EvaluationOutput,
  type EvaluatorData,
  type FinalScenarioRow,
  type PartInputRow,
  type VatEvaluation,
} from "@/lib/evaluator";

export const Route = createFileRoute("/validation")({
  head: () => ({
    meta: [
      { title: "Validation — Python parity" },
      { name: "description", content: "Stage-by-stage Lovable vs Python baseline parity validation." },
    ],
  }),
  component: ValidationPage,
});

// -----------------------------------------------------------------------------
// Baseline types (mirror exported Excel columns)
// -----------------------------------------------------------------------------

type ScenarioBaselineRow = {
  Part: string | null;
  "Defect State": string | null;
  VAT: string | null;
  "Enabled circular strategy": string | null;
  "Strategy trace reason": string | null;
  Economic_result: string | null;
  Circularity_result: string | null;
  Economic_input_status: string | null;
  MCI_input_status: string | null;
  Data_quality: string | null;
  MCI_delta: number | null;
  [k: string]: unknown;
};

type DvTraceRow = {
  Part: string | null;
  "Defect State": string | null;
  VAT: string | null;
  "Functional Recovery pass/fail": string | null;
  "Structural Integrity Condition pass/fail": string | null;
  "Geometric Compatibility pass/fail": string | null;
  "Remaining restoration requirement": string | null;
  "Recoverable material value": string | null;
  "Recycling route available": string | null;
};

type ScreeningDiagRow = {
  Part: string | null;
  "Defect State": string | null;
  VAT: string | null;
  "Treatment applicability": string | null;
  "Restoration sufficiency": string | null;
  "Implementation feasibility": string | null;
  "Overall VAT screening": string | null;
  "Trace reason": string | null;
};

type ScreeningDetailRow = {
  Part: string | null;
  "Defect State": string | null;
  VAT: string | null;
  "Screening criterion": string | null;
  "Criterion result": string | null;
  active_defect_attribute: string | null;
  required_vat_capability: string | null;
  vat_capability_value: string | null;
  match_status: string | null;
};

type StrategySummaryRow = { Count: string | null; count: number | null };

const norm = (v: unknown) => (v == null ? "" : String(v).trim().toLowerCase());
// Normalize all no-VAT sentinels to a single canonical token so comparisons match.
const NO_VAT = "NO_VAT";
const NO_VAT_TOKENS = new Set(["", "none", "-", "—", "–", "n/a", "null", "undefined"]);
const normVat = (v: unknown): string => {
  if (v == null) return NO_VAT;
  const s = String(v).trim();
  if (NO_VAT_TOKENS.has(s.toLowerCase())) return NO_VAT;
  return s;
};
const vatEq = (a: unknown, b: unknown) => normVat(a).toLowerCase() === normVat(b).toLowerCase();
const isNoVat = (v: unknown) => normVat(v) === NO_VAT;
const keyPD = (p: unknown, d: unknown) => `${norm(p)}||${norm(d)}`;
const keyPDV = (p: unknown, d: unknown, v: unknown) => `${norm(p)}||${norm(d)}||${normVat(v).toLowerCase()}`;

function isEconomicDataJoinIncomplete(row: FinalScenarioRow): boolean {
  if (isNoVat(row.vat)) return false;
  return row.computed.economic.result === "Data insufficient";
}
function isEconomicEvalNotApplicable(row: FinalScenarioRow): boolean {
  return row.computed.enabledStrategy === "Recycling / Material Recovery";
}

// -----------------------------------------------------------------------------
// Component
// -----------------------------------------------------------------------------

function ValidationPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [finalRows, setFinalRows] = useState<FinalScenarioRow[]>([]);
  const [evaluationsByPair, setEvaluationsByPair] = useState<
    Map<string, { part: string; defect_state: string; output: EvaluationOutput }>
  >(new Map());
  const [scenarioBaseline, setScenarioBaseline] = useState<ScenarioBaselineRow[]>([]);
  const [dvBaseline, setDvBaseline] = useState<DvTraceRow[]>([]);
  const [diagBaseline, setDiagBaseline] = useState<ScreeningDiagRow[]>([]);
  const [detailBaseline, setDetailBaseline] = useState<ScreeningDetailRow[]>([]);
  const [strategySummary, setStrategySummary] = useState<StrategySummaryRow[]>([]);
  const [diagnostics, setDiagnostics] = useState<{
    missingPartJoins: string[];
    missingVatJoins: string[];
    economicDataJoinIncomplete: string[];
    economicEvalNotApplicable: string[];
    mciIncomplete: string[];
  }>({
    missingPartJoins: [],
    missingVatJoins: [],
    economicDataJoinIncomplete: [],
    economicEvalNotApplicable: [],
    mciIncomplete: [],
  });

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const [
          dsmRes,
          vatCaps,
          vatMap,
          vatFeas,
          dvMap,
          partInputRes,
          vatProc,
          stratUtil,
          scenarioJson,
          dvJson,
          diagJson,
          detailJson,
          summaryJson,
        ] = await Promise.all([
          supabase.from("defect_state_mapping").select("part, defect_state, defect_attribute, output"),
          supabase.from("vat_capabilities").select("vat, vat_capability_attribute, value"),
          supabase.from("vat_mapping_attributes").select("defect_attribute, screening_criterion, required_vat_capability, trace_reason"),
          supabase.from("vat_implementation_feasibility").select("vat, implementation_feasible"),
          supabase.from("decision_variable_mapping").select("defect_attribute, decision_variable, required_vat_capability, trace_reason"),
          supabase.from("part_input_data").select("part, mass_m_kg, baseline_virgin_feedstock_kg, recycling_recovery_rate, unrecoverable_eol_fraction, new_subpart_replacement_cost, new_replacement_mass_kg"),
          supabase.from("vat_process_input").select("vat, vat_process_cost, virgin_material_input_factor_of_m, fixed_material_input_kg, process_waste_factor_of_m, fixed_process_waste_kg, material_input_counts_as_v"),
          supabase.from("strategy_utility_assumptions").select("circular_strategy, utility_factor_x"),
          fetch("/baseline/scenario_results.json").then((r) => r.json()),
          fetch("/baseline/decision_variable_trace.json").then((r) => r.json()),
          fetch("/baseline/vat_screening_diagnostics.json").then((r) => r.json()),
          fetch("/baseline/vat_screening_detail.json").then((r) => r.json()),
          fetch("/baseline/strategy_summary.json").then((r) => r.json()),
        ]);

        if (dsmRes.error) throw dsmRes.error;
        if (vatCaps.error) throw vatCaps.error;
        if (vatMap.error) throw vatMap.error;
        if (vatFeas.error) throw vatFeas.error;
        if (dvMap.error) throw dvMap.error;
        if (partInputRes.error) throw partInputRes.error;
        if (vatProc.error) throw vatProc.error;
        if (stratUtil.error) throw stratUtil.error;

        const dsm = dsmRes.data ?? [];
        const partInputs = partInputRes.data ?? [];
        const partInputByPart = new Map<string, (typeof partInputs)[number]>();
        for (const p of partInputs) {
          if (p.part) partInputByPart.set(p.part, p);
        }

        const pairs: Array<{ part: string; defect_state: string }> = [];
        const pairKeys = new Set<string>();
        for (const r of dsm) {
          if (!r.part || !r.defect_state) continue;
          const k = `${r.part}||${r.defect_state}`;
          if (!pairKeys.has(k)) { pairKeys.add(k); pairs.push({ part: r.part, defect_state: r.defect_state }); }
        }

        const shared = {
          defectStateMapping: dsm,
          vatCapabilities: vatCaps.data ?? [],
          vatMappingAttributes: vatMap.data ?? [],
          vatFeasibility: vatFeas.data ?? [],
          decisionVariableMapping: dvMap.data ?? [],
          vatProcessInput: vatProc.data ?? [],
          strategyUtility: stratUtil.data ?? [],
        };

        const flat: FinalScenarioRow[] = [];
        const evalMap = new Map<string, { part: string; defect_state: string; output: EvaluationOutput }>();
        for (const { part, defect_state } of pairs) {
          const inputPart = resolvePartForInput(part);
          const data: EvaluatorData = {
            ...shared,
            partInput: partInputByPart.get(part) ?? partInputByPart.get(inputPart) ?? null,
          };
          const out = evaluate(part, defect_state, data);
          evalMap.set(keyPD(part, defect_state), { part, defect_state, output: out });
          flat.push(...toFinalScenarioRows(part, defect_state, out));
        }

        const partsInDsm = Array.from(new Set(dsm.map((r) => r.part).filter((v): v is string => !!v)));
        const missingPartJoins = partsInDsm.filter((p) => !partInputByPart.has(p) && !partInputByPart.has(resolvePartForInput(p)));
        const procVats = new Set((vatProc.data ?? []).map((r) => r.vat).filter((v): v is string => !!v));
        const missingVatJoins = flat
          .filter((r) => !isNoVat(r.vat) && !procVats.has(r.vat))
          .map((r) => `${r.part} / ${r.defect_state} / ${r.vat}`);
        const economicDataJoinIncomplete = flat
          .filter((r) => isEconomicDataJoinIncomplete(r))
          .map((r) => `${r.part} / ${r.defect_state} / ${r.vat}`);
        const economicEvalNotApplicable = flat
          .filter((r) => isEconomicEvalNotApplicable(r))
          .map((r) => `${r.part} / ${r.defect_state} / ${r.vat}`);
        const mciIncomplete = flat
          .filter((r) => !isNoVat(r.vat) && r.computed.mci.result === "Data insufficient")
          .map((r) => `${r.part} / ${r.defect_state} / ${r.vat}`);

        setFinalRows(flat);
        setEvaluationsByPair(evalMap);
        setScenarioBaseline(scenarioJson as ScenarioBaselineRow[]);
        setDvBaseline(dvJson as DvTraceRow[]);
        setDiagBaseline(diagJson as ScreeningDiagRow[]);
        setDetailBaseline(detailJson as ScreeningDetailRow[]);
        setStrategySummary(summaryJson as StrategySummaryRow[]);
        setDiagnostics({ missingPartJoins, missingVatJoins, economicDataJoinIncomplete, economicEvalNotApplicable, mciIncomplete });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // ---------------------------------------------------------------------------
  // Stage 1: aggregate counters
  // ---------------------------------------------------------------------------
  const aggregates = useMemo(() => {
    const countLov = (pred: (r: FinalScenarioRow) => boolean) => finalRows.filter(pred).length;

    const expected = {
      totalRows: scenarioBaseline.length,
      remanEnabledVat: scenarioBaseline.filter(
        (r) => !isNoVat(r.VAT) && norm(r["Enabled circular strategy"]) === "remanufacturing integration",
      ).length,
      recyclingTotal: scenarioBaseline.filter(
        (r) => norm(r["Enabled circular strategy"]) === "recycling / material recovery",
      ).length,
      vatScreeningSurvivors: scenarioBaseline.filter((r) => !isNoVat(r.VAT)).length,
      namedVatRecycling: scenarioBaseline.filter(
        (r) => !isNoVat(r.VAT) && norm(r["Enabled circular strategy"]) === "recycling / material recovery",
      ).length,
      noVatRecyclingFallback: scenarioBaseline.filter((r) => isNoVat(r.VAT)).length,
      missingPartJoins: 0,
      missingVatJoins: 0,
      economicDataJoinIncomplete: scenarioBaseline.filter(
        (r) => !isNoVat(r.VAT) && norm(r.Economic_result) === "data insufficient",
      ).length,
      economicEvalNotApplicable: scenarioBaseline.filter(
        (r) => norm(r["Enabled circular strategy"]) === "recycling / material recovery",
      ).length,
      mciIncomplete: scenarioBaseline.filter(
        (r) => !isNoVat(r.VAT) && norm(r.Circularity_result) === "data insufficient",
      ).length,
    };

    const computed = {
      totalRows: finalRows.length,
      remanEnabledVat: countLov(
        (r) => !isNoVat(r.vat) && r.computed.enabledStrategy === "Remanufacturing Integration",
      ),
      recyclingTotal: countLov((r) => r.computed.enabledStrategy === "Recycling / Material Recovery"),
      vatScreeningSurvivors: countLov((r) => !isNoVat(r.vat)),
      namedVatRecycling: countLov(
        (r) => !isNoVat(r.vat) && r.computed.enabledStrategy === "Recycling / Material Recovery",
      ),
      noVatRecyclingFallback: countLov((r) => isNoVat(r.vat)),
      missingPartJoins: diagnostics.missingPartJoins.length,
      missingVatJoins: diagnostics.missingVatJoins.length,
      economicDataJoinIncomplete: diagnostics.economicDataJoinIncomplete.length,
      economicEvalNotApplicable: diagnostics.economicEvalNotApplicable.length,
      mciIncomplete: diagnostics.mciIncomplete.length,
    };
    return { expected, computed };
  }, [finalRows, scenarioBaseline, diagnostics]);

  const aggregateRows = [
    ["Total final scenario rows", aggregates.computed.totalRows, aggregates.expected.totalRows],
    ["VAT screening survivors", aggregates.computed.vatScreeningSurvivors, aggregates.expected.vatScreeningSurvivors],
    ["Reman-enabled VAT rows", aggregates.computed.remanEnabledVat, aggregates.expected.remanEnabledVat],
    ["Named-VAT Recycling row", aggregates.computed.namedVatRecycling, aggregates.expected.namedVatRecycling],
    ["No-VAT Recycling fallback rows", aggregates.computed.noVatRecyclingFallback, aggregates.expected.noVatRecyclingFallback],
    ["Total Recycling rows", aggregates.computed.recyclingTotal, aggregates.expected.recyclingTotal],
    ["Missing part joins", aggregates.computed.missingPartJoins, aggregates.expected.missingPartJoins],
    ["Missing VAT joins", aggregates.computed.missingVatJoins, aggregates.expected.missingVatJoins],
    ["Economic data join incomplete", aggregates.computed.economicDataJoinIncomplete, aggregates.expected.economicDataJoinIncomplete],
    ["Economic eval not applicable (fallback)", aggregates.computed.economicEvalNotApplicable, aggregates.expected.economicEvalNotApplicable],
    ["MCI input incomplete", aggregates.computed.mciIncomplete, aggregates.expected.mciIncomplete],
  ] as const;

  const aggregatesMatch = aggregateRows.every(([, c, e]) => c === e);

  // ---------------------------------------------------------------------------
  // Stage 2: row-by-row final scenario comparison
  // ---------------------------------------------------------------------------

  type Stage2Row = {
    part: string;
    defect_state: string;
    lovableVat: string | null;
    pythonVat: string | null;
    vatMatch: boolean;
    lovableStrategy: string | null;
    pythonStrategy: string | null;
    strategyMatch: boolean;
    lovableEconomic: string | null;
    pythonEconomic: string | null;
    economicMatch: boolean;
    lovableCircularity: string | null;
    pythonCircularity: string | null;
    circularityMatch: boolean;
    overallMatch: boolean;
    mismatchReason: string;
    presence: "Both" | "Missing in Lovable" | "Extra in Lovable";
  };

  const stage2 = useMemo<Stage2Row[]>(() => {
    const lovByTriple = new Map<string, FinalScenarioRow>();
    for (const r of finalRows) {
      const k = keyPDV(r.part, r.defect_state, r.vat);
      lovByTriple.set(k, r);
    }
    const pyByTriple = new Map<string, ScenarioBaselineRow>();
    for (const b of scenarioBaseline) {
      const k = keyPDV(b.Part, b["Defect State"], b.VAT);
      pyByTriple.set(k, b);
    }

    const rows: Stage2Row[] = [];
    const seenLov = new Set<string>();

    for (const [k, py] of pyByTriple) {
      const match = lovByTriple.get(k);
      seenLov.add(k);
      if (!match) {
        rows.push({
          part: py.Part ?? "",
          defect_state: py["Defect State"] ?? "",
          lovableVat: null,
          pythonVat: py.VAT ?? null,
          vatMatch: false,
          lovableStrategy: null,
          pythonStrategy: py["Enabled circular strategy"] ?? null,
          strategyMatch: false,
          lovableEconomic: null,
          pythonEconomic: py.Economic_result ?? null,
          economicMatch: false,
          lovableCircularity: null,
          pythonCircularity: py.Circularity_result ?? null,
          circularityMatch: false,
          overallMatch: false,
          mismatchReason: "Missing in Lovable",
          presence: "Missing in Lovable",
        });
        continue;
      }
      const vatMatch = vatEq(match.vat, py.VAT);
      const strategyMatch = norm(match.computed.enabledStrategy) === norm(py["Enabled circular strategy"]);
      const bothNoVat = isNoVat(match.vat) && isNoVat(py.VAT);
      const bothRecycling = norm(match.computed.enabledStrategy) === "recycling / material recovery"
        && norm(py["Enabled circular strategy"]) === "recycling / material recovery";
      const isFallbackMatch = bothNoVat && bothRecycling;
      const economicMatch = isFallbackMatch || norm(match.computed.economic.result) === norm(py.Economic_result);
      const circularityMatch = norm(match.computed.mci.result) === norm(py.Circularity_result);
      const overallMatch = vatMatch && strategyMatch && economicMatch && circularityMatch;
      const reasons: string[] = [];
      if (!vatMatch) reasons.push("VAT");
      if (!strategyMatch) reasons.push("Strategy");
      if (!economicMatch) reasons.push("Economic");
      if (!circularityMatch) reasons.push("Circularity");
      rows.push({
        part: match.part,
        defect_state: match.defect_state,
        lovableVat: match.vat,
        pythonVat: py.VAT ?? null,
        vatMatch,
        lovableStrategy: match.computed.enabledStrategy,
        pythonStrategy: py["Enabled circular strategy"] ?? null,
        strategyMatch,
        lovableEconomic: match.computed.economic.result,
        pythonEconomic: py.Economic_result ?? null,
        economicMatch,
        lovableCircularity: match.computed.mci.result,
        pythonCircularity: py.Circularity_result ?? null,
        circularityMatch,
        overallMatch,
        mismatchReason: overallMatch ? "—" : reasons.join(", ") + " mismatch",
        presence: "Both",
      });
    }
    // Extra Lovable rows not in Python
    for (const [k, r] of lovByTriple) {
      if (seenLov.has(k)) continue;
      rows.push({
        part: r.part, defect_state: r.defect_state,
        lovableVat: r.vat, pythonVat: null, vatMatch: false,
        lovableStrategy: r.computed.enabledStrategy, pythonStrategy: null, strategyMatch: false,
        lovableEconomic: r.computed.economic.result, pythonEconomic: null, economicMatch: false,
        lovableCircularity: r.computed.mci.result, pythonCircularity: null, circularityMatch: false,
        overallMatch: false, mismatchReason: "Extra in Lovable", presence: "Extra in Lovable",
      });
    }
    return rows;
  }, [finalRows, scenarioBaseline]);

  const stage2Mismatches = stage2.filter((r) => !r.overallMatch);

  // ---------------------------------------------------------------------------
  // Stage 3: mismatch diagnosis hierarchy
  // ---------------------------------------------------------------------------
  type Stage3Row = {
    part: string; defect_state: string;
    mismatchType: string;
    likelySource: string;
    lovableValue: string;
    pythonValue: string;
    suggestedFix: string;
  };

  const stage3 = useMemo<Stage3Row[]>(() => {
    const out: Stage3Row[] = [];
    for (const m of stage2Mismatches) {
      if (m.presence === "Missing in Lovable") {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "Input join mismatch", likelySource: "defect_state_mapping / part_input_data",
          lovableValue: "(no row produced)", pythonValue: m.pythonStrategy ?? "—",
          suggestedFix: "Check (part, defect_state) exists in defect_state_mapping with at least one Yes attribute.",
        });
        continue;
      }
      if (m.presence === "Extra in Lovable") {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "Fallback logic mismatch", likelySource: "evaluator pair enumeration",
          lovableValue: m.lovableStrategy ?? "—", pythonValue: "(no baseline row)",
          suggestedFix: "Pair exists in DB but not in Python sweep — verify part name normalization.",
        });
        continue;
      }
      if (!m.vatMatch) {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "VAT screening mismatch", likelySource: "vat_capabilities / vat_mapping_attributes / vat_implementation_feasibility",
          lovableValue: m.lovableVat ?? "—", pythonValue: m.pythonVat ?? "—",
          suggestedFix: "Compare screening gates in Stage 4 for this pair; capability values likely differ.",
        });
      }
      if (!m.strategyMatch) {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "Strategy enabler mismatch", likelySource: "decision_variable_mapping",
          lovableValue: m.lovableStrategy ?? "—", pythonValue: m.pythonStrategy ?? "—",
          suggestedFix: "Stage 5: check DV outputs (Functional / Structural / Geometric / Restoration).",
        });
      }
      if (!m.economicMatch) {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "Economic/MCI calculation mismatch", likelySource: "vat_process_input.vat_process_cost / part_input_data.new_subpart_replacement_cost",
          lovableValue: m.lovableEconomic ?? "—", pythonValue: m.pythonEconomic ?? "—",
          suggestedFix: "Verify vat_process_cost and new_subpart_replacement_cost are populated for this VAT/part.",
        });
      }
      if (!m.circularityMatch) {
        out.push({
          part: m.part, defect_state: m.defect_state,
          mismatchType: "Economic/MCI calculation mismatch", likelySource: "vat_process_input material/waste factors, part_input_data.mass_m_kg",
          lovableValue: m.lovableCircularity ?? "—", pythonValue: m.pythonCircularity ?? "—",
          suggestedFix: "Verify MCI inputs (mass, virgin feedstock, unrecoverable_eol) and utility factor for strategy.",
        });
      }
    }
    return out;
  }, [stage2Mismatches]);

  // ---------------------------------------------------------------------------
  // Stage 4: candidate VAT screening
  // ---------------------------------------------------------------------------
  type Stage4Severity = "match" | "warning" | "mismatch";
  type Stage4Row = {
    part: string; defect_state: string; vat: string;
    lovableScreening: string | null;
    pythonScreening: string | null;
    match: boolean;
    severity: Stage4Severity;
    criterionMismatch: string;
    presence: "Both" | "Lovable only" | "Python only";
  };

  const stage4 = useMemo<Stage4Row[]>(() => {
    const lov = new Map<string, VatEvaluation & { part: string; defect_state: string }>();
    for (const { part, defect_state, output } of evaluationsByPair.values()) {
      for (const e of output.evaluations) {
        lov.set(keyPDV(part, defect_state, e.vat), { ...e, part, defect_state });
      }
    }
    const py = new Map<string, ScreeningDiagRow>();
    for (const r of diagBaseline) py.set(keyPDV(r.Part, r["Defect State"], r.VAT), r);

    const out: Stage4Row[] = [];
    const seen = new Set<string>();
    for (const [k, p] of py) {
      const l = lov.get(k);
      seen.add(k);
      if (!l) {
        // Python emitted a candidate row that Lovable didn't generate.
        // If Python's overall screening was Drop, this is a candidate-audit warning
        // (we don't store Drop-only candidates), NOT a final-output failure.
        const pyOverall = p["Overall VAT screening"] ?? "";
        const isDrop = norm(pyOverall) === "drop";
        out.push({
          part: p.Part ?? "", defect_state: p["Defect State"] ?? "", vat: p.VAT ?? "",
          lovableScreening: null, pythonScreening: pyOverall || null,
          match: false,
          severity: isDrop ? "warning" : "mismatch",
          criterionMismatch: isDrop
            ? "Candidate-audit warning: Python Drop row not generated by Lovable (Drop-only candidates are not stored)."
            : "Missing in Lovable",
          presence: "Python only",
        });
        continue;
      }
      const lovOverall = l.screening.overall === "Pass" ? "Keep" : "Drop";
      const pyOverall = p["Overall VAT screening"] ?? "";
      const match = norm(lovOverall) === norm(pyOverall);
      const mm: string[] = [];
      const cmp = (lab: string, lov: string, py: string | null) => {
        if (norm(lov) !== norm(py ?? "")) mm.push(`${lab}: ${lov} vs ${py ?? "—"}`);
      };
      cmp("Treatment", l.screening.treatment, p["Treatment applicability"]);
      cmp("Restoration", l.screening.restoration, p["Restoration sufficiency"]);
      cmp("Feasibility", l.screening.feasibility, p["Implementation feasibility"]);
      out.push({
        part: l.part, defect_state: l.defect_state, vat: l.vat,
        lovableScreening: lovOverall, pythonScreening: pyOverall, match,
        severity: match ? "match" : "mismatch",
        criterionMismatch: mm.length ? mm.join("; ") : "—",
        presence: "Both",
      });
    }
    for (const [k, l] of lov) {
      if (seen.has(k)) continue;
      out.push({
        part: l.part, defect_state: l.defect_state, vat: l.vat,
        lovableScreening: l.screening.overall === "Pass" ? "Keep" : "Drop", pythonScreening: null,
        match: false, severity: "mismatch",
        criterionMismatch: "Extra in Lovable", presence: "Lovable only",
      });
    }
    return out;
  }, [evaluationsByPair, diagBaseline]);

  // Hard mismatches only (used for FAIL determination). Warnings are surfaced separately.
  const stage4Mismatches = stage4.filter((r) => r.severity === "mismatch");
  const stage4Warnings = stage4.filter((r) => r.severity === "warning");

  // ---------------------------------------------------------------------------
  // Stage 5: decision-variable trace
  // ---------------------------------------------------------------------------
  type Stage5Row = {
    part: string; defect_state: string; vat: string;
    decisionVariable: string;
    lovableValue: string;
    pythonValue: string;
    match: boolean;
    suggestedFix: string;
  };
  const DV_MAP: { dvName: string; pyCol: keyof DvTraceRow }[] = [
    { dvName: "Functional Recovery pass/fail", pyCol: "Functional Recovery pass/fail" },
    { dvName: "Structural Integrity Condition pass/fail", pyCol: "Structural Integrity Condition pass/fail" },
    { dvName: "Geometric Compatibility pass/fail", pyCol: "Geometric Compatibility pass/fail" },
    { dvName: "Remaining restoration requirement", pyCol: "Remaining restoration requirement" },
  ];

  const stage5 = useMemo<Stage5Row[]>(() => {
    const out: Stage5Row[] = [];
    const pyByPDV = new Map<string, DvTraceRow>();
    for (const r of dvBaseline) pyByPDV.set(keyPDV(r.Part, r["Defect State"], r.VAT), r);

    for (const p of dvBaseline) {
      const pair = evaluationsByPair.get(keyPD(p.Part, p["Defect State"]));
      if (!pair) continue;
      const vatEval = pair.output.evaluations.find((e) => norm(e.vat) === norm(p.VAT))
        ?? pair.output.recommended;
      if (!vatEval) continue;
      for (const { dvName, pyCol } of DV_MAP) {
        const dv = vatEval.dvs.find((d) => d.decision_variable === dvName);
        const lovVal = dv?.output ?? "N/A";
        const pyValRaw = (p[pyCol] ?? "N/A") as string;
        const pyVal = pyValRaw == null || pyValRaw === "" ? "N/A" : pyValRaw;
        const match = norm(lovVal) === norm(pyVal);
        out.push({
          part: p.Part ?? "", defect_state: p["Defect State"] ?? "", vat: p.VAT ?? "",
          decisionVariable: dvName,
          lovableValue: String(lovVal),
          pythonValue: String(pyVal),
          match,
          suggestedFix: match ? "—" : "Check decision_variable_mapping entries for the active defect attributes of this pair.",
        });
      }
    }
    return out;
  }, [dvBaseline, evaluationsByPair]);

  const stage5Mismatches = stage5.filter((r) => !r.match);

  // ---------------------------------------------------------------------------
  // Stage 6: fallback validation (no VAT passes screening)
  // ---------------------------------------------------------------------------
  type Stage6Row = {
    part: string; defect_state: string;
    lovableVat: string; pythonVat: string;
    lovableStrategy: string; pythonStrategy: string;
    fallbackMatch: boolean; issue: string;
  };
  const stage6 = useMemo<Stage6Row[]>(() => {
    const out: Stage6Row[] = [];
    for (const { part, defect_state, output } of evaluationsByPair.values()) {
      const noPass = output.evaluations.every((e) => e.screening.overall !== "Pass");
      const noActive = output.noActiveFallback;
      if (!noPass && !noActive) continue;
      const lovRow = finalRows.find((r) => r.part === part && r.defect_state === defect_state);
      const py = scenarioBaseline.find((b) => norm(b.Part) === norm(part) && norm(b["Defect State"]) === norm(defect_state));
      const lovVat = lovRow?.vat ?? null;
      const lovStrat = lovRow?.computed.enabledStrategy ?? null;
      const pyVat = py?.VAT ?? null;
      const pyStrat = py?.["Enabled circular strategy"] ?? null;
      const expectedStrat = "Recycling / Material Recovery";

      // Fallback parity: both sides must show NO_VAT (any of None/"-"/"—"/null/empty)
      // AND both strategies must be Recycling / Material Recovery.
      const lovNoVat = isNoVat(lovVat);
      const pyNoVat = isNoVat(pyVat);
      const lovStratOk = norm(lovStrat) === norm(expectedStrat);
      const pyStratOk = norm(pyStrat) === norm(expectedStrat);
      const fallbackMatch = lovNoVat && pyNoVat && lovStratOk && pyStratOk;

      const issues: string[] = [];
      if (!lovNoVat) issues.push(`Lovable VAT should be NO_VAT (got "${lovVat ?? "—"}")`);
      if (!pyNoVat) issues.push(`Python VAT should be NO_VAT (got "${pyVat ?? "—"}")`);
      if (!lovStratOk) issues.push(`Lovable strategy should be ${expectedStrat} (got "${lovStrat ?? "—"}")`);
      if (!pyStratOk) issues.push(`Python strategy should be ${expectedStrat} (got "${pyStrat ?? "—"}")`);

      out.push({
        part, defect_state,
        lovableVat: lovNoVat ? "NO_VAT" : String(lovVat ?? "—"),
        pythonVat: pyNoVat ? "NO_VAT" : String(pyVat ?? "—"),
        lovableStrategy: lovStrat ?? "—", pythonStrategy: pyStrat ?? "—",
        fallbackMatch, issue: issues.length ? issues.join("; ") : "—",
      });
    }
    return out;
  }, [evaluationsByPair, finalRows, scenarioBaseline]);

  // ---------------------------------------------------------------------------
  // Stage 7: top summary
  // ---------------------------------------------------------------------------
  const summary = useMemo(() => {
    const finalMatch = stage2.filter((r) => r.overallMatch).length;
    const finalMismatch = stage2.length - finalMatch;
    // Final parity drives FAIL. Candidate-audit warnings (Stage 4) and DV-trace
    // mismatches (Stage 5) are warnings only — they never escalate to FAIL when
    // final-scenario rows match.
    let status: "PASS" | "WARNING" | "FAIL" = "PASS";
    if (finalMismatch > 0 || !aggregatesMatch) status = "FAIL";
    else if (stage4Mismatches.length > 0 || stage4Warnings.length > 0 || stage5Mismatches.length > 0) status = "WARNING";
    return {
      totalFinal: stage2.length,
      finalMatch,
      finalMismatch,
      candidateRows: stage4.length,
      candidateMismatch: stage4Mismatches.length,
      candidateWarnings: stage4Warnings.length,
      dvMismatch: stage5Mismatches.length,
      aggregatesMatch,
      status,
    };
  }, [stage2, stage4, stage4Mismatches, stage4Warnings, stage5Mismatches, aggregatesMatch]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-10 space-y-6">
        <header className="border-b border-border pb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground mb-3">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-foreground" />
              Python parity validation
            </div>
            <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-foreground">
              Lovable ↔ Python validation
            </h1>
            <p className="mt-2 text-sm md:text-base text-muted-foreground max-w-3xl">
              Stage-by-stage comparison against the Python model baseline. Read-only — no DB or logic
              changes performed by this page.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/">Back to dashboard</Link>
          </Button>
        </header>

        {loading && (
          <Card><CardContent className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Running full validation sweep…
          </CardContent></Card>
        )}
        {error && (
          <Card><CardContent className="py-6 text-sm text-destructive">{error}</CardContent></Card>
        )}

        {!loading && !error && (
          <>
            <SummaryCard summary={summary} strategySummary={strategySummary} />

            <Tabs defaultValue="stage1">
              <TabsList className="flex-wrap h-auto">
                <TabsTrigger value="stage1">1. Aggregates</TabsTrigger>
                <TabsTrigger value="stage2">2. Final rows</TabsTrigger>
                <TabsTrigger value="stage3">3. Diagnosis</TabsTrigger>
                <TabsTrigger value="stage4">4. VAT screening</TabsTrigger>
                <TabsTrigger value="stage5">5. DV trace</TabsTrigger>
                <TabsTrigger value="stage6">6. Fallback</TabsTrigger>
              </TabsList>

              <TabsContent value="stage1" className="mt-4">
                <AggregatesTable rows={aggregateRows as unknown as readonly (readonly [string, number, number])[]} allMatch={aggregatesMatch} />
              </TabsContent>

              <TabsContent value="stage2" className="mt-4">
                <Stage2Table rows={stage2} />
              </TabsContent>

              <TabsContent value="stage3" className="mt-4">
                <Stage3Table rows={stage3} />
              </TabsContent>

              <TabsContent value="stage4" className="mt-4">
                <Stage4Table rows={stage4} />
              </TabsContent>

              <TabsContent value="stage5" className="mt-4">
                <Stage5Table rows={stage5} />
              </TabsContent>

              <TabsContent value="stage6" className="mt-4">
                <Stage6Table rows={stage6} />
              </TabsContent>
            </Tabs>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Join diagnostics</CardTitle>
                <CardDescription>Background health checks computed locally.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6 md:grid-cols-2">
                <DiagBlock label="Missing part joins" items={diagnostics.missingPartJoins} />
                <DiagBlock label="Missing VAT joins (final rows)" items={diagnostics.missingVatJoins} />
                <DiagBlock label="Economic data join incomplete (VAT selected, inputs missing)" items={diagnostics.economicDataJoinIncomplete} />
                <DiagBlock label="Economic eval not applicable (no VAT / fallback)" items={diagnostics.economicEvalNotApplicable} />
                <DiagBlock label="MCI input incomplete" items={diagnostics.mciIncomplete} />
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Sub-components
// -----------------------------------------------------------------------------

function StatusBadge({ status }: { status: "PASS" | "WARNING" | "FAIL" }) {
  if (status === "PASS") return <Badge className="bg-green-600 hover:bg-green-700">PASS</Badge>;
  if (status === "WARNING") return <Badge className="bg-amber-500 hover:bg-amber-600">WARNING</Badge>;
  return <Badge variant="destructive">FAIL</Badge>;
}

function SummaryCard({
  summary, strategySummary,
}: {
  summary: { totalFinal: number; finalMatch: number; finalMismatch: number; candidateRows: number; candidateMismatch: number; candidateWarnings: number; dvMismatch: number; aggregatesMatch: boolean; status: "PASS" | "WARNING" | "FAIL" };
  strategySummary: StrategySummaryRow[];
}) {
  return (
    <Card className="border-2">
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <CardTitle className="text-base">Overall validation status</CardTitle>
            <CardDescription>
              Python strategy summary baseline:&nbsp;
              {strategySummary.map((s) => `${s.Count}: ${s.count}`).join("  ·  ")}
            </CardDescription>
          </div>
          <StatusBadge status={summary.status} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 grid-cols-2 md:grid-cols-4 lg:grid-cols-8 text-sm">
          <Stat label="Final rows checked" value={summary.totalFinal} />
          <Stat label="Final matching" value={summary.finalMatch} tone="ok" />
          <Stat label="Final mismatching" value={summary.finalMismatch} tone={summary.finalMismatch ? "bad" : "ok"} />
          <Stat label="Candidate VAT rows" value={summary.candidateRows} />
          <Stat label="Candidate mismatches" value={summary.candidateMismatch} tone={summary.candidateMismatch ? "warn" : "ok"} />
          <Stat label="Candidate audit warnings" value={summary.candidateWarnings} tone={summary.candidateWarnings ? "warn" : "ok"} />
          <Stat label="DV mismatches" value={summary.dvMismatch} tone={summary.dvMismatch ? "warn" : "ok"} />
          <Stat label="Aggregates" value={summary.aggregatesMatch ? "match" : "differ"} tone={summary.aggregatesMatch ? "ok" : "bad"} />
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "ok" | "warn" | "bad" }) {
  const cls = tone === "ok" ? "text-foreground" : tone === "warn" ? "text-amber-600" : tone === "bad" ? "text-destructive" : "text-foreground";
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-2xl font-semibold font-mono ${cls}`}>{value}</div>
    </div>
  );
}

function AggregatesTable({ rows, allMatch }: { rows: readonly (readonly [string, number, number])[]; allMatch: boolean }) {
  return (
    <Card className={allMatch ? "border-2 border-foreground/70" : "border-2 border-destructive/60"}>
      <CardHeader>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <CardTitle className="text-base">Stage 1 — Aggregate counters</CardTitle>
            <CardDescription>Lovable computed vs Python expected (from scenario_results.xlsx).</CardDescription>
          </div>
          <Badge variant={allMatch ? "secondary" : "destructive"}>{allMatch ? "All match" : "Mismatch"}</Badge>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Counter</TableHead>
              <TableHead className="text-right">Lovable computed</TableHead>
              <TableHead className="text-right">Python expected</TableHead>
              <TableHead className="text-center w-20">Match</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([label, c, e]) => {
              const ok = c === e;
              return (
                <TableRow key={label}>
                  <TableCell className="font-medium">{label}</TableCell>
                  <TableCell className="text-right font-mono">{c}</TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">{e}</TableCell>
                  <TableCell className="text-center">{ok ? <CheckCircle2 className="h-4 w-4 inline" /> : <XCircle className="h-4 w-4 text-destructive inline" />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function FilterBar({ q, setQ, onlyMismatch, setOnlyMismatch, mismatchCount }: {
  q: string; setQ: (v: string) => void;
  onlyMismatch: boolean; setOnlyMismatch: (v: boolean) => void;
  mismatchCount: number;
}) {
  return (
    <div className="flex items-center gap-3 flex-wrap mb-3">
      <Input placeholder="Filter part / defect / VAT…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={onlyMismatch} onChange={(e) => setOnlyMismatch(e.target.checked)} />
        Only mismatches <Badge variant="outline" className="text-xs">{mismatchCount}</Badge>
      </label>
    </div>
  );
}

function Stage2Table({ rows }: { rows: Array<{
  part: string; defect_state: string;
  lovableVat: string | null; pythonVat: string | null; vatMatch: boolean;
  lovableStrategy: string | null; pythonStrategy: string | null; strategyMatch: boolean;
  lovableEconomic: string | null; pythonEconomic: string | null; economicMatch: boolean;
  lovableCircularity: string | null; pythonCircularity: string | null; circularityMatch: boolean;
  overallMatch: boolean; mismatchReason: string; presence: string;
}> }) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(false);
  const filtered = rows.filter((r) => {
    if (only && r.overallMatch) return false;
    if (!q) return true;
    const s = q.toLowerCase();
    return [r.part, r.defect_state, r.lovableVat, r.pythonVat].filter(Boolean).some((x) => x!.toLowerCase().includes(s));
  });
  const mismatch = rows.filter((r) => !r.overallMatch).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stage 2 — Final scenario row-by-row</CardTitle>
        <CardDescription>{rows.length} scenarios · {mismatch} mismatch · matched by Part + Defect State (VAT also compared when present).</CardDescription>
      </CardHeader>
      <CardContent>
        <FilterBar q={q} setQ={setQ} onlyMismatch={only} setOnlyMismatch={setOnly} mismatchCount={mismatch} />
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part</TableHead><TableHead>Defect</TableHead>
                <TableHead>Lov VAT</TableHead><TableHead>Py VAT</TableHead><TableHead className="w-8"></TableHead>
                <TableHead>Lov Strategy</TableHead><TableHead>Py Strategy</TableHead><TableHead className="w-8"></TableHead>
                <TableHead>Lov Econ</TableHead><TableHead>Py Econ</TableHead><TableHead className="w-8"></TableHead>
                <TableHead>Lov Circ</TableHead><TableHead>Py Circ</TableHead><TableHead className="w-8"></TableHead>
                <TableHead className="w-12 text-center">All</TableHead>
                <TableHead>Reason</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{r.part}</TableCell>
                  <TableCell>{r.defect_state}</TableCell>
                  <TableCell className={r.vatMatch ? "" : "text-destructive"}>{r.lovableVat ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonVat ?? "—"}</TableCell>
                  <TableCell>{r.vatMatch ? <CheckCircle2 className="h-3 w-3 inline" /> : <XCircle className="h-3 w-3 text-destructive inline" />}</TableCell>
                  <TableCell className={r.strategyMatch ? "" : "text-destructive"}>{r.lovableStrategy ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonStrategy ?? "—"}</TableCell>
                  <TableCell>{r.strategyMatch ? <CheckCircle2 className="h-3 w-3 inline" /> : <XCircle className="h-3 w-3 text-destructive inline" />}</TableCell>
                  <TableCell className={r.economicMatch ? "" : "text-destructive"}>{r.lovableEconomic ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonEconomic ?? "—"}</TableCell>
                  <TableCell>{r.economicMatch ? <CheckCircle2 className="h-3 w-3 inline" /> : <XCircle className="h-3 w-3 text-destructive inline" />}</TableCell>
                  <TableCell className={r.circularityMatch ? "" : "text-destructive"}>{r.lovableCircularity ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonCircularity ?? "—"}</TableCell>
                  <TableCell>{r.circularityMatch ? <CheckCircle2 className="h-3 w-3 inline" /> : <XCircle className="h-3 w-3 text-destructive inline" />}</TableCell>
                  <TableCell className="text-center">{r.overallMatch ? <CheckCircle2 className="h-4 w-4 inline" /> : <XCircle className="h-4 w-4 text-destructive inline" />}</TableCell>
                  <TableCell className="text-xs">{r.mismatchReason}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function Stage3Table({ rows }: { rows: Array<{ part: string; defect_state: string; mismatchType: string; likelySource: string; lovableValue: string; pythonValue: string; suggestedFix: string }> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stage 3 — Mismatch diagnosis</CardTitle>
        <CardDescription>{rows.length} diagnoses · root cause hierarchy applied.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> No mismatches to diagnose.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Part</TableHead><TableHead>Defect</TableHead>
                  <TableHead>Mismatch type</TableHead><TableHead>Likely source</TableHead>
                  <TableHead>Lovable</TableHead><TableHead>Python</TableHead>
                  <TableHead>Suggested fix</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{r.part}</TableCell>
                    <TableCell>{r.defect_state}</TableCell>
                    <TableCell><Badge variant="outline" className="text-xs">{r.mismatchType}</Badge></TableCell>
                    <TableCell className="text-xs font-mono">{r.likelySource}</TableCell>
                    <TableCell className="text-destructive">{r.lovableValue}</TableCell>
                    <TableCell className="text-muted-foreground">{r.pythonValue}</TableCell>
                    <TableCell className="text-xs">{r.suggestedFix}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stage4Table({ rows }: { rows: Array<{ part: string; defect_state: string; vat: string; lovableScreening: string | null; pythonScreening: string | null; match: boolean; severity: "match" | "warning" | "mismatch"; criterionMismatch: string; presence: string }> }) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(true);
  const mismatch = rows.filter((r) => r.severity === "mismatch").length;
  const warnings = rows.filter((r) => r.severity === "warning").length;
  const filtered = rows.filter((r) => {
    if (only && r.severity === "match") return false;
    if (!q) return true;
    const s = q.toLowerCase();
    return [r.part, r.defect_state, r.vat].some((x) => x.toLowerCase().includes(s));
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stage 4 — Candidate VAT screening</CardTitle>
        <CardDescription>{rows.length} candidate rows · {mismatch} mismatch · {warnings} audit warning(s). Candidates do not override final scenarios.</CardDescription>
      </CardHeader>
      <CardContent>
        <FilterBar q={q} setQ={setQ} onlyMismatch={only} setOnlyMismatch={setOnly} mismatchCount={mismatch + warnings} />
        <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part</TableHead><TableHead>Defect</TableHead><TableHead>VAT</TableHead>
                <TableHead>Lov screening</TableHead><TableHead>Py screening</TableHead>
                <TableHead className="w-20 text-center">Status</TableHead>
                <TableHead>Criterion mismatch / fix hint</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.slice(0, 500).map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{r.part}</TableCell>
                  <TableCell>{r.defect_state}</TableCell>
                  <TableCell>{r.vat}</TableCell>
                  <TableCell className={r.severity === "mismatch" ? "text-destructive" : r.severity === "warning" ? "text-amber-600" : ""}>{r.lovableScreening ?? "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonScreening ?? "—"}</TableCell>
                  <TableCell className="text-center">
                    {r.severity === "match" ? <CheckCircle2 className="h-4 w-4 inline" />
                      : r.severity === "warning" ? <AlertTriangle className="h-4 w-4 text-amber-600 inline" />
                      : <XCircle className="h-4 w-4 text-destructive inline" />}
                  </TableCell>
                  <TableCell className="text-xs">{r.criterionMismatch}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length > 500 && (
            <p className="text-xs text-muted-foreground mt-2">Showing first 500 of {filtered.length} rows. Refine the filter to see more.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Stage5Table({ rows }: { rows: Array<{ part: string; defect_state: string; vat: string; decisionVariable: string; lovableValue: string; pythonValue: string; match: boolean; suggestedFix: string }> }) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(true);
  const mismatch = rows.filter((r) => !r.match).length;
  const filtered = rows.filter((r) => {
    if (only && r.match) return false;
    if (!q) return true;
    const s = q.toLowerCase();
    return [r.part, r.defect_state, r.vat, r.decisionVariable].some((x) => x.toLowerCase().includes(s));
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stage 5 — Decision-variable trace</CardTitle>
        <CardDescription>{rows.length} DV comparisons · {mismatch} mismatch.</CardDescription>
      </CardHeader>
      <CardContent>
        <FilterBar q={q} setQ={setQ} onlyMismatch={only} setOnlyMismatch={setOnly} mismatchCount={mismatch} />
        <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part</TableHead><TableHead>Defect</TableHead><TableHead>VAT</TableHead>
                <TableHead>Decision variable</TableHead>
                <TableHead>Lovable</TableHead><TableHead>Python</TableHead>
                <TableHead className="w-12 text-center">Match</TableHead>
                <TableHead>Suggested fix</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{r.part}</TableCell>
                  <TableCell>{r.defect_state}</TableCell>
                  <TableCell>{r.vat}</TableCell>
                  <TableCell className="text-xs">{r.decisionVariable}</TableCell>
                  <TableCell className={r.match ? "" : "text-destructive"}>{r.lovableValue}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonValue}</TableCell>
                  <TableCell className="text-center">{r.match ? <CheckCircle2 className="h-4 w-4 inline" /> : <XCircle className="h-4 w-4 text-destructive inline" />}</TableCell>
                  <TableCell className="text-xs">{r.suggestedFix}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function Stage6Table({ rows }: { rows: Array<{ part: string; defect_state: string; lovableVat: string; pythonVat: string; lovableStrategy: string; pythonStrategy: string; fallbackMatch: boolean; issue: string }> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Stage 6 — Fallback validation</CardTitle>
        <CardDescription>
          {rows.length} fallback scenarios (no VAT passes screening) · final VAT must be None and strategy must be Recycling / Material Recovery.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Part</TableHead><TableHead>Defect</TableHead>
                <TableHead>Lov VAT</TableHead><TableHead>Py VAT</TableHead>
                <TableHead>Lov Strategy</TableHead><TableHead>Py Strategy</TableHead>
                <TableHead className="w-12 text-center">Match</TableHead>
                <TableHead>Issue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell className="font-medium">{r.part}</TableCell>
                  <TableCell>{r.defect_state}</TableCell>
                  <TableCell>{r.lovableVat}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonVat}</TableCell>
                  <TableCell>{r.lovableStrategy}</TableCell>
                  <TableCell className="text-muted-foreground">{r.pythonStrategy}</TableCell>
                  <TableCell className="text-center">{r.fallbackMatch ? <CheckCircle2 className="h-4 w-4 inline" /> : <XCircle className="h-4 w-4 text-destructive inline" />}</TableCell>
                  <TableCell className="text-xs">{r.issue === "—" ? "—" : <span className="text-amber-600 flex items-center gap-1"><AlertTriangle className="h-3 w-3" />{r.issue}</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function DiagBlock({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="space-y-2">
      <div className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-2">
        {label}
        <Badge variant={items.length === 0 ? "secondary" : "destructive"} className="text-xs">{items.length}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">None.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.map((i) => (
            <li key={i} className="border-l-2 border-border pl-3 font-mono text-xs">{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
