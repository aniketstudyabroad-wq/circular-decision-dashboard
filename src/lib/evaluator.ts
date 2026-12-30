// Pure evaluation engine for the industrial rotating assembly circular strategy model.
// Inputs are plain rows already fetched from Supabase tables.

export type DefectStateRow = { part: string | null; defect_state: string | null; defect_attribute: string | null; output: string | null };
export type VatCapRow = { vat: string | null; vat_capability_attribute: string | null; value: string | null };
export type VatMapRow = { defect_attribute: string | null; screening_criterion: string | null; required_vat_capability: string | null; trace_reason: string | null };
export type VatFeasRow = { vat: string | null; implementation_feasible: string | null };
export type DvMapRow = { defect_attribute: string | null; decision_variable: string | null; required_vat_capability: string | null; trace_reason: string | null };
export type PartInputRow = {
  part: string | null;
  mass_m_kg: number | null;
  baseline_virgin_feedstock_kg: number | null;
  recycling_recovery_rate: number | null;
  unrecoverable_eol_fraction: number | null;
  new_subpart_replacement_cost: number | null;
  new_replacement_mass_kg: number | null;
};
export type VatProcessRow = {
  vat: string | null;
  vat_process_cost: number | null;
  virgin_material_input_factor_of_m: number | null;
  fixed_material_input_kg: number | null;
  process_waste_factor_of_m: number | null;
  fixed_process_waste_kg: number | null;
  material_input_counts_as_v: string | null;
};
export type StrategyUtilRow = { circular_strategy: string | null; utility_factor_x: number | null };

export type GateOutcome = "Keep" | "Drop";
export type DvOutput = "Pass" | "Fail" | "N/A" | "Low" | "Medium" | "High";
export type Strategy =
  | "Remanufacturing Integration"
  | "Recycling / Material Recovery";

export interface DvResult {
  decision_variable: string;
  output: DvOutput;
  triggered: string[];
  reason: string;
}

export interface VatEvaluation {
  vat: string;
  screening: { treatment: GateOutcome; restoration: GateOutcome; feasibility: GateOutcome; overall: "Pass" | "Fail" };
  failedGate: string;
  dvs: DvResult[];
  technicalPass: number;
  technicalFail: number;
  correctedTriggered: number;
  enabledStrategy: Strategy;
  economic: { cost_advantage: number | null; result: "Economically justified" | "Not economically justified" | "Data insufficient" | "Not applicable" };
  mci: {
    baseline: number | null;
    vatRoute: number | null;
    delta: number | null;
    result: "Circularity improved" | "Circularity reduced" | "No circularity change" | "Data insufficient";
  };
  traceReason: string;
}

export interface EvaluationOutput {
  activeAttributes: string[];
  noActiveFallback: boolean;
  evaluations: VatEvaluation[];
  recommended: VatEvaluation | null;
  /** Part inputs used for this scenario (for recycling fallback economic/MCI). */
  partInput: PartInputRow | null;
}

const isYes = (v: string | null | undefined) => (v ?? "").trim().toLowerCase() === "yes";

/** Technical DVs as stored in decision_variable_mapping (Pass/Fail outputs). */
export const TECH_DVS = [
  "Functional Recovery pass/fail",
  "Structural Integrity Condition pass/fail",
  "Geometric Compatibility pass/fail",
] as const;

const STRUCTURAL_DV = "Structural Integrity Condition pass/fail";
const RESTORATION_DV = "Remaining restoration requirement";

/** UI-only labels; strategy logic uses mapped DB names above. */
export const DECISION_VARIABLE_DISPLAY_LABELS: Record<string, string> = {
  "Functional Recovery pass/fail": "Functional Recovery",
  "Structural Integrity Condition pass/fail": "Structural Integrity Condition",
  "Geometric Compatibility pass/fail": "Geometric Compatibility",
  [RESTORATION_DV]: RESTORATION_DV,
};

export function decisionVariableDisplayLabel(decisionVariable: string): string {
  return DECISION_VARIABLE_DISPLAY_LABELS[decisionVariable] ?? decisionVariable;
}

