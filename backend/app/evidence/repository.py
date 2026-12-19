from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache

from .fixtures_data import (
    CASE_SPEC_BY_ID,
    CASE_SPECS,
    DEFAULT_CASE_ID,
    DEFAULT_ITEM_TITLE,
    FIXTURE_VERSION,
    ITEM_TITLES,
    CaseSpec,
    build_raw_case_record,
)
from .html_renderer import (
    render_capture_html,
    render_inspection_record,
    render_order_receipt,
)
from .models import (
    ApproachSummary,
    CaptureRecord,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
    DraftComplaint,
    DraftComplaintInput,
    EvaluationCaseRow,
    EvaluationRunResponse,
    InspectionRecord,
    OrderRecord,
    SourceRecords,
    SourceReference,
    VerifyDraftResponse,
)
from .parsers import (
    parse_capture_html,
    parse_inspection_record,
    parse_order_receipt,
)
from .verifier import (
    evaluate_full_trace,
    evaluate_page_and_order,
    evaluate_page_only,
    resolve_seller_directory,
    verify_evidence,
)


@dataclass(frozen=True)
class LoadedCase:
    spec: CaseSpec
    item_title: str
    original_draft: DraftComplaint
    capture: CaptureRecord | None
    order: OrderRecord | None
    inspection: InspectionRecord | None
    capture_layout: str | None
    source_references: dict[str, SourceReference]


def _load_case_from_spec(spec: CaseSpec) -> LoadedCase:
    """Render synthetic case into offline HTML/text documents and parse them back deterministically."""
    raw = build_raw_case_record(spec)
    draft = DraftComplaint(**raw["draft"])

    references: dict[str, SourceReference] = {}

    raw_capture = raw.get("capture")
    capture: CaptureRecord | None = None
    capture_layout: str | None = None
    if raw_capture is None:
        references["capture"] = SourceReference(
            path="capture",
            source_type="capture_html",
            source_id=None,
            document_name=None,
            layout=None,
            location="No attached capture HTML",
            captured_value=None,
            snippet=None,
            missing=True,
            missing_reason="No marketplace HTML capture was attached to this case.",
        )
    else:
        layout = spec.preferred_layout
        cap_id_slug = raw_capture.get("id") or "unknown"
        layout_suffix = "layout_b" if layout == "seller_cards_v2" else "layout_a"
        doc_name = f"captures/{spec.id}_{cap_id_slug}_{layout_suffix}.html"
        html_doc = render_capture_html(raw_capture, layout=layout)
        bundle = parse_capture_html(html_doc, document_name=doc_name)
        capture = bundle.capture
        capture_layout = bundle.layout
        references.update(bundle.references)

    raw_order = raw.get("order")
    order_doc_name: str | None = None
    order_text: str | None = None
    if raw_order is not None:
        line_slug = raw_order.get("line") or "unknown"
        order_doc_name = f"orders/{spec.id}_{line_slug}_receipt.txt"
        order_text = render_order_receipt(raw_order)
    order, order_refs = parse_order_receipt(order_text, document_name=order_doc_name)
    references.update(order_refs)

    raw_inspection = raw.get("inspection")
    insp_doc_name: str | None = None
    insp_text: str | None = None
    if raw_inspection is not None:
        insp_slug = raw_inspection.get("id") or "unknown"
        insp_doc_name = f"inspections/{spec.id}_{insp_slug}_report.txt"
        insp_text = render_inspection_record(raw_inspection)
    inspection, insp_refs = parse_inspection_record(
        insp_text, document_name=insp_doc_name
    )
    references.update(insp_refs)

    asin_key = (capture.asin if capture and capture.asin else draft.asin) or ""
    item_title = ITEM_TITLES.get(asin_key, DEFAULT_ITEM_TITLE)

    return LoadedCase(
        spec=spec,
        item_title=item_title,
        original_draft=draft,
        capture=capture,
        order=order,
        inspection=inspection,
        capture_layout=capture_layout,
        source_references=references,
    )


@lru_cache(maxsize=64)
def _get_cached_case(case_id: str) -> LoadedCase | None:
    spec = CASE_SPEC_BY_ID.get(case_id)
    if spec is None:
        return None
    return _load_case_from_spec(spec)


def list_cases() -> CaseListResponse:
    summaries: list[CaseSummary] = []
    for spec in CASE_SPECS:
        loaded = _get_cached_case(spec.id)
        assert loaded is not None
        summaries.append(
            CaseSummary(
                id=spec.id,
                title=spec.title,
                item_title=loaded.item_title,
                market=loaded.capture.market if loaded.capture else loaded.original_draft.market,
                asin=loaded.capture.asin if loaded.capture else loaded.original_draft.asin,
                capture_id=loaded.capture.id if loaded.capture else loaded.original_draft.capture,
            )
        )
    return CaseListResponse(
        fixture_version=FIXTURE_VERSION,
        default_case_id=DEFAULT_CASE_ID,
        cases=summaries,
    )


