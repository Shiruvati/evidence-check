from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoints() -> None:
    r1 = client.get("/health")
    assert r1.status_code == 200
    assert r1.json()["status"] == "ok"

    r2 = client.get("/api/health")
    assert r2.status_code == 200
    assert r2.json()["status"] == "ok"


def test_list_cases_omits_expected_labels() -> None:
    resp = client.get("/api/cases")
    assert resp.status_code == 200
    body = resp.json()
    assert body["default_case_id"] == "swapped"
    assert body["synthetic"] is True
    assert len(body["cases"]) == 24
    for case in body["cases"]:
        assert "expected" not in case
        assert "expected_reason" not in case


def test_swapped_full_correction_walkthrough() -> None:
    # Step 1: Initial GET on swapped
    r_init = client.get("/api/cases/swapped")
    assert r_init.status_code == 200
    data = r_init.json()
    assert "expected" not in data
    assert "expected_reason" not in data

    v1 = data["verification"]
    assert v1["status"] == "hold"
    assert v1["reason_code"] == "ORDER_SELLER"
    assert v1["heading"] == "Seller mismatch"
    assert (
        v1["explanation"]
        == "The draft names Birch (S-82). Order L-41 identifies Aster (S-17)."
    )
    assert len(v1["next_edits"]) == 1
    assert v1["next_edits"][0]["label"] == "Use order seller"
    assert v1["next_edits"][0]["field"] == "seller"
    assert v1["next_edits"][0]["value"] == "S-17"

    # Step 2: Change ONLY draft.seller to S-17, keep draft.row at R-82
    draft_rev1 = {**data["original_draft"], "seller": "S-17"}
    r_step2 = client.post("/api/cases/swapped/verify", json={"draft": draft_rev1})
    assert r_step2.status_code == 200
    v2 = r_step2.json()["verification"]
    assert v2["status"] == "hold"
    assert v2["reason_code"] == "ROW_SELLER"
    assert v2["heading"] == "Wrong offer cited"
    assert (
        v2["explanation"]
        == "The draft names Aster, but row R-82 belongs to Birch."
    )
    assert v2["candidate_offer_row"] == "R-17"
    assert len(v2["next_edits"]) == 1
    assert v2["next_edits"][0]["label"] == "Cite Aster\u2019s offer"
    assert v2["next_edits"][0]["field"] == "row"
    assert v2["next_edits"][0]["value"] == "R-17"

    # Step 3: Change ONLY draft.row to R-17
    draft_rev2 = {**draft_rev1, "row": "R-17"}
    r_step3 = client.post("/api/cases/swapped/verify", json={"draft": draft_rev2})
    assert r_step3.status_code == 200
    v3 = r_step3.json()["verification"]
    assert v3["status"] == "ready"
    assert v3["reason_code"] == "CONSISTENT"
    assert v3["heading"] == "Ready for review"
    assert (
        v3["explanation"]
        == "Order L-41, inspection I-8 and offer R-17 trace to Aster (S-17)."
    )
    assert v3["next_edits"] == []
    assert all(c["status"] == "passed" for c in v3["checks"])

    # Verify original case on server was NOT mutated
    r_after = client.get("/api/cases/swapped")
    assert r_after.status_code == 200
    assert r_after.json()["original_draft"]["seller"] == "S-82"
    assert r_after.json()["original_draft"]["row"] == "R-82"


def test_wrong_row_detected_when_receipt_matches() -> None:
    resp = client.get("/api/cases/wrong_row")
    assert resp.status_code == 200
    v = resp.json()["verification"]
    assert v["reason_code"] == "ROW_SELLER"
    assert v["heading"] == "Wrong offer cited"
    assert v["explanation"] == "The draft names Aster, but row R-82 belongs to Birch."


def test_missing_evidence_cases_return_domain_results_not_500() -> None:
    for case_id, expected_code in [
        ("partial_render", "RECAPTURE"),
        ("missing_seller", "RECAPTURE"),
        ("ambiguous_row", "RECAPTURE"),
        ("missing_offer", "RECAPTURE"),
        ("missing_timestamp", "RECAPTURE"),
        ("absent_receipt", "MISSING_ORDER"),
    ]:
        resp = client.get(f"/api/cases/{case_id}")
        assert resp.status_code == 200
        v = resp.json()["verification"]
        assert v["reason_code"] == expected_code
        assert v["next_edits"] == []


def test_unknown_case_returns_structured_404() -> None:
    r_get = client.get("/api/cases/nonexistent_case")
    assert r_get.status_code == 404
    assert r_get.json()["error"]["code"] == "CASE_NOT_FOUND"

    r_post = client.post(
        "/api/cases/nonexistent_case/verify",
        json={"draft": {"market": "US"}},
    )
    assert r_post.status_code == 404
    assert r_post.json()["error"]["code"] == "CASE_NOT_FOUND"


def test_forbidden_evidence_overrides_are_rejected_with_422() -> None:
    valid_draft = {
        "market": "US",
        "asin": "DEMO000001",
        "seller": "S-17",
        "capture": "C-02",
        "row": "R-17",
        "order_line": "L-41",
        "inspection": "I-8",
    }
    for extra_key, extra_val in [
        ("order", {"line": "L-41", "market": "US", "asin": "DEMO000001", "seller": "S-82"}),
        ("capture", {"id": "C-02", "complete": True, "offers": []}),
        ("inspection", {"id": "I-8", "order_line": "L-41"}),
        ("decision", "CONSISTENT"),
        ("expected", "CONSISTENT"),
        ("status", "ready"),
    ]:
        resp = client.post(
            "/api/cases/swapped/verify",
            json={"draft": valid_draft, extra_key: extra_val},
        )
        assert resp.status_code == 422, f"Override key {extra_key} should be rejected"
        err = resp.json()["error"]
        assert err["code"] == "FORBIDDEN_OVERRIDE"

    # Extra unknown field inside draft itself must also be rejected
    resp_extra_draft = client.post(
        "/api/cases/swapped/verify",
        json={"draft": {**valid_draft, "featured": True}},
    )
    assert resp_extra_draft.status_code == 422
    assert resp_extra_draft.json()["error"]["code"] == "FORBIDDEN_OVERRIDE"


def test_invalid_requests_return_structured_422() -> None:
    # Missing draft wrapper
    r1 = client.post("/api/cases/swapped/verify", json={})
    assert r1.status_code == 422
    assert r1.json()["error"]["code"] == "VALIDATION_ERROR"

    # Wrong field type inside draft
    r2 = client.post(
        "/api/cases/swapped/verify",
        json={"draft": {"seller": 12345}},
    )
    assert r2.status_code == 422
    assert r2.json()["error"]["code"] == "VALIDATION_ERROR"


def test_repeatable_evaluation_runs() -> None:
    r1 = client.post("/api/evaluations/run")
    r2 = client.post("/api/evaluations/run")
    assert r1.status_code == 200
    assert r2.status_code == 200
    body1 = r1.json()
    body2 = r2.json()
    assert body1 == body2
    assert body1["total_cases"] == 24
    assert body1["full_reason_matches"] == 24
    assert body1["mismatches"] == []

    approaches = {a["id"]: a for a in body1["approaches"]}
    assert approaches["page_only"]["unsupported_passes"] == 13
    assert approaches["page_only"]["supported_kept"] == 8
    assert approaches["page_and_order"]["unsupported_passes"] == 8
    assert approaches["page_and_order"]["supported_kept"] == 8
    assert approaches["full_trace"]["unsupported_passes"] == 0
    assert approaches["full_trace"]["supported_kept"] == 8