export const DASHBOARD_TRACE_DECISION_VARIABLES = [...TECH_DVS, RESTORATION_DV] as const;

export interface EvaluatorData {
  defectStateMapping: DefectStateRow[];
  vatCapabilities: VatCapRow[];
  vatMappingAttributes: VatMapRow[];
  vatFeasibility: VatFeasRow[];
  decisionVariableMapping: DvMapRow[];
  partInput?: PartInputRow | null;
  vatProcessInput: VatProcessRow[];
  strategyUtility: StrategyUtilRow[];
}

export function evaluate(part: string, defectState: string, data: EvaluatorData): EvaluationOutput {
  // Baseline MCI inputs
  const part_input = data.partInput;
  const M = part_input?.mass_m_kg ?? null;
  const baselineV = part_input?.baseline_virgin_feedstock_kg ?? null;
  const unrecoverableEol = part_input?.unrecoverable_eol_fraction ?? null;
  const baselineW = M != null && unrecoverableEol != null ? M * unrecoverableEol : null;
  const baselineMci =
    M != null && M > 0 && baselineV != null && baselineW != null
      ? Math.max(0, 1 - ((baselineV + baselineW) / (2 * M)) * 0.9)
      : null;

  // 1. Active defect attributes
  const activeAttributes = data.defectStateMapping
    .filter((r) => r.part === part && r.defect_state === defectState && isYes(r.output) && r.defect_attribute)
    .map((r) => r.defect_attribute as string);

  if (activeAttributes.length === 0) {
    return {
      activeAttributes: [],
      noActiveFallback: true,
      evaluations: [],
      partInput: data.partInput ?? null,
      recommended: {
        vat: "—",
        screening: { treatment: "Drop", restoration: "Drop", feasibility: "Drop", overall: "Fail" },
        failedGate: "No active defect attributes",
        dvs: [],
        technicalPass: 0,
        technicalFail: 0,
        correctedTriggered: 0,
        enabledStrategy: "Recycling / Material Recovery",
        economic: { cost_advantage: null, result: "Not applicable" },
        mci: { baseline: baselineMci, vatRoute: baselineMci, delta: baselineMci != null ? 0 : null, result: "No circularity change" },
        traceReason: "No active defect attributes — defaulted to Recycling / Material Recovery.",
      },
    };
  }

  // Group all VATs
  const vatNames = Array.from(
    new Set(data.vatCapabilities.map((r) => r.vat).filter((v): v is string => !!v))
  );

  const capsByVat = new Map<string, Map<string, string>>();
  for (const r of data.vatCapabilities) {
    if (!r.vat || !r.vat_capability_attribute) continue;
    if (!capsByVat.has(r.vat)) capsByVat.set(r.vat, new Map());
    capsByVat.get(r.vat)!.set(r.vat_capability_attribute, r.value ?? "");
  }

  const feasByVat = new Map(
    data.vatFeasibility.filter((r) => r.vat).map((r) => [r.vat as string, r.implementation_feasible ?? ""])
  );

  const procByVat = new Map(
    data.vatProcessInput.filter((r) => r.vat).map((r) => [r.vat as string, r])
  );

  const utilityByStrategy = new Map(
    data.strategyUtility.filter((r) => r.circular_strategy).map((r) => [r.circular_strategy as string, r.utility_factor_x])
  );

  const evaluations: VatEvaluation[] = vatNames.map((vat) => {
    const caps = capsByVat.get(vat) ?? new Map<string, string>();
    const capYes = (cap: string) => isYes(caps.get(cap));

    // ---- Treatment applicability ----
    const treatRows = data.vatMappingAttributes.filter(
      (r) =>
        r.screening_criterion === "Treatment applicability" &&
        r.defect_attribute &&
        activeAttributes.includes(r.defect_attribute) &&
        r.required_vat_capability
    );
    const treatment: GateOutcome = treatRows.every((r) => capYes(r.required_vat_capability!)) ? "Keep" : "Drop";

    // ---- Restoration sufficiency ----
    const restRows = data.vatMappingAttributes.filter(
      (r) =>
        r.screening_criterion === "Restoration sufficiency" &&
        r.defect_attribute &&
        activeAttributes.includes(r.defect_attribute) &&
        r.required_vat_capability
    );
    const restoration: GateOutcome =
      restRows.length === 0 ? "Keep" : restRows.every((r) => capYes(r.required_vat_capability!)) ? "Keep" : "Drop";

    // ---- Implementation feasibility ----
    const feasibility: GateOutcome = isYes(feasByVat.get(vat)) ? "Keep" : "Drop";

    const overall: "Pass" | "Fail" =
      treatment === "Keep" && restoration === "Keep" && feasibility === "Keep" ? "Pass" : "Fail";
    const failedGate =
      treatment === "Drop"
        ? "Treatment applicability"
        : restoration === "Drop"
        ? "Restoration sufficiency"
        : feasibility === "Drop"
        ? "Implementation feasibility"
        : "—";

    // ---- Decision-variable evaluation ----
    const dvNames = Array.from(
      new Set([
        ...data.decisionVariableMapping.map((r) => r.decision_variable).filter(Boolean),
        RESTORATION_DV,
      ] as string[])
    );

    const dvs: DvResult[] = dvNames.map((dv) => {
      const rows = data.decisionVariableMapping.filter(
        (r) => r.decision_variable === dv && r.defect_attribute && activeAttributes.includes(r.defect_attribute)
      );
      const triggered = rows.map((r) => r.defect_attribute as string);

      if (rows.length === 0) {
        return { decision_variable: dv, output: "N/A", triggered: [], reason: "No active attributes triggered this DV." };
      }

      if (dv === RESTORATION_DV) {
        const total = rows.length;
        const supported = rows.filter((r) => r.required_vat_capability && capYes(r.required_vat_capability)).length;
        const ratio = supported / total;
        const output: DvOutput = ratio === 1 ? "Low" : ratio >= 0.4 ? "Medium" : "High";
        return {
          decision_variable: dv,
          output,
          triggered,
          reason: `${supported}/${total} restoration capabilities supported (ratio ${ratio.toFixed(2)}).`,
        };
      }

      const allSupported = rows.every((r) => r.required_vat_capability && capYes(r.required_vat_capability));
      return {
        decision_variable: dv,
        output: allSupported ? "Pass" : "Fail",
        triggered,
        reason: allSupported
          ? "All triggered required capabilities are supported."
          : "One or more triggered required capabilities are not supported.",
      };
    });

    const techDvs = dvs.filter((d) => (TECH_DVS as readonly string[]).includes(d.decision_variable));
    const technicalPass = techDvs.filter((d) => d.output === "Pass").length;
    const technicalFail = techDvs.filter((d) => d.output === "Fail").length;

    const triggeredTechDvs = techDvs.filter((d) => d.output !== "N/A");
    const triggeredCount = triggeredTechDvs.length;
    const passedTriggeredCount = triggeredTechDvs.filter((d) => d.output === "Pass").length;
    const allTriggeredPass = triggeredCount >= 1 && passedTriggeredCount === triggeredCount;

    const restorationDv = dvs.find((d) => d.decision_variable === RESTORATION_DV);
    const restorationOutput = restorationDv?.output ?? "N/A";
    const restorationLowOrNA = restorationOutput === "Low" || restorationOutput === "N/A";

    // corrected_triggered_attribute_count
    const correctedSet = new Set<string>();
    for (const r of data.decisionVariableMapping) {
      if (!r.defect_attribute || !activeAttributes.includes(r.defect_attribute)) continue;
      if (!r.required_vat_capability || !capYes(r.required_vat_capability)) continue;
      correctedSet.add(r.defect_attribute);
    }
    const correctedTriggered = correctedSet.size;

    // ---- New Binary Strategy Cascade ----
    let enabledStrategy: Strategy;
    if (allTriggeredPass && restorationLowOrNA) {
      enabledStrategy = "Remanufacturing Integration";
    } else {
      enabledStrategy = "Recycling / Material Recovery";
    }

    // ---- Economic & MCI (Recycling fallback for ANY final Recycling route) ----
    let costAdvantage: number | null = null;
    let econResult: VatEvaluation["economic"]["result"] = "Not applicable";
    let vatRouteMci: number | null = null;
    let mciDelta: number | null = null;
    let mciResult: VatEvaluation["mci"]["result"] = "Data insufficient";

    if (enabledStrategy === "Recycling / Material Recovery") {
      costAdvantage = null;
      econResult = "Not applicable";
      vatRouteMci = baselineMci;
      mciDelta = baselineMci != null ? 0 : null;
      mciResult = "No circularity change";
    } else {
      const proc = procByVat.get(vat);
      const newCost = part_input?.new_subpart_replacement_cost ?? null;
      const procCost = proc?.vat_process_cost ?? null;
      if (newCost != null && procCost != null) {
        costAdvantage = newCost - procCost;
        econResult = costAdvantage > 0 ? "Economically justified" : "Not economically justified";
      }

      const utilityX = utilityByStrategy.get(enabledStrategy);
      if (
        M != null &&
        M > 0 &&
        proc &&
        baselineMci != null &&
        baselineW != null &&
        utilityX != null &&
        utilityX > 0
      ) {
        const vMaterial = isYes(proc.material_input_counts_as_v)
          ? M * (proc.virgin_material_input_factor_of_m ?? 0) + (proc.fixed_material_input_kg ?? 0)
          : 0;
        const wWaste =
          M * (proc.process_waste_factor_of_m ?? 0) + (proc.fixed_process_waste_kg ?? 0) + baselineW;
        const lfi = (vMaterial + wWaste) / (2 * M);
        vatRouteMci = Math.max(0, 1 - lfi * (0.9 / utilityX));
        mciDelta = vatRouteMci - baselineMci;
        mciResult =
          mciDelta > 0 ? "Circularity improved" : mciDelta < 0 ? "Circularity reduced" : "No circularity change";
      }
    }

    const traceReason =
      overall === "Pass"
        ? enabledStrategy === "Remanufacturing Integration"
          ? "Functional recovery, safety, compatibility, and low restoration burden support remanufacturing integration"
          : "Part condition supports recycling fallback"
        : `Failed at ${failedGate}; fallback strategy ${enabledStrategy}.`;

    return {
      vat,
      screening: { treatment, restoration, feasibility, overall },
      failedGate,
      dvs,
      technicalPass,
      technicalFail,
      correctedTriggered,
      enabledStrategy,
      economic: { cost_advantage: costAdvantage, result: econResult },
      mci: { baseline: baselineMci, vatRoute: vatRouteMci, delta: mciDelta, result: mciResult },
      traceReason,
    };
  });

  // Ranking: passed first, then by strategy priority, MCI delta, economic.
  const strategyRank: Record<Strategy, number> = {
    "Remanufacturing Integration": 0,
    "Recycling / Material Recovery": 1,
  };
  const sorted = [...evaluations].sort((a, b) => {
    const passDiff = (a.screening.overall === "Pass" ? 0 : 1) - (b.screening.overall === "Pass" ? 0 : 1);
    if (passDiff !== 0) return passDiff;
    const sDiff = strategyRank[a.enabledStrategy] - strategyRank[b.enabledStrategy];
    if (sDiff !== 0) return sDiff;
    const mciDiff = (b.mci.delta ?? -Infinity) - (a.mci.delta ?? -Infinity);
    if (mciDiff !== 0) return mciDiff;
    return (b.economic.cost_advantage ?? -Infinity) - (a.economic.cost_advantage ?? -Infinity);
  });

  const passing = sorted.filter((e) => e.screening.overall === "Pass");
  const recommended: VatEvaluation =
    passing.length > 0
      ? passing[0]
      : createFallbackVatEvaluation(
          null,
          "No VAT passed screening; recycling fallback selected.",
          data.partInput ?? null
        );

  return {
    activeAttributes,
    noActiveFallback: false,
    evaluations: sorted,
    recommended,
    partInput: data.partInput ?? null,
  };
}

