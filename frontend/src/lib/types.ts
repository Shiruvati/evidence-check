export interface OfferRecord {
  row: string | null;
  seller: string | null;
  name: string | null;
  featured: boolean | null;
}

export interface CaptureRecord {
  id: string | null;
  time: string | null;
  market: string | null;
  asin: string | null;
  image: string | null;
  complete: boolean | null;
  offers: OfferRecord[] | null;
}

export interface OrderRecord {
  line: string | null;
  market: string | null;
  asin: string | null;
  seller: string | null;
}

export interface InspectionRecord {
  id: string | null;
  order_line: string | null;
}

export interface DraftComplaint {
  market: string | null;
  asin: string | null;
  seller: string | null;
  capture: string | null;
  row: string | null;
  order_line: string | null;
  inspection: string | null;
}

export interface ResolvedSeller {
  seller_id: string;
  display_name: string | null;
  names: string[];
  ambiguous: boolean;
  label: string;
  name_shared_with_other_seller: boolean;
}

export interface SourceReference {
  path: string;
  source_type: "capture_html" | "order_record" | "inspection_record";
  source_id: string | null;
  document_name: string | null;
  layout: string | null;
  location: string;
  captured_value: unknown;
  snippet: string | null;
  highlight_start: number | null;
  highlight_end: number | null;
  line_start: number | null;
  missing: boolean;
  missing_reason: string | null;
}

export interface SourceRecords {
  capture: CaptureRecord | null;
  order: OrderRecord | null;
  inspection: InspectionRecord | null;
  capture_layout: string | null;
  seller_directory: Record<string, ResolvedSeller>;
}

export interface VerificationCheck {
  step: number;
  id: string;
  label: string;
  status: "passed" | "failed" | "unchecked";
  reason_code: string | null;
  detail: string;
  source_paths: string[];
}

export interface NextEditAction {
  id: string;
  label: string;
  field: "seller" | "row";
  value: string;
  description: string;
  primary: boolean;
}

export interface VerificationResult {
  status: "ready" | "hold" | "recapture";
  tone: "consistent" | "hold" | "missing";
  reason_code: string;
  heading: string;
  explanation: string;
  next_step: string;
  checked_draft: DraftComplaint;
  failing_draft_fields: string[];
  failing_source_paths: string[];
  supporting_source_paths: string[];
  candidate_offer_row: string | null;
  cited_offer_index: number | null;
  observed_values: Record<string, unknown>;
  primary_inspect_path: string | null;
  primary_inspect_label: string | null;
  next_edits: NextEditAction[];
  checks: VerificationCheck[];
}

export interface CaseSummary {
  id: string;
  title: string;
  item_title: string;
  market: string | null;
  asin: string | null;
  capture_id: string | null;
}

export interface CaseListResponse {
  fixture_version: string;
  default_case_id: string;
  synthetic: boolean;
  execution_mode: "deterministic_offline";
  cases: CaseSummary[];
}

export interface CaseDetailResponse {
  id: string;
  title: string;
  item_title: string;
  fixture_version: string;
  synthetic: boolean;
  execution_mode: "deterministic_offline";
  original_draft: DraftComplaint;
  sources: SourceRecords;
  source_references: Record<string, SourceReference>;
  verification: VerificationResult;
}

export interface VerifyDraftResponse {
  case_id: string;
  fixture_version: string;
  synthetic: boolean;
  execution_mode: "deterministic_offline";
  verification: VerificationResult;
}

export interface ApproachSummary {
  id: "page_only" | "page_and_order" | "full_trace";
  name: string;
  description: string;
  unsupported_passes: number;
  unsupported_total: number;
  supported_kept: number;
  supported_total: number;
}

export interface EvaluationCaseRow {
  id: string;
  title: string;
  expected_reason: string;
  expected_outcome: "supported" | "held";
  observed_reason: string;
  observed_status: "ready" | "hold" | "recapture";
  observed_heading: string;
  observed_explanation: string;
  reason_matches: boolean;
  page_only_passed: boolean;
  page_and_order_passed: boolean;
  full_trace_passed: boolean;
  page_only_unsupported_pass: boolean;
  page_and_order_unsupported_pass: boolean;
  full_trace_unsupported_pass: boolean;
}

export interface EvaluationRunResponse {
  fixture_version: string;
  synthetic: boolean;
  execution_mode: "deterministic_offline";
  total_cases: number;
  supported_total: number;
  unsupported_total: number;
  full_reason_matches: number;
  approaches: ApproachSummary[];
  cases: EvaluationCaseRow[];
  mismatches: EvaluationCaseRow[];
}

/** Persisted in sessionStorage: stores draft edits only (never cached decisions). */
export interface StoredDraftEdit {
  revision: number;
  field: "seller" | "row";
  before: string | null;
  after: string | null;
  draft: DraftComplaint;
  editedAt: string;
}

/** Hydrated revision entry paired with server-confirmed verification result. */
export interface DraftRevisionEntry {
  revision: number; // 0 = Original, 1 = Revision 1, ...
  label: string;
  field: "seller" | "row" | null;
  before: string | null;
  after: string | null;
  draft: DraftComplaint;
  verification: VerificationResult;
  editedAt: string | null;
}
