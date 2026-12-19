from __future__ import annotations

import copy
from pathlib import Path

import pytest

from app.evidence.fixtures_data import (
    BASE_RECORD,
    CASE_SPEC_BY_ID,
    CASE_SPECS,
    build_raw_case_record,
)
from app.evidence.html_renderer import render_capture_html
from app.evidence.models import (
    CaptureRecord,
    DraftComplaint,
    InspectionRecord,
    OfferRecord,
    OrderRecord,
)
from app.evidence.parsers import (
    parse_capture_html,
    parse_inspection_record,
    parse_order_receipt,
)
from app.evidence.repository import get_case_detail, run_evaluations
from app.evidence.verifier import (
    resolve_seller_directory,
    verify_evidence,
)

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "app" / "evidence" / "fixtures"


def test_all_24_cases_match_expected_primary_reasons() -> None:
    assert len(CASE_SPECS) == 24
    eval_result = run_evaluations()
    assert eval_result.total_cases == 24
    assert eval_result.supported_total == 8
    assert eval_result.unsupported_total == 16
    assert eval_result.full_reason_matches == 24
    assert eval_result.mismatches == []

    for row in eval_result.cases:
        assert row.observed_reason == row.expected_reason, (
            f"Case {row.id}: expected {row.expected_reason}, got {row.observed_reason}"
        )


def test_three_aggregate_evaluation_targets() -> None:
    eval_result = run_evaluations()
    by_id = {approach.id: approach for approach in eval_result.approaches}

    assert by_id["page_only"].unsupported_passes == 13
    assert by_id["page_only"].unsupported_total == 16
    assert by_id["page_only"].supported_kept == 8
    assert by_id["page_only"].supported_total == 8

    assert by_id["page_and_order"].unsupported_passes == 8
    assert by_id["page_and_order"].unsupported_total == 16
    assert by_id["page_and_order"].supported_kept == 8
    assert by_id["page_and_order"].supported_total == 8

    assert by_id["full_trace"].unsupported_passes == 0
    assert by_id["full_trace"].unsupported_total == 16
    assert by_id["full_trace"].supported_kept == 8
    assert by_id["full_trace"].supported_total == 8


def test_both_static_html_layouts_and_truncated_html() -> None:
    html_a = (FIXTURES_DIR / "capture_c02_layout_a.html").read_text(encoding="utf-8")
    html_b = (FIXTURES_DIR / "capture_c02_layout_b.html").read_text(encoding="utf-8")
    html_trunc = (FIXTURES_DIR / "capture_c02_truncated.html").read_text(encoding="utf-8")
    order_txt = (FIXTURES_DIR / "order_l41.txt").read_text(encoding="utf-8")
    insp_txt = (FIXTURES_DIR / "inspection_i8.txt").read_text(encoding="utf-8")

    bundle_a = parse_capture_html(html_a, "fixtures/capture_c02_layout_a.html")
    bundle_b = parse_capture_html(html_b, "fixtures/capture_c02_layout_b.html")
    bundle_trunc = parse_capture_html(html_trunc, "fixtures/capture_c02_truncated.html")
    order, order_refs = parse_order_receipt(order_txt, "fixtures/order_l41.txt")
    inspection, insp_refs = parse_inspection_record(insp_txt, "fixtures/inspection_i8.txt")

    assert bundle_a.layout == "offer_table_v1"
    assert bundle_b.layout == "seller_cards_v2"
    assert bundle_a.capture.complete is True
    assert bundle_b.capture.complete is True
    assert bundle_trunc.capture.complete is False

    # Layout A order: R-17 then R-82; Layout B order: R-82 then R-17
    assert [o.row for o in bundle_a.capture.offers or []] == ["R-17", "R-82"]
    assert [o.row for o in bundle_b.capture.offers or []] == ["R-82", "R-17"]

    # Same semantic verification across both layouts
    draft = DraftComplaint(**BASE_RECORD["draft"])
    res_a = verify_evidence(draft, bundle_a.capture, order, inspection)
    res_b = verify_evidence(draft, bundle_b.capture, order, inspection)
    res_trunc = verify_evidence(draft, bundle_trunc.capture, order, inspection)

    assert res_a.reason_code == "CONSISTENT"
    assert res_b.reason_code == "CONSISTENT"
    assert res_a.cited_offer_index == 0
    assert res_b.cited_offer_index == 1  # Actual array position reflects reordered Layout B!
    assert res_trunc.reason_code == "RECAPTURE"
    assert res_trunc.next_edits == []

    # Check source references exist and have valid highlight spans
    assert "capture.offers.0.seller" in bundle_a.references
    assert "capture.offers.1.seller" in bundle_b.references
    assert "order.seller" in order_refs
    assert "inspection.order_line" in insp_refs
    for ref in (
        bundle_a.references["capture.offers.0.seller"],
        bundle_b.references["capture.offers.1.seller"],
        order_refs["order.seller"],
        insp_refs["inspection.order_line"],
    ):
        assert ref.snippet is not None
        assert ref.highlight_start is not None and ref.highlight_end is not None
        assert 0 <= ref.highlight_start < ref.highlight_end <= len(ref.snippet)