/** Maps defect_state_mapping part labels to part_input_data keys when they differ. */
export function resolvePartForInput(part: string): string {
  if (part === "Component E (Rotating Wheel 1)") return "Impeller / Rotating Wheel 1";
  return part;
}

/** Recycling fallback (vat = None): no VAT process lookup; MCI delta = 0 vs part baseline. */
export function computeFallbackEconomicMci(partInput?: PartInputRow | null): {
  economic: VatEvaluation["economic"];
  mci: VatEvaluation["mci"];
} {
  const M = partInput?.mass_m_kg ?? null;
  const baselineV = partInput?.baseline_virgin_feedstock_kg ?? null;
  const unrecoverableEol = partInput?.unrecoverable_eol_fraction ?? null;
  const baselineW = M != null && unrecoverableEol != null ? M * unrecoverableEol : null;
  const baselineMci =
    M != null && M > 0 && baselineV != null && baselineW != null
      ? Math.max(0, 1 - ((baselineV + baselineW) / (2 * M)) * 0.9)
      : null;

  return {
    economic: { cost_advantage: null, result: "Not applicable" },
    mci: {
      baseline: baselineMci,
      vatRoute: baselineMci,
      delta: baselineMci != null ? 0 : null,
      result: "No circularity change",
    },
  };
}

