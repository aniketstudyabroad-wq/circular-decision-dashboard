export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      decision_variable_mapping: {
        Row: {
          created_at: string
          decision_variable: string | null
          defect_attribute: string | null
          id: string
          required_vat_capability: string | null
          trace_reason: string | null
        }
        Insert: {
          created_at?: string
          decision_variable?: string | null
          defect_attribute?: string | null
          id?: string
          required_vat_capability?: string | null
          trace_reason?: string | null
        }
        Update: {
          created_at?: string
          decision_variable?: string | null
          defect_attribute?: string | null
          id?: string
          required_vat_capability?: string | null
          trace_reason?: string | null
        }
        Relationships: []
      }
      defect_state_mapping: {
        Row: {
          created_at: string
          defect_attribute: string | null
          defect_state: string | null
          id: string
          notes: string | null
          output: string | null
          part: string | null
        }
        Insert: {
          created_at?: string
          defect_attribute?: string | null
          defect_state?: string | null
          id?: string
          notes?: string | null
          output?: string | null
          part?: string | null
        }
        Update: {
          created_at?: string
          defect_attribute?: string | null
          defect_state?: string | null
          id?: string
          notes?: string | null
          output?: string | null
          part?: string | null
        }
        Relationships: []
      }
      part_input_data: {
        Row: {
          baseline_virgin_feedstock_kg: number | null
          created_at: string
          currency: string | null
          data_quality: string | null
          id: string
          mass_m_kg: number | null
          material: string | null
          new_replacement_mass_kg: number | null
          new_subpart_replacement_cost: number | null
          notes: string | null
          part: string | null
          recycling_recovery_rate: number | null
          unrecoverable_eol_fraction: number | null
        }
        Insert: {
          baseline_virgin_feedstock_kg?: number | null
          created_at?: string
          currency?: string | null
          data_quality?: string | null
          id?: string
          mass_m_kg?: number | null
          material?: string | null
          new_replacement_mass_kg?: number | null
          new_subpart_replacement_cost?: number | null
          notes?: string | null
          part?: string | null
          recycling_recovery_rate?: number | null
          unrecoverable_eol_fraction?: number | null
        }
        Update: {
          baseline_virgin_feedstock_kg?: number | null
          created_at?: string
          currency?: string | null
          data_quality?: string | null
          id?: string
          mass_m_kg?: number | null
          material?: string | null
          new_replacement_mass_kg?: number | null
          new_subpart_replacement_cost?: number | null
          notes?: string | null
          part?: string | null
          recycling_recovery_rate?: number | null
          unrecoverable_eol_fraction?: number | null
        }
        Relationships: []
      }
      scenario_results_baseline: {
        Row: {
          circularity_result: string | null
          created_at: string
          defect_state: string | null
          economic_result: string | null
          enabled_circular_strategy: string | null
          id: string
          mci_delta: number | null
          part: string | null
          trace_reason: string | null
          vat: string | null
        }
        Insert: {
          circularity_result?: string | null
          created_at?: string
          defect_state?: string | null
          economic_result?: string | null
          enabled_circular_strategy?: string | null
          id?: string
          mci_delta?: number | null
          part?: string | null
          trace_reason?: string | null
          vat?: string | null
        }
        Update: {
          circularity_result?: string | null
          created_at?: string
          defect_state?: string | null
          economic_result?: string | null
          enabled_circular_strategy?: string | null
          id?: string
          mci_delta?: number | null
          part?: string | null
          trace_reason?: string | null
          vat?: string | null
        }
        Relationships: []
      }
      strategy_utility_assumptions: {
        Row: {
          circular_strategy: string | null
          created_at: string
          id: string
          notes: string | null
          utility_factor_x: number | null
          x_confidence: string | null
        }
        Insert: {
          circular_strategy?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          utility_factor_x?: number | null
          x_confidence?: string | null
        }
        Update: {
          circular_strategy?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          utility_factor_x?: number | null
          x_confidence?: string | null
        }
        Relationships: []
      }
      vat_capabilities: {
        Row: {
          created_at: string
          id: string
          notes: string | null
          value: string | null
          vat: string | null
          vat_capability_attribute: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          notes?: string | null
          value?: string | null
          vat?: string | null
          vat_capability_attribute?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          notes?: string | null
          value?: string | null
          vat?: string | null
          vat_capability_attribute?: string | null
        }
        Relationships: []
      }
      vat_implementation_feasibility: {
        Row: {
          created_at: string
          id: string
          implementation_feasible: string | null
          notes: string | null
          vat: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          implementation_feasible?: string | null
          notes?: string | null
          vat?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          implementation_feasible?: string | null
          notes?: string | null
          vat?: string | null
        }
        Relationships: []
      }
      vat_mapping_attributes: {
        Row: {
          created_at: string
          defect_attribute: string | null
          id: string
          required_vat_capability: string | null
          screening_criterion: string | null
          trace_reason: string | null
        }
        Insert: {
          created_at?: string
          defect_attribute?: string | null
          id?: string
          required_vat_capability?: string | null
          screening_criterion?: string | null
          trace_reason?: string | null
        }
        Update: {
          created_at?: string
          defect_attribute?: string | null
          id?: string
          required_vat_capability?: string | null
          screening_criterion?: string | null
          trace_reason?: string | null
        }
        Relationships: []
      }
      vat_process_input: {
        Row: {
          cost_confidence: string | null
          created_at: string
          currency: string | null
          fixed_material_input_kg: number | null
          fixed_process_waste_kg: number | null
          id: string
          material_input_counts_as_v: string | null
          process_waste_factor_of_m: number | null
          source_note: string | null
          vat: string | null
          vat_class: string | null
          vat_process_cost: number | null
          virgin_material_input_factor_of_m: number | null
        }
        Insert: {
          cost_confidence?: string | null
          created_at?: string
          currency?: string | null
          fixed_material_input_kg?: number | null
          fixed_process_waste_kg?: number | null
          id?: string
          material_input_counts_as_v?: string | null
          process_waste_factor_of_m?: number | null
          source_note?: string | null
          vat?: string | null
          vat_class?: string | null
          vat_process_cost?: number | null
          virgin_material_input_factor_of_m?: number | null
        }
        Update: {
          cost_confidence?: string | null
          created_at?: string
          currency?: string | null
          fixed_material_input_kg?: number | null
          fixed_process_waste_kg?: number | null
          id?: string
          material_input_counts_as_v?: string | null
          process_waste_factor_of_m?: number | null
          source_note?: string | null
          vat?: string | null
          vat_class?: string | null
          vat_process_cost?: number | null
          virgin_material_input_factor_of_m?: number | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