def test_unclosed_truncated_html_forces_recapture() -> None:
    truncated_raw = (
        '<!doctype html><html><body>'
        '<article data-layout="offer_table_v1" data-capture-id="C-99" '
        'data-captured-at="2026-12-03T11:12:00Z" data-market="US" '
        'data-asin="DEMO000001" data-render-complete="true">'
        '<table class="offer-listing"><tbody>'
        '<tr data-offer-row="R-17" data-featured="false">'
        '<td class="col-seller"><code data-seller-id="S-17">S-17</code></td></tr>'
    )
    bundle = parse_capture_html(truncated_raw, "captures/cut_off.html")
    assert bundle.capture.complete is False


def test_round_trip_html_preserves_every_case_fixture_exactly() -> None:
    for spec in CASE_SPECS:
        raw = build_raw_case_record(spec)
        raw_cap = raw["capture"]
        for layout in ("offer_table_v1", "seller_cards_v2"):
            html_doc = render_capture_html(raw_cap, layout=layout)
            parsed = parse_capture_html(html_doc, f"test_{spec.id}_{layout}.html").capture
            assert parsed.id == raw_cap["id"]
            assert parsed.time == raw_cap["time"]
            assert parsed.market == raw_cap["market"]
            assert parsed.asin == raw_cap["asin"]
            assert parsed.image == raw_cap["image"]
            assert parsed.complete == raw_cap["complete"]
            assert [o.model_dump() for o in (parsed.offers or [])] == raw_cap["offers"]


def test_reordered_row_seller_reports_exact_array_pointer() -> None:
    capture = CaptureRecord(
        id="C-02",
        time="2026-12-03T11:12:00Z",
        market="US",
        asin="DEMO000001",
        image="PHOTO-07",
        complete=True,
        offers=[
            OfferRecord(row="R-82", seller="S-82", name="Birch", featured=True),
            OfferRecord(row="R-17", seller="S-17", name="Aster", featured=False),
        ],
    )
    draft = DraftComplaint(**BASE_RECORD["draft"]).model_copy(update={"row": "R-82"})
    order = OrderRecord(**BASE_RECORD["order"])
    inspection = InspectionRecord(**BASE_RECORD["inspection"])

    res = verify_evidence(draft, capture, order, inspection)
    assert res.reason_code == "ROW_SELLER"
    assert res.cited_offer_index == 0
    assert "capture.offers.0.seller" in res.failing_source_paths
    assert "capture.offers.1" in res.supporting_source_paths
    assert res.candidate_offer_row == "R-17"


def test_missing_records_blank_ids_and_duplicate_rows() -> None:
    base_draft = DraftComplaint(**BASE_RECORD["draft"])
    base_capture = CaptureRecord(**BASE_RECORD["capture"])
    base_order = OrderRecord(**BASE_RECORD["order"])
    base_insp = InspectionRecord(**BASE_RECORD["inspection"])

    # Blank draft field -> MISSING_DRAFT, remaining steps unchecked
    blank_draft = base_draft.model_copy(update={"seller": "   "})
    res_blank = verify_evidence(blank_draft, base_capture, base_order, base_insp)
    assert res_blank.reason_code == "MISSING_DRAFT"
    assert res_blank.checks[0].status == "failed"
    assert all(c.status == "unchecked" for c in res_blank.checks[1:])

    # Missing capture entirely -> RECAPTURE
    res_no_cap = verify_evidence(base_draft, None, base_order, base_insp)
    assert res_no_cap.reason_code == "RECAPTURE"
    assert res_no_cap.next_edits == []
    assert all(c.status == "unchecked" for c in res_no_cap.checks[2:])

    # Missing inspection -> MISSING_INSPECTION
    res_no_insp = verify_evidence(base_draft, base_capture, base_order, None)
    assert res_no_insp.reason_code == "MISSING_INSPECTION"
    assert res_no_insp.next_edits == []

    # Duplicate offer row -> RECAPTURE with both indices referenced
    dup_capture = base_capture.model_copy(
        update={
            "offers": [
                OfferRecord(row="R-17", seller="S-17", name="Aster", featured=False),
                OfferRecord(row="R-17", seller="S-82", name="Birch", featured=True),
            ]
        }
    )
    res_dup = verify_evidence(base_draft, dup_capture, base_order, base_insp)
    assert res_dup.reason_code == "RECAPTURE"
    assert "capture.offers.0.row" in res_dup.failing_source_paths
    assert "capture.offers.1.row" in res_dup.failing_source_paths
    assert res_dup.next_edits == []

    # Blank seller ID in capture -> RECAPTURE
    blank_seller_cap = base_capture.model_copy(
        update={
            "offers": [
                OfferRecord(row="R-17", seller="  ", name="Aster", featured=False),
                OfferRecord(row="R-82", seller="S-82", name="Birch", featured=True),
            ]
        }
    )
    res_blank_seller = verify_evidence(base_draft, blank_seller_cap, base_order, base_insp)
    assert res_blank_seller.reason_code == "RECAPTURE"