export type FinalScenarioRow = {
  part: string;
  defect_state: string;
  vat: string;
  computed: VatEvaluation;
};

const FALLBACK_SCREENING: VatEvaluation["screening"] = {
  treatment: "Drop",
  restoration: "Drop",
  feasibility: "Drop",
  overall: "Fail",
};

/** Python-equivalent final row when no VAT is selected (no active attrs or zero screening passes). */
export function createFallbackVatEvaluation(
  source: VatEvaluation | null,
  traceReason: string,
  partInput?: PartInputRow | null
): VatEvaluation {
  const fallbackMetrics = computeFallbackEconomicMci(partInput);
  const base = source ?? {
    vat: "None",
    screening: FALLBACK_SCREENING,
    failedGate: "No VAT passed screening",
    dvs: [],
    technicalPass: 0,
    technicalFail: 0,
    correctedTriggered: 0,
    enabledStrategy: "Recycling / Material Recovery" as Strategy,
    traceReason,
  };

  return {
    ...base,
    vat: "None",
    screening: FALLBACK_SCREENING,
    failedGate: base.failedGate === "—" ? "No VAT passed screening" : base.failedGate,
    enabledStrategy: "Recycling / Material Recovery",
    economic: fallbackMetrics.economic,
    mci: fallbackMetrics.mci,
    traceReason,
  };
}

/**
 * Projects evaluator output to Python final scenario rows (not every VAT candidate).
 * Failed VAT attempts are excluded; fallback scenarios use vat = "None".
 */
export function toFinalScenarioRows(
  part: string,
  defect_state: string,
  result: EvaluationOutput
): FinalScenarioRow[] {
  const row = (vat: string, computed: VatEvaluation): FinalScenarioRow => ({
    part,
    defect_state,
    vat,
    computed,
  });

  // Case A: no active attributes
  if (result.noActiveFallback) {
    return [
      row(
        "None",
        createFallbackVatEvaluation(
          result.recommended,
          "No active defect attributes; recycling fallback selected.",
          result.partInput
        )
      ),
    ];
  }

  const passing = result.evaluations.filter((e) => e.screening.overall === "Pass");

  // Case B: one or more VATs passed screening
  if (passing.length > 0) {
    return passing.map((e) => row(e.vat, e));
  }

  // Case C: zero VATs passed screening
  return [
    row(
      "None",
      createFallbackVatEvaluation(
        null,
        "No VAT passed screening; recycling fallback selected.",
        result.partInput
      )
    ),
  ];
}
