
-- Remove overly permissive authenticated write policies. Writes happen
-- server-side via the service role (bypasses RLS), so these policies are
-- unused and only widen the attack surface.

DROP POLICY IF EXISTS "Auth delete vat_implementation_feasibility" ON public.vat_implementation_feasibility;
DROP POLICY IF EXISTS "Auth insert vat_implementation_feasibility" ON public.vat_implementation_feasibility;
DROP POLICY IF EXISTS "Auth update vat_implementation_feasibility" ON public.vat_implementation_feasibility;

DROP POLICY IF EXISTS "Auth delete decision_variable_mapping" ON public.decision_variable_mapping;
DROP POLICY IF EXISTS "Auth insert decision_variable_mapping" ON public.decision_variable_mapping;
DROP POLICY IF EXISTS "Auth update decision_variable_mapping" ON public.decision_variable_mapping;

DROP POLICY IF EXISTS "Auth delete vat_process_input" ON public.vat_process_input;
DROP POLICY IF EXISTS "Auth insert vat_process_input" ON public.vat_process_input;
DROP POLICY IF EXISTS "Auth update vat_process_input" ON public.vat_process_input;

DROP POLICY IF EXISTS "Auth delete strategy_utility_assumptions" ON public.strategy_utility_assumptions;
DROP POLICY IF EXISTS "Auth insert strategy_utility_assumptions" ON public.strategy_utility_assumptions;
DROP POLICY IF EXISTS "Auth update strategy_utility_assumptions" ON public.strategy_utility_assumptions;

DROP POLICY IF EXISTS "Auth delete vat_capabilities" ON public.vat_capabilities;
DROP POLICY IF EXISTS "Auth insert vat_capabilities" ON public.vat_capabilities;
DROP POLICY IF EXISTS "Auth update vat_capabilities" ON public.vat_capabilities;

DROP POLICY IF EXISTS "Auth delete vat_mapping_attributes" ON public.vat_mapping_attributes;
DROP POLICY IF EXISTS "Auth insert vat_mapping_attributes" ON public.vat_mapping_attributes;
DROP POLICY IF EXISTS "Auth update vat_mapping_attributes" ON public.vat_mapping_attributes;

DROP POLICY IF EXISTS "Auth delete scenario_results_baseline" ON public.scenario_results_baseline;
DROP POLICY IF EXISTS "Auth insert scenario_results_baseline" ON public.scenario_results_baseline;
DROP POLICY IF EXISTS "Auth update scenario_results_baseline" ON public.scenario_results_baseline;

DROP POLICY IF EXISTS "Auth delete defect_state_mapping" ON public.defect_state_mapping;
DROP POLICY IF EXISTS "Auth insert defect_state_mapping" ON public.defect_state_mapping;
DROP POLICY IF EXISTS "Auth update defect_state_mapping" ON public.defect_state_mapping;

DROP POLICY IF EXISTS "Auth delete part_input_data" ON public.part_input_data;
DROP POLICY IF EXISTS "Auth insert part_input_data" ON public.part_input_data;
DROP POLICY IF EXISTS "Auth update part_input_data" ON public.part_input_data;