def get_case_detail(case_id: str) -> CaseDetailResponse | None:
    loaded = _get_cached_case(case_id)
    if loaded is None:
        return None

    draft_copy = loaded.original_draft.model_copy(deep=True)
    capture_copy = loaded.capture.model_copy(deep=True) if loaded.capture else None
    order_copy = loaded.order.model_copy(deep=True) if loaded.order else None
    insp_copy = loaded.inspection.model_copy(deep=True) if loaded.inspection else None

    verification = verify_evidence(draft_copy, capture_copy, order_copy, insp_copy)
    extra_ids = [draft_copy.seller, order_copy.seller if order_copy else None]
    directory = resolve_seller_directory(
        capture_copy, draft_copy.market, extra_seller_ids=extra_ids
    )

    refs_copy = {k: v.model_copy(deep=True) for k, v in loaded.source_references.items()}

    return CaseDetailResponse(
        id=loaded.spec.id,
        title=loaded.spec.title,
        item_title=loaded.item_title,
        fixture_version=FIXTURE_VERSION,
        original_draft=draft_copy,
        sources=SourceRecords(
            capture=capture_copy,
            order=order_copy,
            inspection=insp_copy,
            capture_layout=loaded.capture_layout,
            seller_directory=directory,
        ),
        source_references=refs_copy,
        verification=verification,
    )


def verify_case_draft(
    case_id: str, proposed: DraftComplaintInput
) -> VerifyDraftResponse | None:
    loaded = _get_cached_case(case_id)
    if loaded is None:
        return None

    draft_model = DraftComplaint(**proposed.model_dump())
    capture_copy = loaded.capture.model_copy(deep=True) if loaded.capture else None
    order_copy = loaded.order.model_copy(deep=True) if loaded.order else None
    insp_copy = loaded.inspection.model_copy(deep=True) if loaded.inspection else None

    verification = verify_evidence(draft_model, capture_copy, order_copy, insp_copy)
    return VerifyDraftResponse(
        case_id=case_id,
        fixture_version=FIXTURE_VERSION,
        verification=verification,
    )


def run_evaluations() -> EvaluationRunResponse:
    """Evaluate all 24 original immutable cases from scratch without using expected labels in logic."""
    rows: list[EvaluationCaseRow] = []
    supported_total = 0
    unsupported_total = 0
    full_reason_matches = 0

    page_only_unsupported = 0
    page_only_supported = 0
    page_order_unsupported = 0
    page_order_supported = 0
    full_unsupported = 0
    full_supported = 0

    for spec in CASE_SPECS:
        # Fresh parse from scratch for deterministic evaluation independence
        loaded = _load_case_from_spec(spec)
        draft = loaded.original_draft
        capture = loaded.capture
        order = loaded.order
        inspection = loaded.inspection

        po_pass = evaluate_page_only(draft, capture)
        pao_pass = evaluate_page_and_order(draft, capture, order)
        full_result = evaluate_full_trace(draft, capture, order, inspection)
        full_pass = full_result.reason_code == "CONSISTENT"

        expected_is_supported = spec.expected_reason == "CONSISTENT"
        if expected_is_supported:
            supported_total += 1
            if po_pass:
                page_only_supported += 1
            if pao_pass:
                page_order_supported += 1
            if full_pass:
                full_supported += 1
        else:
            unsupported_total += 1
            if po_pass:
                page_only_unsupported += 1
            if pao_pass:
                page_order_unsupported += 1
            if full_pass:
                full_unsupported += 1

        reason_matches = full_result.reason_code == spec.expected_reason
        if reason_matches:
            full_reason_matches += 1

        rows.append(
            EvaluationCaseRow(
                id=spec.id,
                title=spec.title,
                expected_reason=spec.expected_reason,
                expected_outcome="supported" if expected_is_supported else "held",
                observed_reason=full_result.reason_code,
                observed_status=full_result.status,
                observed_heading=full_result.heading,
                observed_explanation=full_result.explanation,
                reason_matches=reason_matches,
                page_only_passed=po_pass,
                page_and_order_passed=pao_pass,
                full_trace_passed=full_pass,
                page_only_unsupported_pass=(not expected_is_supported) and po_pass,
                page_and_order_unsupported_pass=(not expected_is_supported) and pao_pass,
                full_trace_unsupported_pass=(not expected_is_supported) and full_pass,
            )
        )

    approaches = [
        ApproachSummary(
            id="page_only",
            name="Page only",
            description="Checks capture market, product ID, and whether the draft seller appears anywhere on the page.",
            unsupported_passes=page_only_unsupported,
            unsupported_total=unsupported_total,
            supported_kept=page_only_supported,
            supported_total=supported_total,
        ),
        ApproachSummary(
            id="page_and_order",
            name="Page + order",
            description="Additionally requires matching test order market, product ID, and seller, ignoring cited row and inspection.",
            unsupported_passes=page_order_unsupported,
            unsupported_total=unsupported_total,
            supported_kept=page_order_supported,
            supported_total=supported_total,
        ),
        ApproachSummary(
            id="full_trace",
            name="Full trace",
            description="Runs the complete Evidence Check verifier across capture integrity, cited row ownership, order receipt, and inspection link.",
            unsupported_passes=full_unsupported,
            unsupported_total=unsupported_total,
            supported_kept=full_supported,
            supported_total=supported_total,
        ),
    ]

    mismatches = [row for row in rows if not row.reason_matches]

    return EvaluationRunResponse(
        fixture_version=FIXTURE_VERSION,
        total_cases=len(rows),
        supported_total=supported_total,
        unsupported_total=unsupported_total,
        full_reason_matches=full_reason_matches,
        approaches=approaches,
        cases=rows,
        mismatches=mismatches,
    )
