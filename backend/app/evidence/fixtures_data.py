from __future__ import annotations

import copy
import hashlib
import json
from dataclasses import dataclass
from typing import Any

ITEM_TITLES: dict[str, str] = {
    "DEMO000001": "Arc pendant necklace",
    "DEMO000002": "Arc pendant necklace — Rose gold",
}

DEFAULT_ITEM_TITLE = "Arc pendant necklace"
DEFAULT_CASE_ID = "swapped"

BASE_RECORD: dict[str, Any] = {
    "draft": {
        "market": "US",
        "asin": "DEMO000001",
        "seller": "S-17",
        "capture": "C-02",
        "row": "R-17",
        "order_line": "L-41",
        "inspection": "I-8",
    },
    "capture": {
        "id": "C-02",
        "time": "2026-12-03T11:12:00Z",
        "market": "US",
        "asin": "DEMO000001",
        "image": "PHOTO-07",
        "complete": True,
        "offers": [
            {"row": "R-17", "seller": "S-17", "name": "Aster", "featured": False},
            {"row": "R-82", "seller": "S-82", "name": "Birch", "featured": True},
        ],
    },
    "order": {
        "line": "L-41",
        "market": "US",
        "asin": "DEMO000001",
        "seller": "S-17",
    },
    "inspection": {
        "id": "I-8",
        "order_line": "L-41",
    },
}


@dataclass(frozen=True)
class CaseSpec:
    id: str
    title: str
    patch: dict[str, Any]
    expected_reason: str
    preferred_layout: str = "offer_table_v1"


CASE_SPECS: tuple[CaseSpec, ...] = (
    CaseSpec(
        id="swapped",
        title="Swapped featured seller",
        patch={"draft.seller": "S-82", "draft.row": "R-82"},
        expected_reason="ORDER_SELLER",
    ),
    CaseSpec(
        id="featured_changed",
        title="Featured offer changed",
        patch={},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="order_matches_featured",
        title="Order matches featured offer",
        patch={"draft.seller": "S-82", "draft.row": "R-82", "order.seller": "S-82"},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="row_reordered",
        title="Offer rows reordered",
        patch={
            "capture.offers": [
                {"row": "R-82", "seller": "S-82", "name": "Birch", "featured": True},
                {"row": "R-17", "seller": "S-17", "name": "Aster", "featured": False},
            ]
        },
        expected_reason="CONSISTENT",
        preferred_layout="seller_cards_v2",
    ),
    CaseSpec(
        id="renamed_shop",
        title="Seller storefront renamed",
        patch={"capture.offers.0.name": "Aster Collective"},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="shared_name",
        title="Shared display name",
        patch={"capture.offers.1.name": "Aster"},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="new_photo",
        title="Updated product photo",
        patch={"capture.image": "PHOTO-15"},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="only_offer",
        title="Single offer on page",
        patch={
            "capture.offers": [
                {"row": "R-17", "seller": "S-17", "name": "Aster", "featured": False}
            ]
        },
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="another_market",
        title="Canadian marketplace match",
        patch={"draft.market": "CA", "capture.market": "CA", "order.market": "CA"},
        expected_reason="CONSISTENT",
    ),
    CaseSpec(
        id="wrong_row",
        title="Wrong offer row cited",
        patch={"draft.row": "R-82"},
        expected_reason="ROW_SELLER",
    ),
    CaseSpec(
        id="name_collision",
        title="Display name collision",
        patch={
            "draft.seller": "S-82",
            "draft.row": "R-82",
            "capture.offers.1.name": "Aster",
        },
        expected_reason="ORDER_SELLER",
    ),
    CaseSpec(
        id="wrong_market",
        title="Order from wrong market",
        patch={"order.market": "CA"},
        expected_reason="ORDER_MARKET",
    ),
    CaseSpec(
        id="wrong_variant",
        title="Order for different product ID",
        patch={"order.asin": "DEMO000002"},
        expected_reason="ORDER_ASIN",
    ),
    CaseSpec(
        id="invented_asin",
        title="Unmatched draft product ID",
        patch={"draft.asin": "DEMO999999"},
        expected_reason="PAGE_ASIN",
    ),
    CaseSpec(
        id="partial_render",
        title="Partial page render",
        patch={"capture.complete": False},
        expected_reason="RECAPTURE",
    ),
    CaseSpec(
        id="missing_seller",
        title="Missing seller ID in offer",
        patch={"capture.offers.0.seller": None},
        expected_reason="RECAPTURE",
    ),
    CaseSpec(
        id="ambiguous_row",
        title="Duplicate offer row ID",
        patch={"capture.offers.1.row": "R-17"},
        expected_reason="RECAPTURE",
    ),
    CaseSpec(
        id="stale_reference",
        title="Stale capture reference",
        patch={"draft.capture": "C-01"},
        expected_reason="CAPTURE_ID",
    ),
    CaseSpec(
        id="missing_offer",
        title="Cited offer absent from capture",
        patch={
            "capture.offers": [
                {"row": "R-82", "seller": "S-82", "name": "Birch", "featured": True}
            ]
        },
        expected_reason="RECAPTURE",
    ),
    CaseSpec(
        id="wrong_order_line",
        title="Wrong order line cited",
        patch={"draft.order_line": "L-40"},
        expected_reason="ORDER_LINE",
    ),
    CaseSpec(
        id="unlinked_inspection",
        title="Inspection linked to other order",
        patch={"inspection.order_line": "L-40"},
        expected_reason="INSPECTION_LINE",
    ),
    CaseSpec(
        id="wrong_inspection",
        title="Wrong inspection ID cited",
        patch={"draft.inspection": "I-2"},
        expected_reason="INSPECTION_ID",
    ),
    CaseSpec(
        id="absent_receipt",
        title="Missing test order receipt",
        patch={"order": None},
        expected_reason="MISSING_ORDER",
    ),
    CaseSpec(
        id="missing_timestamp",
        title="Capture missing timestamp",
        patch={"capture.time": ""},
        expected_reason="RECAPTURE",
    ),
)

CASE_SPEC_BY_ID: dict[str, CaseSpec] = {spec.id: spec for spec in CASE_SPECS}


def apply_dot_patch(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    """Return a fresh deep copy of base with dot-path patches safely applied."""
    record = copy.deepcopy(base)
    for dot_path, value in patch.items():
        segments = dot_path.split(".")
        target: Any = record
        for segment in segments[:-1]:
            if isinstance(target, list):
                index = int(segment)
                target = target[index]
            elif isinstance(target, dict):
                target = target[segment]
            else:
                raise KeyError(f"Cannot traverse segment '{segment}' in path '{dot_path}'")

        last = segments[-1]
        copied_val = copy.deepcopy(value)
        if isinstance(target, list):
            target[int(last)] = copied_val
        elif isinstance(target, dict):
            target[last] = copied_val
        else:
            raise KeyError(f"Cannot assign segment '{last}' in path '{dot_path}'")
    return record


def build_raw_case_record(spec: CaseSpec) -> dict[str, Any]:
    return apply_dot_patch(BASE_RECORD, spec.patch)


def compute_fixture_version() -> str:
    payload = {
        "base": BASE_RECORD,
        "cases": [
            {"id": c.id, "patch": c.patch, "layout": c.preferred_layout}
            for c in CASE_SPECS
        ],
    }
    digest = hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()[:12]
    return f"2026.12-{digest}"


FIXTURE_VERSION = compute_fixture_version()
