export type NavigatorRole = 'intake' | 'engineer' | 'reviewer' | 'admin';
export type MeasurementLevel = 'pack' | 'module' | 'cell';
export type EvidenceStatus = 'COMPLETE' | 'INCOMPLETE' | 'CONFLICTING' | 'STALE';
export type Check = 'PASS' | 'FAIL' | 'UNKNOWN';
export type Recommendation =
  | 'NEEDS_EVIDENCE'
  | 'HOLD_FOR_REVIEW'
  | 'TEST_PENDING'
  | 'SECOND_LIFE_CANDIDATE'
  | 'REFURBISHMENT_REVIEW'
  | 'RECYCLING_REVIEW';

export interface Identity {
  manufacturer: string;
  model: string;
  serial: string;
  chemistry: string;
}

export interface Metric {
  value: number | null;
  units: string;
  method: string;
  reference: string | null;
  explanation: string | null;
}

export interface ApplicationResult {
  application_id: string;
  name: string;
  requirements: Record<string, string | number>;
  energy: Check;
  continuous_power: Check;
  peak_power: Check;
  peak_duration: Check;
  voltage: Check;
  temperature: Check;
  bms_inverter: Check;
  duty_and_recharge: Check;
  outcome: Check;
  continuous_power_ac_kw: number | null;
  peak_power_ac_kw: number | null;
  peak_duration_seconds: number | null;
  illustrative_runtime_hours: number | null;
  reference: string | null;
}

export interface Quotation {
  amount: number;
  quote_date: string;
  source_ref: string;
}

export interface ConditionalValuation {
  currency: 'INR';
  tax_basis: 'excludes-tax' | 'includes-tax';
  reference: string;
  quotes: Record<string, Quotation>;
  missing: string[];
  expired: string[];
  maximum_acquisition_price: number | null;
  net_reuse_before_acquisition_and_contribution: number | null;
  net_recycling_alternative: number | null;
}

export interface Assessment {
  asset_id: string;
  assessment_id: string | null;
  assessment_timestamp: string;
  identity_status: 'POSSIBLE_MATCH' | 'CONFLICTING' | 'CONFIRMED';
  confirmed_identity: Identity | null;
  supported_model: string | null;
  workflow_status: 'ASSESSMENT_PREVIEW' | 'AWAITING_APPROVAL' | 'DECISION_RECORDED' | 'REASSESSMENT_REQUIRED';
  safety_hold_status: 'ACTIVE' | 'UNRESOLVED' | 'CLEAR';
  evidence_status: EvidenceStatus;
  recommendation_code: Recommendation;
  capacity_retention: Metric;
  measured_capacity: Metric;
  measured_energy: Metric;
  usable_energy: Metric;
  reference_capacity: {
    value: number;
    units: 'Ah';
    acceptance_min_pct: number;
    reference: string;
    conditions: Record<string, string | number>;
  } | null;
  continuous_power: Metric;
  peak_power: Metric;
  supported_peak_duration: Metric;
  application_results: ApplicationResult[];
  component_outcome: Check | null;
  module_results: { asset_id: string; outcome: Check | null; safety: Assessment['safety_hold_status'];
    evidence: EvidenceStatus; capacity_retention: number | null }[];
  calculation_assumptions: {
    additional_operating_window_fraction: number;
    dc_to_ac_efficiency: number;
    available_fraction_after_reserve: number;
    window_basis: string;
  } | null;
  reasons: { code: string; text: string; evidence_ids: string[]; rule_id: string | null }[];
  missing_information: string[];
  next_actions: { owner: string; action: string }[];
  test_tasks: { id: string; owner: string; action: string; rule_version: string; method?: string;
    conditions?: Record<string, number | string> }[];
  reviewer_status: 'NOT_REVIEWED' | 'PENDING' | 'REVIEWED' | 'SUPERSEDED';
  conditional_valuation: ConditionalValuation | null;
  remaining_life: { value: null; explanation: string };
  rule_version: string | null;
  model_version: null;
  engine_version: string;
}

export interface DispositionDecision {
  assessment_id: string;
  decision: 'KEEP_HOLD' | 'REQUEST_EVIDENCE' | 'SECOND_LIFE_EVALUATION' | 'REFER_ENGINEERING' | 'REFER_RECYCLING';
  approver: string;
  approved_at: string;
  scope: string;
  conditions: string;
  basis: string;
  fingerprint: string;
  rule_version: string | null;
  signed_evidence_ids: string[];
}
