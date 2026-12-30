import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
import { Play, CheckCircle2, AlertCircle, Activity, Recycle, TrendingUp, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  evaluate,
  decisionVariableDisplayLabel,
  DASHBOARD_TRACE_DECISION_VARIABLES,
  toFinalScenarioRows,
  type EvaluationOutput,
  type EvaluatorData,
  type FinalScenarioRow,
  type VatEvaluation,
} from "@/lib/evaluator";

/** Picks the dashboard final row; when zero VATs pass, always use the None row. */
function pickPrimaryFinalRow(
  result: EvaluationOutput,
  rows: FinalScenarioRow[]
): FinalScenarioRow | null {
  if (rows.length === 0) return null;
  const screeningPassCount = result.evaluations.filter((e) => e.screening.overall === "Pass").length;
  if (screeningPassCount === 0) {
    return rows.find((r) => r.vat === "None") ?? rows[0];
  }
  const passingVats = new Set(
    result.evaluations.filter((e) => e.screening.overall === "Pass").map((e) => e.vat)
  );
  return rows.find((r) => passingVats.has(r.vat)) ?? rows[0];
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Industrial Rotating Assembly Circular Strategy Evaluator" },
      {
        name: "description",
        content:
          "Defect-state based VAT screening, circular strategy enablement, economic justification, and MCI evaluation.",
      },
    ],
  }),
  component: Dashboard,
});

const fmtNum = (n: number | null | undefined, digits = 2) =>
  n == null || Number.isNaN(n) ? "—" : n.toFixed(digits);
const fmtCurrency = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? "—" : `${n >= 0 ? "+" : "−"} €${Math.abs(n).toFixed(0)}`;

/** Hard-coded final card when no VAT passes screening (never candidate-level values). */
const RECYCLING_FALLBACK_CARD = {
  enabledStrategy: "Recycling / Material Recovery",
  selectedVat: "None / N/A",
  screening: "No VAT passed",
  economic: "Not applicable",
  mciDelta: "0.000",
  circularity: "No circularity change",
  traceReason: "No VAT passed screening; recycling fallback selected",
} as const;

type FinalCardDisplay = {
  enabledStrategy: string;
  selectedVat: string;
  screening: string;
  economic: string;
  mciDelta: string;
  circularity: string;
  traceReason: string;
};

function buildFinalCardDisplay(
  isRecyclingFallback: boolean,
  finalRow: FinalScenarioRow,
  finalRecommendation: VatEvaluation
): FinalCardDisplay {
  if (isRecyclingFallback) {
    return { ...RECYCLING_FALLBACK_CARD };
  }
  const vatLabel =
    finalRow.vat === "None" || finalRow.vat === "—" ? "None / N/A" : finalRow.vat;
  return {
    enabledStrategy: finalRecommendation.enabledStrategy,
    selectedVat: vatLabel,
    screening: finalRecommendation.screening.overall,
    economic:
      finalRecommendation.economic.cost_advantage != null
        ? fmtCurrency(finalRecommendation.economic.cost_advantage)
        : finalRecommendation.economic.result,
    mciDelta: fmtNum(finalRecommendation.mci.delta, 3),
    circularity: finalRecommendation.mci.result,
    traceReason: finalRecommendation.traceReason,
  };
}

