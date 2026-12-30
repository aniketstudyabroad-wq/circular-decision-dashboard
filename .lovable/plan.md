
## 1. What currently feeds the dashboard

The dashboard does **not** read `scenario_results_baseline`. It is entirely client-side recomputed:

- `src/routes/index.tsx` loads dropdown options from `defect_state_mapping`, then on **Run evaluation** parallel-fetches 8 tables (`defect_state_mapping`, `vat_capabilities`, `vat_mapping_attributes`, `vat_implementation_feasibility`, `decision_variable_mapping`, `part_input_data` filtered to selected part, `vat_process_input`, `strategy_utility_assumptions`).
- Those rows are handed to `evaluate(part, defectState, data)` in `src/lib/evaluator.ts`, a pure function that produces strategy / economic / MCI per VAT for **one** scenario at a time.
- `scenario_results_baseline` exists in Supabase but is never queried by the UI.

## 2. Precomputed vs recomputed

Recomputed in the frontend. No server function, no view, no use of `scenario_results_baseline`.

## 3. Existing validation page

None. `src/routes/` contains only `__root.tsx`, `index.tsx`, `admin.tsx`. No `validation`, no comparison logic anywhere in `src/`.

## 4. Fields needed for row-level comparison

Scenario key: `part` + `defect_state` + `vat`.

Per row, compare evaluator output vs `scenario_results_baseline`:

| Baseline column | Evaluator field |
|---|---|
| `enabled_circular_strategy` | `VatEvaluation.enabledStrategy` |
| `economic_result` | `VatEvaluation.economic.result` |
| `circularity_result` | `VatEvaluation.mci.result` |
| `mci_delta` | `VatEvaluation.mci.delta` (tolerance ~1e-6) |
| `trace_reason` | `VatEvaluation.traceReason` (string compare, optional) |

Aggregate counters to reproduce the Python baseline:

- `total scenario rows` = count of all evaluator rows across every (part, defect_state, vat) — expected 26
- `Remanufacturing Integration / Refurbished / Repaired / Recycling` = group-by on `enabledStrategy` — expected 3 / 4 / 1 / 18
- `technically enabled VAT cases` = rows where `screening.overall === "Pass"` — expected 8
- `recycling fallback cases` = rows where `enabledStrategy === "Recycling / Material Recovery"` — expected 18
- `missing part joins` = distinct `part` values in `defect_state_mapping` with no row in `part_input_data` — expected 0
- `missing VAT joins` = distinct VATs in `vat_capabilities` with no row in `vat_process_input` **or** `vat_implementation_feasibility` — expected 0
- `economic input incomplete` = rows where `new_subpart_replacement_cost` or `vat_process_cost` is null — expected 0
- `MCI input incomplete` = rows where any of `M`, `baseline_virgin_feedstock_kg`, `unrecoverable_eol_fraction`, `utility_factor_x`, or `vat_process_input` fields are null — expected 0

## 5. Code changes required to add validation

Minimal-touch plan, no edits to `evaluator.ts` logic:

1. **New route** `src/routes/validation.tsx`
   - On mount: fetch all 8 source tables once (same selects as `index.tsx` but **without** the `.eq("part", …)` filter on `part_input_data`).
   - Build the full scenario grid: for each `(part, defect_state)` pair present in `defect_state_mapping`, call `evaluate(part, defectState, dataWithThatPartInput)` — passing the matching `part_input_data` row.
   - Flatten `result.evaluations` into a flat array keyed by `(part, defect_state, vat)`.
   - Fetch `scenario_results_baseline` and left-join on the same key.
   - Render:
     - **Aggregate panel**: each of the 10 counters above, side-by-side with expected baseline values + pass/fail badge.
     - **Row-level table**: every scenario row with computed vs baseline columns and a per-field match indicator.
     - **Diagnostics panel**: lists of missing part joins, missing VAT joins, incomplete economic / MCI inputs (so failures are debuggable).

2. **Nav link** in `src/routes/index.tsx` header: add a `<Link to="/validation">Validation</Link>` button next to the existing Admin link.

3. **Small evaluator helper (optional, in `src/lib/evaluator.ts`)**: export a thin `evaluateAll(data)` wrapper that iterates every `(part, defect_state)` and returns flat rows — keeps the validation page slim. Pure addition, no change to existing `evaluate`.

4. **No DB migrations**, **no changes** to `admin.tsx`, **no changes** to `evaluate()` semantics.

### Risk notes

- The evaluator currently expects a single `partInput` per call. The validation page must group `part_input_data` by `part` and feed each `evaluate()` call the matching row, otherwise MCI counters will be wrong across parts.
- "Total = 26" implies the canonical grid is `(part, defect_state)` pairs from `defect_state_mapping` × VATs from `vat_capabilities`. If counts diverge, the diagnostics panel should surface which pairs/VATs were dropped.
- If row-level results don't match, the most likely divergences vs the Python model are: (a) restoration ratio thresholds (`>=0.4` Medium / `==1` Low), (b) economic "Not justified" when `cost_advantage == 0` (currently classified as not justified), (c) MCI formula constant `0.9`. These are the first things to check before changing anything.