@pytest.mark.parametrize(
    "featured_a,featured_b,reverse_order",
    [
        (False, True, False),
        (True, False, False),
        (False, True, True),
        (True, False, True),
        (False, False, True),
        (True, True, False),
    ],
)
def test_permutations_unfamiliar_ids_and_featured_flag_never_decides(
    featured_a: bool, featured_b: bool, reverse_order: bool
) -> None:
    offers = [
        OfferRecord(row="ROW-401", seller="M-901", name="Cedar Studio", featured=featured_a),
        OfferRecord(row="ROW-402", seller="M-902", name="Linden Supply", featured=featured_b),
    ]
    if reverse_order:
        offers = list(reversed(offers))

    capture = CaptureRecord(
        id="CAP-88",
        time="2026-12-10T09:30:00Z",
        market="DE",
        asin="SKU000777",
        image="IMG-99",
        complete=True,
        offers=offers,
    )
    order = OrderRecord(line="ORD-55", market="DE", asin="SKU000777", seller="M-901")
    inspection = InspectionRecord(id="INS-33", order_line="ORD-55")

    # Step 1: Draft mistakenly cites M-902 & ROW-402
    draft_step1 = DraftComplaint(
        market="DE",
        asin="SKU000777",
        seller="M-902",
        capture="CAP-88",
        row="ROW-402",
        order_line="ORD-55",
        inspection="INS-33",
    )
    res1 = verify_evidence(draft_step1, capture, order, inspection)
    assert res1.reason_code == "ORDER_SELLER"
    assert res1.heading == "Seller mismatch"
    assert (
        res1.explanation
        == "The draft names Linden Supply (M-902). Order ORD-55 identifies Cedar Studio (M-901)."
    )
    assert [e.label for e in res1.next_edits] == ["Use order seller"]
    assert res1.next_edits[0].field == "seller"
    assert res1.next_edits[0].value == "M-901"

    # Step 2: Change ONLY seller -> ROW_SELLER
    draft_step2 = draft_step1.model_copy(update={"seller": "M-901"})
    res2 = verify_evidence(draft_step2, capture, order, inspection)
    assert res2.reason_code == "ROW_SELLER"
    assert res2.heading == "Wrong offer cited"
    assert (
        res2.explanation
        == "The draft names Cedar Studio, but row ROW-402 belongs to Linden Supply."
    )
    assert [e.label for e in res2.next_edits] == ["Cite Cedar Studio\u2019s offer"]
    assert res2.next_edits[0].field == "row"
    assert res2.next_edits[0].value == "ROW-401"

    # Step 3: Change ONLY row -> CONSISTENT regardless of featured flags or row order
    draft_step3 = draft_step2.model_copy(update={"row": "ROW-401"})
    res3 = verify_evidence(draft_step3, capture, order, inspection)
    assert res3.reason_code == "CONSISTENT"
    assert res3.heading == "Ready for review"
    assert (
        res3.explanation
        == "Order ORD-55, inspection INS-33 and offer ROW-401 trace to Cedar Studio (M-901)."
    )


def test_seller_directory_market_isolation_and_name_conflict() -> None:
    capture = CaptureRecord(
        id="C-10",
        time="2026-12-03T11:12:00Z",
        market="CA",
        asin="DEMO000001",
        complete=True,
        offers=[
            OfferRecord(row="R-1", seller="S-17", name="Aster North", featured=False),
            OfferRecord(row="R-2", seller="S-17", name="Aster Outlet", featured=True),
        ],
    )
    # Different market must NOT resolve capture display names
    us_dir = resolve_seller_directory(capture, "US", extra_seller_ids=["S-17"])
    assert us_dir["S-17"].display_name is None
    assert us_dir["S-17"].label == "S-17"

    # Matching market with conflicting names for one seller ID must flag ambiguity
    ca_dir = resolve_seller_directory(capture, "CA", extra_seller_ids=["S-17"])
    assert ca_dir["S-17"].ambiguous is True
    assert ca_dir["S-17"].display_name is None
    assert "S-17" in ca_dir["S-17"].label


def test_original_record_remains_immutable_after_verification() -> None:
    detail_before = get_case_detail("swapped")
    assert detail_before is not None
    snapshot = copy.deepcopy(detail_before.model_dump())

    draft_in = DraftComplaint(**BASE_RECORD["draft"]).model_copy(
        update={"seller": "S-82", "row": "R-82"}
    )
    cap_in = detail_before.sources.capture
    ord_in = detail_before.sources.order
    insp_in = detail_before.sources.inspection

    _ = verify_evidence(draft_in, cap_in, ord_in, insp_in)
    detail_after = get_case_detail("swapped")
    assert detail_after is not None
    assert detail_after.model_dump() == snapshot


def test_absent_receipt_has_missing_source_ref_without_fabricated_snippet() -> None:
    detail = get_case_detail("absent_receipt")
    assert detail is not None
    assert detail.sources.order is None
    assert detail.source_references["order"].missing is True
    assert detail.source_references["order"].snippet is None
    assert detail.verification.reason_code == "MISSING_ORDER"
    assert detail.verification.next_edits == []
