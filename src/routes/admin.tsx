import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Database, Upload, CheckCircle2, AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { importCsv, getTableCounts } from "@/lib/admin-import.functions";
import { parseCsv } from "@/lib/csv";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin — Data Import" },
      { name: "description", content: "Import CSV files into the circular strategy model tables." },
    ],
  }),
  component: AdminPage,
});

const tables: { name: string; description: string; columns: string[] }[] = [
  { name: "defect_state_mapping", description: "Maps defect states to triggered attributes per part.", columns: ["part", "defect_state", "defect_attribute", "output", "notes"] },
  { name: "vat_capabilities", description: "VAT capability attributes and values.", columns: ["vat", "vat_capability_attribute", "value", "notes"] },
  { name: "vat_mapping_attributes", description: "Links screening criteria to required VAT capabilities.", columns: ["screening_criterion", "defect_attribute", "required_vat_capability", "trace_reason"] },
  { name: "vat_implementation_feasibility", description: "Implementation feasibility flag per VAT.", columns: ["vat", "implementation_feasible", "notes"] },
  { name: "decision_variable_mapping", description: "Decision variables to defect attributes and VAT capabilities.", columns: ["decision_variable", "defect_attribute", "required_vat_capability", "trace_reason"] },
  { name: "part_input_data", description: "Part-level material, mass and cost inputs.", columns: ["part", "material", "mass_m_kg", "new_replacement_mass_kg", "baseline_virgin_feedstock_kg", "recycling_recovery_rate", "unrecoverable_eol_fraction", "new_subpart_replacement_cost", "currency", "data_quality", "notes"] },
  { name: "vat_process_input", description: "VAT process material, waste and cost inputs.", columns: ["vat", "vat_class", "virgin_material_input_factor_of_m", "fixed_material_input_kg", "process_waste_factor_of_m", "fixed_process_waste_kg", "vat_process_cost", "currency", "cost_confidence", "material_input_counts_as_v", "source_note"] },
  { name: "strategy_utility_assumptions", description: "Utility factor X assumptions per circular strategy.", columns: ["circular_strategy", "utility_factor_x", "x_confidence", "notes"] },
  { name: "scenario_results_baseline", description: "Baseline scenario evaluation results.", columns: ["part", "defect_state", "vat", "enabled_circular_strategy", "economic_result", "circularity_result", "mci_delta", "trace_reason"] },
];

type Status = { kind: "idle" } | { kind: "loading" } | { kind: "ok"; msg: string } | { kind: "err"; msg: string };

function TableRow({ t, count, onDone }: { t: (typeof tables)[number]; count: number | undefined; onDone: () => void }) {
  const importFn = useServerFn(importCsv);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [replace, setReplace] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File) => {
    setStatus({ kind: "loading" });
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length === 0) throw new Error("CSV is empty.");
      const headers = Object.keys(rows[0]);
      const unknown = headers.filter((h) => h && !t.columns.includes(h) && h !== "id" && h !== "created_at");
      if (unknown.length > 0) throw new Error(`Unknown columns: ${unknown.join(", ")}`);
      const res = await importFn({ data: { table: t.name, rows, replace } });
      setStatus({ kind: "ok", msg: `Imported ${res.inserted} rows.` });
      onDone();
    } catch (e) {
      setStatus({ kind: "err", msg: e instanceof Error ? e.message : String(e) });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-mono">{t.name}</CardTitle>
            <CardDescription className="text-xs mt-1">{t.description}</CardDescription>
          </div>
          <Badge variant={count && count > 0 ? "default" : "outline"} className="font-mono text-[11px]">
            {count === undefined ? "…" : count === -1 ? "err" : `${count} rows`}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1">
          {t.columns.map((c) => (
            <Badge key={c} variant="outline" className="font-mono text-[10px] font-normal">{c}</Badge>
          ))}
        </div>
        <div className="flex items-center gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <Checkbox checked={replace} onCheckedChange={(v) => setReplace(v === true)} />
            Replace existing rows
          </label>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
            }}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={status.kind === "loading"}
          >
            {status.kind === "loading" ? (
              <><Loader2 className="h-3 w-3 animate-spin" /> Importing…</>
            ) : (
              <><Upload className="h-3 w-3" /> Upload CSV</>
            )}
          </Button>
          {status.kind === "ok" && (
            <span className="text-xs text-foreground flex items-center gap-1">
              <CheckCircle2 className="h-3 w-3" /> {status.msg}
            </span>
          )}
          {status.kind === "err" && (
            <span className="text-xs text-destructive flex items-center gap-1">
              <AlertCircle className="h-3 w-3" /> {status.msg}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function AdminPage() {
  const fetchCounts = useServerFn(getTableCounts);
  const [counts, setCounts] = useState<Record<string, number> | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      setCounts(await fetchCounts());
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-6 py-10 space-y-8">
        <header className="border-b border-border pb-6 flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground mb-3">
              <Database className="h-3 w-3" /> Admin
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">Data Import</h1>
            <p className="mt-2 text-sm text-muted-foreground max-w-2xl">
              Upload CSV files directly into the circular strategy model tables.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={refresh} disabled={refreshing}>
              <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/">Back to dashboard</Link>
            </Button>
          </div>
        </header>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Upload className="h-4 w-4" /> CSV format
            </CardTitle>
            <CardDescription>
              Header row must match the column names shown on each table (lowercase, snake_case).
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-foreground/80">
            <ul className="list-disc space-y-1 pl-5">
              <li>Omit <code className="rounded bg-muted px-1 py-0.5 text-xs">id</code> and <code className="rounded bg-muted px-1 py-0.5 text-xs">created_at</code> — they are generated.</li>
              <li>Numeric columns must contain only numbers (no units or currency symbols).</li>
              <li>Empty cells become <code className="rounded bg-muted px-1 py-0.5 text-xs">null</code>.</li>
              <li><em>Replace existing rows</em> clears the table before insert; uncheck to append.</li>
              <li>Load reference tables before <code className="rounded bg-muted px-1 py-0.5 text-xs">scenario_results_baseline</code>.</li>
            </ul>
          </CardContent>
        </Card>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">Tables</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {tables.map((t) => (
              <TableRow key={t.name} t={t} count={counts?.[t.name]} onDone={refresh} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
