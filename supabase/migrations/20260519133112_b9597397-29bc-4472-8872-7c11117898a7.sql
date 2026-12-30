
-- 1. defect_state_mapping
CREATE TABLE public.defect_state_mapping (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part text,
  defect_state text,
  defect_attribute text,
  output text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. vat_capabilities
CREATE TABLE public.vat_capabilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vat text,
  vat_capability_attribute text,
  value text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. vat_mapping_attributes
CREATE TABLE public.vat_mapping_attributes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  screening_criterion text,
  defect_attribute text,
  required_vat_capability text,
  trace_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. vat_implementation_feasibility
CREATE TABLE public.vat_implementation_feasibility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vat text,
  implementation_feasible text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. decision_variable_mapping
CREATE TABLE public.decision_variable_mapping (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_variable text,
  defect_attribute text,
  required_vat_capability text,
  trace_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. part_input_data
CREATE TABLE public.part_input_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part text,
  material text,
  mass_m_kg numeric,
  new_replacement_mass_kg numeric,
  baseline_virgin_feedstock_kg numeric,
  recycling_recovery_rate numeric,
  unrecoverable_eol_fraction numeric,
  new_subpart_replacement_cost numeric,
  currency text,
  data_quality text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. vat_process_input
CREATE TABLE public.vat_process_input (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vat text,
  vat_class text,
  virgin_material_input_factor_of_m numeric,
  fixed_material_input_kg numeric,
  process_waste_factor_of_m numeric,
  fixed_process_waste_kg numeric,
  vat_process_cost numeric,
  currency text,
  cost_confidence text,
  material_input_counts_as_v text,
  source_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. strategy_utility_assumptions
CREATE TABLE public.strategy_utility_assumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circular_strategy text,
  utility_factor_x numeric,
  x_confidence text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. scenario_results_baseline
CREATE TABLE public.scenario_results_baseline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part text,
  defect_state text,
  vat text,
  enabled_circular_strategy text,
  economic_result text,
  circularity_result text,
  mci_delta numeric,
  trace_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX idx_defect_state_mapping_part ON public.defect_state_mapping(part);
CREATE INDEX idx_defect_state_mapping_defect_state ON public.defect_state_mapping(defect_state);
CREATE INDEX idx_defect_state_mapping_defect_attribute ON public.defect_state_mapping(defect_attribute);

CREATE INDEX idx_vat_capabilities_vat ON public.vat_capabilities(vat);
CREATE INDEX idx_vat_capabilities_attribute ON public.vat_capabilities(vat_capability_attribute);

CREATE INDEX idx_vat_mapping_attributes_defect_attribute ON public.vat_mapping_attributes(defect_attribute);

CREATE INDEX idx_vat_implementation_feasibility_vat ON public.vat_implementation_feasibility(vat);

CREATE INDEX idx_decision_variable_mapping_decision_variable ON public.decision_variable_mapping(decision_variable);
CREATE INDEX idx_decision_variable_mapping_defect_attribute ON public.decision_variable_mapping(defect_attribute);

CREATE INDEX idx_part_input_data_part ON public.part_input_data(part);

CREATE INDEX idx_vat_process_input_vat ON public.vat_process_input(vat);

CREATE INDEX idx_scenario_results_baseline_part ON public.scenario_results_baseline(part);
CREATE INDEX idx_scenario_results_baseline_defect_state ON public.scenario_results_baseline(defect_state);
CREATE INDEX idx_scenario_results_baseline_vat ON public.scenario_results_baseline(vat);

-- Enable RLS + policies (public read, authenticated write) for all tables
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'defect_state_mapping',
    'vat_capabilities',
    'vat_mapping_attributes',
    'vat_implementation_feasibility',
    'decision_variable_mapping',
    'part_input_data',
    'vat_process_input',
    'strategy_utility_assumptions',
    'scenario_results_baseline'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('CREATE POLICY "Public read %1$s" ON public.%1$I FOR SELECT USING (true);', t);
    EXECUTE format('CREATE POLICY "Auth insert %1$s" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (true);', t);
    EXECUTE format('CREATE POLICY "Auth update %1$s" ON public.%1$I FOR UPDATE TO authenticated USING (true) WITH CHECK (true);', t);
    EXECUTE format('CREATE POLICY "Auth delete %1$s" ON public.%1$I FOR DELETE TO authenticated USING (true);', t);
  END LOOP;
END $$;
