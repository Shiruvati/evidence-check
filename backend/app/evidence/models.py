from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class OfferRecord(BaseModel):
    row: str | None = None
    seller: str | None = None
    name: str | None = None
    featured: bool | None = None


class CaptureRecord(BaseModel):
    id: str | None = None
    time: str | None = None
    market: str | None = None
    asin: str | None = None
    image: str | None = None
    complete: bool | None = None
    offers: list[OfferRecord] | None = None


class OrderRecord(BaseModel):
    line: str | None = None
    market: str | None = None
    asin: str | None = None
    seller: str | None = None


class InspectionRecord(BaseModel):
    id: str | None = None
    order_line: str | None = None


class DraftComplaint(BaseModel):
    market: str | None = None
    asin: str | None = None
    seller: str | None = None
    capture: str | None = None
    row: str | None = None
    order_line: str | None = None
    inspection: str | None = None


class DraftComplaintInput(BaseModel):
    """Strict request payload for client draft proposals (forbids extra keys)."""

    model_config = ConfigDict(extra="forbid")

    market: str | None = None
    asin: str | None = None
    seller: str | None = None
    capture: str | None = None
    row: str | None = None
    order_line: str | None = None
    inspection: str | None = None


class VerifyDraftRequest(BaseModel):
    """Client verification request: accepts ONLY a proposed draft."""

    model_config = ConfigDict(extra="forbid")

    draft: DraftComplaintInput


class ResolvedSeller(BaseModel):
    seller_id: str
    display_name: str | None = None
    names: list[str] = Field(default_factory=list)
    ambiguous: bool = False
    label: str
    name_shared_with_other_seller: bool = False


class SourceReference(BaseModel):
    path: str
    source_type: Literal["capture_html", "order_record", "inspection_record"]
    source_id: str | None = None
    document_name: str | None = None
    layout: str | None = None
    location: str
    captured_value: Any = None
    snippet: str | None = None
    highlight_start: int | None = None
    highlight_end: int | None = None
    line_start: int | None = None
    missing: bool = False
    missing_reason: str | None = None


class SourceRecords(BaseModel):
    capture: CaptureRecord | None = None
    order: OrderRecord | None = None
    inspection: InspectionRecord | None = None
    capture_layout: str | None = None
    seller_directory: dict[str, ResolvedSeller] = Field(default_factory=dict)


class VerificationCheck(BaseModel):
    step: int
    id: str
    label: str
    status: Literal["passed", "failed", "unchecked"]
    reason_code: str | None = None
    detail: str
    source_paths: list[str] = Field(default_factory=list)


class NextEditAction(BaseModel):
    id: str
    label: str
    field: Literal["seller", "row"]
    value: str
    description: str
    primary: bool = False


class VerificationResult(BaseModel):
    status: Literal["ready", "hold", "recapture"]
    tone: Literal["consistent", "hold", "missing"]
    reason_code: str
    heading: str
    explanation: str
    next_step: str
    checked_draft: DraftComplaint
    failing_draft_fields: list[str] = Field(default_factory=list)
    failing_source_paths: list[str] = Field(default_factory=list)
    supporting_source_paths: list[str] = Field(default_factory=list)
    candidate_offer_row: str | None = None
    cited_offer_index: int | None = None
    observed_values: dict[str, Any] = Field(default_factory=dict)
    primary_inspect_path: str | None = None
    primary_inspect_label: str | None = None
    next_edits: list[NextEditAction] = Field(default_factory=list)
    checks: list[VerificationCheck] = Field(default_factory=list)


class CaseSummary(BaseModel):
    id: str
    title: str
    item_title: str
    market: str | None = None
    asin: str | None = None
    capture_id: str | None = None


class CaseListResponse(BaseModel):
    fixture_version: str
    default_case_id: str
    synthetic: bool = True
    execution_mode: Literal["deterministic_offline"] = "deterministic_offline"
    cases: list[CaseSummary]


class CaseDetailResponse(BaseModel):
    id: str
    title: str
    item_title: str
    fixture_version: str
    synthetic: bool = True
    execution_mode: Literal["deterministic_offline"] = "deterministic_offline"
    original_draft: DraftComplaint
    sources: SourceRecords
    source_references: dict[str, SourceReference]
    verification: VerificationResult


class VerifyDraftResponse(BaseModel):
    case_id: str
    fixture_version: str
    synthetic: bool = True
    execution_mode: Literal["deterministic_offline"] = "deterministic_offline"
    verification: VerificationResult


class ApproachSummary(BaseModel):
    id: Literal["page_only", "page_and_order", "full_trace"]
    name: str
    description: str
    unsupported_passes: int
    unsupported_total: int
    supported_kept: int
    supported_total: int


class EvaluationCaseRow(BaseModel):
    id: str
    title: str
    expected_reason: str
    expected_outcome: Literal["supported", "held"]
    observed_reason: str
    observed_status: Literal["ready", "hold", "recapture"]
    observed_heading: str
    observed_explanation: str
    reason_matches: bool
    page_only_passed: bool
    page_and_order_passed: bool
    full_trace_passed: bool
    page_only_unsupported_pass: bool
    page_and_order_unsupported_pass: bool
    full_trace_unsupported_pass: bool


class EvaluationRunResponse(BaseModel):
    fixture_version: str
    synthetic: bool = True
    execution_mode: Literal["deterministic_offline"] = "deterministic_offline"
    total_cases: int
    supported_total: int
    unsupported_total: int
    full_reason_matches: int
    approaches: list[ApproachSummary]
    cases: list[EvaluationCaseRow]
    mismatches: list[EvaluationCaseRow]


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: list[dict[str, Any]] | None = None


class StructuredErrorResponse(BaseModel):
    error: ErrorDetail