function Dashboard() {
  const [parts, setParts] = useState<string[]>([]);
  const [defectStates, setDefectStates] = useState<string[]>([]);
  const [selectedPart, setSelectedPart] = useState<string>("");
  const [selectedDefect, setSelectedDefect] = useState<string>("");
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<EvaluationOutput | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load distinct parts and defect states
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("defect_state_mapping")
        .select("part, defect_state");
      if (error) {
        setError(error.message);
      } else if (data) {
        setParts(Array.from(new Set(data.map((r) => r.part).filter((v): v is string => !!v))).sort());
      }
      setLoadingOptions(false);
    })();
  }, []);

  // Load defect states when part changes
  useEffect(() => {
    if (!selectedPart) return setDefectStates([]);
    (async () => {
      const { data } = await supabase
        .from("defect_state_mapping")
        .select("defect_state")
        .eq("part", selectedPart);
      setDefectStates(
        Array.from(new Set((data ?? []).map((r) => r.defect_state).filter((v): v is string => !!v))).sort()
      );
      setSelectedDefect("");
    })();
  }, [selectedPart]);

  const runEvaluation = async () => {
    if (!selectedPart || !selectedDefect) return;
    setRunning(true);
    setError(null);
    try {
      const [
        defectMap,
        vatCaps,
        vatMap,
        vatFeas,
        dvMap,
        partInputArr,
        vatProc,
        stratUtil,
      ] = await Promise.all([
        supabase.from("defect_state_mapping").select("part, defect_state, defect_attribute, output"),
        supabase.from("vat_capabilities").select("vat, vat_capability_attribute, value"),
        supabase.from("vat_mapping_attributes").select("defect_attribute, screening_criterion, required_vat_capability, trace_reason"),
        supabase.from("vat_implementation_feasibility").select("vat, implementation_feasible"),
        supabase.from("decision_variable_mapping").select("defect_attribute, decision_variable, required_vat_capability, trace_reason"),
        supabase
          .from("part_input_data")
          .select("part, mass_m_kg, baseline_virgin_feedstock_kg, recycling_recovery_rate, unrecoverable_eol_fraction, new_subpart_replacement_cost, new_replacement_mass_kg")
          .eq("part", selectedPart)
          .maybeSingle(),
        supabase.from("vat_process_input").select("vat, vat_process_cost, virgin_material_input_factor_of_m, fixed_material_input_kg, process_waste_factor_of_m, fixed_process_waste_kg, material_input_counts_as_v"),
        supabase.from("strategy_utility_assumptions").select("circular_strategy, utility_factor_x"),
      ]);

      const firstErr =
        defectMap.error || vatCaps.error || vatMap.error || vatFeas.error || dvMap.error || vatProc.error || stratUtil.error;
      if (firstErr) throw firstErr;

      const data: EvaluatorData = {
        defectStateMapping: defectMap.data ?? [],
        vatCapabilities: vatCaps.data ?? [],
        vatMappingAttributes: vatMap.data ?? [],
        vatFeasibility: vatFeas.data ?? [],
        decisionVariableMapping: dvMap.data ?? [],
        partInput: partInputArr.data ?? null,
        vatProcessInput: vatProc.data ?? [],
        strategyUtility: stratUtil.data ?? [],
      };

      setResult(evaluate(selectedPart, selectedDefect, data));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const finalProjection = useMemo(() => {
    if (!result || !selectedPart || !selectedDefect) return null;
    const rows = toFinalScenarioRows(selectedPart, selectedDefect, result);
    const finalRow = pickPrimaryFinalRow(result, rows);
    const finalRecommendation = finalRow?.computed ?? null;
    const screeningPassCount = result.evaluations.filter((e) => e.screening.overall === "Pass").length;
    const isRecyclingFallback =
      result.noActiveFallback || screeningPassCount === 0 || finalRow?.vat === "None";
    return {
      rows,
      finalRow,
      finalRecommendation,
      isRecyclingFallback,
      debug: {
        rawCandidateCount: result.evaluations.length,
        screeningPassCount,
        finalRowCount: rows.length,
        finalRowsVatList: rows.map((r) => r.vat),
        selectedFinalVat: finalRow?.vat ?? null,
        selectedFinalScreening: finalRecommendation?.screening.overall ?? null,
        selectedFinalStrategy: finalRecommendation?.enabledStrategy ?? null,
        selectedComputedVat: finalRecommendation?.vat ?? null,
      },
    };
  }, [result, selectedPart, selectedDefect]);

  const finalRow = finalProjection?.finalRow ?? null;
  const finalRecommendation = finalProjection?.finalRecommendation ?? null;
  const isRecyclingFallback = finalProjection?.isRecyclingFallback ?? false;

  const finalCardDisplay = useMemo((): FinalCardDisplay | null => {
    if (!finalRow || !finalRecommendation || !finalProjection) return null;
    return buildFinalCardDisplay(isRecyclingFallback, finalRow, finalRecommendation);
  }, [finalRow, finalRecommendation, finalProjection, isRecyclingFallback]);

  const finalScenarioSummary = useMemo(() => {
    if (!finalCardDisplay) return null;
    return {
      enabledStrategy: finalCardDisplay.enabledStrategy,
      selectedVat: finalCardDisplay.selectedVat,
      screening: finalCardDisplay.screening,
      finalSource: isRecyclingFallback
        ? "Recycling fallback projection (no VAT passed screening)"
        : "Passing VAT final scenario projection",
    };
  }, [finalCardDisplay, isRecyclingFallback]);

  /**
   * Candidate-level counts for audit only — screening-pass candidates only.
   * When zero pass, no strategy count cards are shown.
   */
  const candidateAuditStats = useMemo(() => {
    if (!result) return null;
    const evals = result.evaluations;
    const screeningPassCount = evals.filter((e) => e.screening.overall === "Pass").length;
    const passingEvals = evals.filter((e) => e.screening.overall === "Pass");
    if (screeningPassCount === 0) {
      return {
        kind: "nonePassed" as const,
        screeningPassCount: 0,
      };
    }
    return {
      kind: "counts" as const,
      screeningPassCount,
      stats: [
        {
          label: "Remanufacturing Integration",
          value: passingEvals.filter((e) => e.enabledStrategy === "Remanufacturing Integration").length,
          icon: Recycle,
        },
        {
          label: "Recycling / Material Recovery",
          value: passingEvals.filter((e) => e.enabledStrategy === "Recycling / Material Recovery").length,
          icon: Recycle,
        },
        {
          label: "Economic Justified",
          value: passingEvals.filter((e) => e.economic.result === "Economically justified").length,
          icon: TrendingUp,
        },
        {
          label: "Circularity Improved",
          value: passingEvals.filter((e) => e.mci.result === "Circularity improved").length,
          icon: TrendingUp,
        },
      ],
    };
  }, [result]);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-6 py-10 space-y-8">
        {/* Header */}
        <header className="border-b border-border pb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground mb-3">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-foreground" />
              Circular Strategy Engine
            </div>
            <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-foreground">
              Industrial Rotating Assembly circular strategy evaluator
            </h1>
            <p className="mt-2 text-sm md:text-base text-muted-foreground max-w-3xl">
              Defect-state based VAT screening, binary circular strategy enablement (Remanufacturing Integration vs Recycling / Material Recovery), economic justification, and MCI evaluation.
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/validation">Validation</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin">Admin / Import</Link>
            </Button>
          </div>
        </header>

        {/* Scenario Input */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Scenario Input</CardTitle>
            <CardDescription>Select a part and observed defect state to run the evaluator.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <div className="space-y-2">
                <Label>Part</Label>
                <Select value={selectedPart} onValueChange={setSelectedPart} disabled={loadingOptions}>
                  <SelectTrigger><SelectValue placeholder={loadingOptions ? "Loading…" : (parts.length ? "Select part" : "No parts imported")} /></SelectTrigger>
                  <SelectContent>
                    {parts.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Defect state</Label>
                <Select value={selectedDefect} onValueChange={setSelectedDefect} disabled={!selectedPart || defectStates.length === 0}>
                  <SelectTrigger><SelectValue placeholder={!selectedPart ? "Select a part first" : "Select defect state"} /></SelectTrigger>
                  <SelectContent>
                    {defectStates.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={runEvaluation} disabled={!selectedPart || !selectedDefect || running}>
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Run evaluation
              </Button>
            </div>
            {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>

        {!result && (
          <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">
            {loadingOptions ? "Loading data…" : "Select a part and defect state, then run the evaluator."}
          </CardContent></Card>
        )}

        {result && finalCardDisplay && finalRow && finalRecommendation && (
          <>
            <section>
              <h2 className="text-lg font-semibold text-foreground mb-3">Final scenario recommendation</h2>
              {finalScenarioSummary && (
                <div className="grid gap-3 grid-cols-2 md:grid-cols-4 mb-4">
                  {[
                    { label: "Enabled circular strategy", value: finalScenarioSummary.enabledStrategy },
                    { label: "Selected VAT", value: finalScenarioSummary.selectedVat },
                    { label: "Overall screening", value: finalScenarioSummary.screening },
                    { label: "Final source", value: finalScenarioSummary.finalSource },
                  ].map((item) => (
                    <Card key={item.label} className="bg-card border-foreground/30">
                      <CardContent className="pt-4 pb-4">
                        <div className="text-xs uppercase tracking-wider text-muted-foreground">{item.label}</div>
                        <div className="text-sm font-semibold text-foreground mt-1 leading-snug">{item.value}</div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
              <Card className="border-2 border-foreground/80 bg-card shadow-lg">
              <CardHeader>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <CardTitle className="text-xl">Final scenario result</CardTitle>
                  <Badge variant="outline" className="border-foreground text-foreground">
                    {isRecyclingFallback ? "Recycling fallback" : "Screening pass"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid gap-6 md:grid-cols-3">
                  {[
                    { label: "Enabled circular strategy", value: finalCardDisplay.enabledStrategy },
                    { label: "Selected VAT", value: finalCardDisplay.selectedVat },
                    { label: "Overall VAT screening", value: finalCardDisplay.screening },
                    { label: "Economic result", value: finalCardDisplay.economic },
                    { label: "MCI delta", value: finalCardDisplay.mciDelta },
                    { label: "Circularity result", value: finalCardDisplay.circularity },
                    { label: "Trace reason", value: finalCardDisplay.traceReason },
                  ].map((f) => (
                    <div key={f.label} className="space-y-1 border-l-2 border-border pl-4">
                      <div className="text-xs uppercase tracking-wider text-muted-foreground">{f.label}</div>
                      <div className="text-lg font-semibold text-foreground">{f.value}</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            </section>

            {/* Decision Trace (final scenario only; hidden for recycling fallback) */}
            {!isRecyclingFallback && (
              <section>
                <h2 className="text-lg font-semibold text-foreground mb-1">Decision Trace</h2>
                <p className="text-sm text-muted-foreground mb-4">Final scenario VAT: {finalCardDisplay.selectedVat}</p>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {finalRecommendation.dvs
                    .filter((d) =>
                      (DASHBOARD_TRACE_DECISION_VARIABLES as readonly string[]).includes(d.decision_variable)
                    )
                    .map((t) => (
                      <Card key={t.decision_variable}>
                        <CardHeader className="pb-3">
                          <div className="flex items-start justify-between gap-2">
                            <CardTitle className="text-sm">{decisionVariableDisplayLabel(t.decision_variable)}</CardTitle>
                            <Badge variant={t.output === "Pass" || t.output === "Low" ? "secondary" : "outline"} className="text-xs">
                              {t.output}
                            </Badge>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm">
                          <div>
                            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Triggered attributes</div>
                            <div className="flex flex-wrap gap-1">
                              {t.triggered.length === 0 ? (
                                <span className="text-xs text-muted-foreground">None</span>
                              ) : (
                                t.triggered.map((a) => (
                                  <Badge key={a} variant="outline" className="text-xs font-normal">{a}</Badge>
                                ))
                              )}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-1">Trace reason</div>
                            <p className="text-sm text-foreground/80 leading-relaxed">{t.reason}</p>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                </div>
              </section>
            )}

            {/* Trace Details (final scenario only) */}
            {!isRecyclingFallback && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Trace Details</CardTitle>
                  <CardDescription>Final scenario VAT: {finalCardDisplay.selectedVat}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    <TraceBlock label="Active defect attributes" items={result.activeAttributes} />
                    <TraceBlock
                      label="Treatment applicability"
                      items={[`Gate: ${finalRecommendation.screening.treatment}`]}
                    />
                    <TraceBlock
                      label="Restoration sufficiency"
                      items={[`Gate: ${finalRecommendation.screening.restoration}`]}
                    />
                    <TraceBlock
                      label="Implementation feasibility"
                      items={[`Gate: ${finalRecommendation.screening.feasibility}`]}
                    />
                    <div className="grid grid-cols-3 gap-3 md:col-span-2 lg:col-span-3">
                      <Metric label="Technical Pass" value={String(finalRecommendation.technicalPass)} />
                      <Metric label="Technical Fail" value={String(finalRecommendation.technicalFail)} />
                      <Metric label="Corrected Attributes" value={String(finalRecommendation.correctedTriggered)} />
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Candidate VAT audit — below final card; not the final recommendation */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Candidate VAT audit — not final recommendation</CardTitle>
                <CardDescription>
                  Ranked candidate VAT evaluations for audit only. The final scenario recommendation above is
                  independent of this table.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground mb-4">
                  This table is an audit of all evaluated VAT candidates. Failed candidates do not determine the
                  final circular strategy.
                </p>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12">Rank</TableHead>
                        <TableHead>VAT</TableHead>
                        <TableHead>Screening</TableHead>
                        <TableHead>Failed gate</TableHead>
                        <TableHead>Candidate strategy (audit)</TableHead>
                        <TableHead>Economic</TableHead>
                        <TableHead>MCI Δ</TableHead>
                        <TableHead>Trace reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.evaluations.map((r, idx) => {
                        const screeningFailed = r.screening.overall === "Fail";
                        return (
                        <TableRow
                          key={r.vat}
                          className={screeningFailed ? "opacity-60 bg-muted/30" : undefined}
                        >
                          <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                          <TableCell className="font-medium">
                            {r.vat}
                            {screeningFailed && (
                              <span className="ml-2 text-xs text-muted-foreground">(not selected)</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.screening.overall === "Pass" ? "secondary" : "outline"} className="text-xs gap-1">
                              {screeningFailed && <AlertCircle className="h-3 w-3" />}
                              {screeningFailed ? "Fail — excluded" : r.screening.overall}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{r.failedGate}</TableCell>
                          <TableCell>
                            {screeningFailed ? "Not enabled — failed screening" : r.enabledStrategy}
                          </TableCell>
                          <TableCell className="font-mono">{fmtCurrency(r.economic.cost_advantage)}</TableCell>
                          <TableCell className="font-mono">{fmtNum(r.mci.delta, 3)}</TableCell>
                          <TableCell className="text-sm text-muted-foreground max-w-xs">{r.traceReason}</TableCell>
                        </TableRow>
                      );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            {/* Candidate-level audit summary — screening-pass candidates only */}
            {candidateAuditStats && (
              <section>
                <h2 className="text-lg font-semibold text-foreground mb-1">Candidate-level audit summary</h2>
                {candidateAuditStats.kind === "nonePassed" ? (
                  <p className="text-sm text-muted-foreground">
                    No candidates passed VAT screening for this scenario. Per-candidate strategy count cards are hidden.
                    See the final scenario recommendation above.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground mb-4">
                      Counts among the {candidateAuditStats.screeningPassCount} candidate(s) that passed VAT screening
                      only. A VAT-enabled scenario reaches Remanufacturing Integration only if at least one technical DV is triggered,
                      every triggered technical DV Passes, and remaining restoration is Low or N/A; otherwise Recycling / Material Recovery.
                    </p>
                    <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
                      {candidateAuditStats.stats.map((s) => {
                        const Icon = s.icon;
                        return (
                          <Card key={s.label}>
                            <CardContent className="pt-6">
                              <Icon className="h-4 w-4 text-muted-foreground mb-3" />
                              <div className="text-2xl font-semibold text-foreground">{s.value}</div>
                              <div className="text-xs text-muted-foreground mt-1 leading-snug">{s.label}</div>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            )}
          </>
        )}

        <Separator />
        <p className="text-xs text-muted-foreground text-center pb-4">
          Live evaluation against imported Supabase tables.
        </p>
      </div>
    </div>
  );
}

function TraceBlock({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="space-y-2">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <ul className="space-y-1 text-sm text-foreground/85">
        {items.length === 0 ? (
          <li className="text-xs text-muted-foreground">None</li>
        ) : (
          items.map((i) => (
            <li key={i} className="border-l-2 border-border pl-3">{i}</li>
          ))
        )}
      </ul>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border p-4">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="text-2xl font-semibold text-foreground mt-1">{value}</div>
    </div>
  );
}
