from __future__ import annotations

from collections import Counter
from typing import Any

from .models import (
    CaptureRecord,
    DraftComplaint,
    InspectionRecord,
    NextEditAction,
    OfferRecord,
    OrderRecord,
    ResolvedSeller,
    VerificationCheck,
    VerificationResult,
)

DRAFT_REQUIRED_FIELDS: tuple[str, ...] = (
    "market",
    "asin",
    "seller",
    "capture",
    "row",
    "order_line",
    "inspection",
)


def _is_nonblank(value: Any) -> bool:
    return isinstance(value, str) and value.strip() != ""


def resolve_seller_directory(
    capture: CaptureRecord | None,
    target_market: str | None,
    extra_seller_ids: list[str | None] | None = None,
) -> dict[str, ResolvedSeller]:
    """Resolve seller display names by stable seller ID within the matching market only."""
    names_by_seller: dict[str, list[str]] = {}
    all_ids: list[str] = []

    def _register(sid: str | None) -> None:
        if _is_nonblank(sid):
            assert sid is not None
            if sid not in all_ids:
                all_ids.append(sid)

    capture_market_matches = (
        capture is not None
        and _is_nonblank(capture.market)
        and _is_nonblank(target_market)
        and capture.market == target_market
    )

    if capture is not None and isinstance(capture.offers, list):
        for offer in capture.offers:
            _register(offer.seller)
            if capture_market_matches and _is_nonblank(offer.seller) and _is_nonblank(offer.name):
                assert offer.seller is not None and offer.name is not None
                bucket = names_by_seller.setdefault(offer.seller, [])
                if offer.name not in bucket:
                    bucket.append(offer.name)

    if extra_seller_ids:
        for sid in extra_seller_ids:
            _register(sid)

    # Detect display names shared across distinct seller IDs in the capture
    primary_name_counts: Counter[str] = Counter()
    for sid, distinct_names in names_by_seller.items():
        if len(distinct_names) == 1:
            primary_name_counts[distinct_names[0]] += 1

    directory: dict[str, ResolvedSeller] = {}
    for sid in all_ids:
        distinct_names = names_by_seller.get(sid, [])
        if len(distinct_names) == 1:
            name = distinct_names[0]
            shared = primary_name_counts[name] > 1
            directory[sid] = ResolvedSeller(
                seller_id=sid,
                display_name=name,
                names=distinct_names,
                ambiguous=False,
                label=f"{name} ({sid})",
                name_shared_with_other_seller=shared,
            )
        elif len(distinct_names) > 1:
            directory[sid] = ResolvedSeller(
                seller_id=sid,
                display_name=None,
                names=distinct_names,
                ambiguous=True,
                label=f"{sid} (conflicting names: {' / '.join(distinct_names)})",
                name_shared_with_other_seller=False,
            )
        else:
            directory[sid] = ResolvedSeller(
                seller_id=sid,
                display_name=None,
                names=[],
                ambiguous=False,
                label=sid,
                name_shared_with_other_seller=False,
            )

    return directory


def _format_seller_full(seller_id: str | None, directory: dict[str, ResolvedSeller]) -> str:
    if not _is_nonblank(seller_id):
        return "an unknown seller"
    assert seller_id is not None
    entry = directory.get(seller_id)
    return entry.label if entry else seller_id


def _format_seller_short(
    seller_id: str | None,
    directory: dict[str, ResolvedSeller],
    other_seller_id: str | None = None,
) -> str:
    """Use concise seller name when unambiguous and distinct from the compared seller."""
    if not _is_nonblank(seller_id):
        return "an unknown seller"
    assert seller_id is not None
    entry = directory.get(seller_id)
    if not entry or not entry.display_name or entry.ambiguous or entry.name_shared_with_other_seller:
        return entry.label if entry else seller_id

    if other_seller_id and other_seller_id in directory:
        other = directory[other_seller_id]
        if other.display_name and other.display_name == entry.display_name:
            return entry.label

    return entry.display_name


def _find_unambiguous_candidate_offer(
    capture: CaptureRecord | None, seller_id: str | None
) -> tuple[int, OfferRecord] | None:
    """Return (index, offer) only when exactly one valid offer matches seller_id and its row is unique."""
    if (
        capture is None
        or capture.complete is not True
        or not isinstance(capture.offers, list)
        or not _is_nonblank(seller_id)
    ):
        return None

    matches = [
        (idx, offer)
        for idx, offer in enumerate(capture.offers)
        if _is_nonblank(offer.seller)
        and offer.seller == seller_id
        and _is_nonblank(offer.row)
    ]
    if len(matches) != 1:
        return None

    candidate_idx, candidate_offer = matches[0]
    row_occurrences = sum(
        1 for offer in capture.offers if offer.row == candidate_offer.row
    )
    if row_occurrences != 1:
        return None

    return (candidate_idx, candidate_offer)


def _find_cited_offer_index(
    capture: CaptureRecord | None, row_id: str | None
) -> int | None:
    if capture is None or not isinstance(capture.offers, list) or not _is_nonblank(row_id):
        return None
    matches = [idx for idx, offer in enumerate(capture.offers) if offer.row == row_id]
    if len(matches) == 1:
        return matches[0]
    return None


def _build_remaining_unchecked(start_step: int) -> list[VerificationCheck]:
    templates = {
        1: ("draft_fields", "Draft completeness"),
        2: ("capture_integrity", "Capture completeness"),
        3: ("capture_match", "Capture, market & product ID"),
        4: ("offer_ownership", "Cited offer ownership"),
        5: ("order_match", "Test order receipt match"),
        6: ("inspection_chain", "Inspection link"),
    }
    out: list[VerificationCheck] = []
    for step in range(start_step, 7):
        cid, label = templates[step]
        out.append(
            VerificationCheck(
                step=step,
                id=cid,
                label=label,
                status="unchecked",
                reason_code=None,
                detail="Not checked until earlier step resolves.",
                source_paths=[],
            )
        )
    return out


def verify_evidence(
    draft: DraftComplaint | None,
    capture: CaptureRecord | None,
    order: OrderRecord | None,
    inspection: InspectionRecord | None,
) -> VerificationResult:
    """Pure deterministic verifier following rules 1–8 strictly in order."""
    safe_draft = draft.model_copy(deep=True) if draft is not None else DraftComplaint()
    extra_ids = [safe_draft.seller, order.seller if order is not None else None]
    directory = resolve_seller_directory(capture, safe_draft.market, extra_seller_ids=extra_ids)
    cited_idx = _find_cited_offer_index(capture, safe_draft.row)

    checks: list[VerificationCheck] = []

    # ------------------------------------------------------------------
    # Step 1: All seven draft fields must exist and be nonblank strings.
    # ------------------------------------------------------------------
    missing_draft_fields = [
        f for f in DRAFT_REQUIRED_FIELDS if not _is_nonblank(getattr(safe_draft, f, None))
    ]
    if draft is None or missing_draft_fields:
        checks.append(
            VerificationCheck(
                step=1,
                id="draft_fields",
                label="Draft completeness",
                status="failed",
                reason_code="MISSING_DRAFT",
                detail=f"Missing required draft fields: {', '.join(missing_draft_fields)}.",
                source_paths=[],
            )
        )
        checks.extend(_build_remaining_unchecked(2))
        return VerificationResult(
            status="hold",
            tone="missing",
            reason_code="MISSING_DRAFT",
            heading="Incomplete draft",
            explanation=(
                f"The draft complaint is missing required fields ({', '.join(missing_draft_fields)})."
            ),
            next_step="Complete all seven required draft fields before checking evidence.",
            checked_draft=safe_draft,
            failing_draft_fields=missing_draft_fields,
            failing_source_paths=[],
            supporting_source_paths=[],
            cited_offer_index=cited_idx,
            observed_values={"missing_draft_fields": missing_draft_fields},
            primary_inspect_path="capture" if capture is not None else None,
            primary_inspect_label="Inspect capture" if capture is not None else None,
            next_edits=[],
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=1,
            id="draft_fields",
            label="Draft completeness",
            status="passed",
            detail="All seven draft identifiers are present.",
            source_paths=[],
        )
    )

    # ------------------------------------------------------------------
    # Step 2: Capture id, time, market, asin, offers list, complete === True.
    # ------------------------------------------------------------------
    if capture is None:
        checks.append(
            VerificationCheck(
                step=2,
                id="capture_integrity",
                label="Capture completeness",
                status="failed",
                reason_code="RECAPTURE",
                detail="No marketplace capture record is attached.",
                source_paths=["capture"],
            )
        )
        checks.extend(_build_remaining_unchecked(3))
        return VerificationResult(
            status="recapture",
            tone="missing",
            reason_code="RECAPTURE",
            heading="New capture needed",
            explanation="No marketplace page capture is attached to this case.",
            next_step="Record a complete marketplace capture before reviewing seller attribution.",
            checked_draft=safe_draft,
            failing_draft_fields=[],
            failing_source_paths=["capture"],
            supporting_source_paths=[],
            cited_offer_index=None,
            observed_values={"capture": None},
            primary_inspect_path="capture",
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    capture_missing_fields: list[str] = []
    if not _is_nonblank(capture.id):
        capture_missing_fields.append("id")
    if not _is_nonblank(capture.time):
        capture_missing_fields.append("time")
    if not _is_nonblank(capture.market):
        capture_missing_fields.append("market")
    if not _is_nonblank(capture.asin):
        capture_missing_fields.append("asin")
    if not isinstance(capture.offers, list):
        capture_missing_fields.append("offers")

    if capture.complete is not True or capture_missing_fields:
        cap_label = capture.id if _is_nonblank(capture.id) else "attached capture"
        failing_paths: list[str] = []
        if capture.complete is not True:
            failing_paths.append("capture.complete")
        for mf in capture_missing_fields:
            failing_paths.append(f"capture.{mf}")
        if not failing_paths:
            failing_paths.append("capture")

        if capture.complete is not True:
            explanation = (
                f"Capture {cap_label} did not finish rendering all offers. "
                "Request a new capture before attributing a seller."
            )
            detail = f"Capture {cap_label} is marked incomplete (complete={capture.complete})."
        elif "time" in capture_missing_fields:
            explanation = (
                f"Capture {cap_label} is missing its UTC timestamp. "
                "Request a new capture with a recorded timestamp."
            )
            detail = f"Capture {cap_label} has no capture timestamp."
        else:
            explanation = (
                f"Capture {cap_label} is missing required metadata "
                f"({', '.join(capture_missing_fields)}). Request a new capture."
            )
            detail = f"Capture missing fields: {', '.join(capture_missing_fields)}."

        checks.append(
            VerificationCheck(
                step=2,
                id="capture_integrity",
                label="Capture completeness",
                status="failed",
                reason_code="RECAPTURE",
                detail=detail,
                source_paths=failing_paths,
            )
        )
        checks.extend(_build_remaining_unchecked(3))
        return VerificationResult(
            status="recapture",
            tone="missing",
            reason_code="RECAPTURE",
            heading="New capture needed",
            explanation=explanation,
            next_step="Request a fresh, complete marketplace page capture. Do not infer missing fields.",
            checked_draft=safe_draft,
            failing_draft_fields=[],
            failing_source_paths=failing_paths,
            supporting_source_paths=[],
            cited_offer_index=cited_idx,
            observed_values={
                "capture_id": capture.id,
                "capture_complete": capture.complete,
                "capture_time": capture.time,
                "missing_capture_fields": capture_missing_fields,
            },
            primary_inspect_path=failing_paths[0],
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=2,
            id="capture_integrity",
            label="Capture completeness",
            status="passed",
            detail=f"Capture {capture.id} rendered completely at {capture.time}.",
            source_paths=["capture.complete", "capture.time"],
        )
    )

    # ------------------------------------------------------------------
    # Step 3: draft.capture == capture.id, market, asin (in order).
    # ------------------------------------------------------------------
    if safe_draft.capture != capture.id:
        checks.append(
            VerificationCheck(
                step=3,
                id="capture_match",
                label="Capture, market & product ID",
                status="failed",
                reason_code="CAPTURE_ID",
                detail=f"Draft cites {safe_draft.capture}; attached capture is {capture.id}.",
                source_paths=["capture.id"],
            )
        )
        checks.extend(_build_remaining_unchecked(4))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="CAPTURE_ID",
            heading="Stale capture reference",
            explanation=(
                f"The draft cites capture {safe_draft.capture}, but the attached record is capture {capture.id}."
            ),
            next_step="Confirm the draft references the attached capture before attributing an offer.",
            checked_draft=safe_draft,
            failing_draft_fields=["capture"],
            failing_source_paths=["capture.id"],
            supporting_source_paths=[],
            cited_offer_index=cited_idx,
            observed_values={"draft_capture": safe_draft.capture, "capture_id": capture.id},
            primary_inspect_path="capture.id",
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.market != capture.market:
        checks.append(
            VerificationCheck(
                step=3,
                id="capture_match",
                label="Capture, market & product ID",
                status="failed",
                reason_code="PAGE_MARKET",
                detail=f"Draft specifies market {safe_draft.market}; capture is {capture.market}.",
                source_paths=["capture.market"],
            )
        )
        checks.extend(_build_remaining_unchecked(4))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="PAGE_MARKET",
            heading="Market mismatch",
            explanation=(
                f"The draft specifies market {safe_draft.market}, but capture {capture.id} was recorded on {capture.market}."
            ),
            next_step="Verify the marketplace code matches the captured product page.",
            checked_draft=safe_draft,
            failing_draft_fields=["market"],
            failing_source_paths=["capture.market"],
            supporting_source_paths=[],
            cited_offer_index=cited_idx,
            observed_values={"draft_market": safe_draft.market, "capture_market": capture.market},
            primary_inspect_path="capture.market",
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.asin != capture.asin:
        checks.append(
            VerificationCheck(
                step=3,
                id="capture_match",
                label="Capture, market & product ID",
                status="failed",
                reason_code="PAGE_ASIN",
                detail=f"Draft cites {safe_draft.asin}; capture shows {capture.asin}.",
                source_paths=["capture.asin"],
            )
        )
        checks.extend(_build_remaining_unchecked(4))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="PAGE_ASIN",
            heading="Product ID mismatch",
            explanation=(
                f"The draft cites product {safe_draft.asin}, but capture {capture.id} shows {capture.asin}."
            ),
            next_step="Check the product ID in the draft against the captured listing.",
            checked_draft=safe_draft,
            failing_draft_fields=["asin"],
            failing_source_paths=["capture.asin"],
            supporting_source_paths=[],
            cited_offer_index=cited_idx,
            observed_values={"draft_asin": safe_draft.asin, "capture_asin": capture.asin},
            primary_inspect_path="capture.asin",
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=3,
            id="capture_match",
            label="Capture, market & product ID",
            status="passed",
            detail=f"Capture {capture.id}, market {capture.market} and product {capture.asin} match.",
            source_paths=["capture.id", "capture.market", "capture.asin"],
        )
    )

    # ------------------------------------------------------------------
    # Step 4: Locate all offers with row == draft.row.
    # Require exactly one and a nonblank seller ID, else RECAPTURE.
    # Compare that precise offer's seller with draft.seller -> ROW_SELLER.
    # ------------------------------------------------------------------
    assert isinstance(capture.offers, list)
    matching_rows: list[tuple[int, OfferRecord]] = [
        (idx, offer)
        for idx, offer in enumerate(capture.offers)
        if offer.row == safe_draft.row
    ]

    if len(matching_rows) == 0:
        checks.append(
            VerificationCheck(
                step=4,
                id="offer_ownership",
                label="Cited offer ownership",
                status="failed",
                reason_code="RECAPTURE",
                detail=f"Offer row {safe_draft.row} was not found in capture {capture.id}.",
                source_paths=["capture"],
            )
        )
        checks.extend(_build_remaining_unchecked(5))
        return VerificationResult(
            status="recapture",
            tone="missing",
            reason_code="RECAPTURE",
            heading="New capture needed",
            explanation=(
                f"Cited offer row {safe_draft.row} is not present in capture {capture.id}. "
                "Request a new capture before attributing a seller."
            ),
            next_step="Request a new capture containing the cited offer row; do not assume another offer.",
            checked_draft=safe_draft,
            failing_draft_fields=["row"],
            failing_source_paths=["capture"],
            supporting_source_paths=[],
            cited_offer_index=None,
            observed_values={
                "draft_row": safe_draft.row,
                "available_rows": [o.row for o in capture.offers],
            },
            primary_inspect_path="capture",
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    if len(matching_rows) > 1:
        dup_paths = [f"capture.offers.{idx}.row" for idx, _ in matching_rows]
        dup_row_paths = [f"capture.offers.{idx}" for idx, _ in matching_rows]
        checks.append(
            VerificationCheck(
                step=4,
                id="offer_ownership",
                label="Cited offer ownership",
                status="failed",
                reason_code="RECAPTURE",
                detail=(
                    f"Offer row {safe_draft.row} appears {len(matching_rows)} times in capture {capture.id}."
                ),
                source_paths=dup_paths,
            )
        )
        checks.extend(_build_remaining_unchecked(5))
        return VerificationResult(
            status="recapture",
            tone="missing",
            reason_code="RECAPTURE",
            heading="New capture needed",
            explanation=(
                f"Offer row {safe_draft.row} appears {len(matching_rows)} times in capture {capture.id}. "
                "Attribution is ambiguous until a clean capture is recorded."
            ),
            next_step="Request a new capture with unique offer row identifiers.",
            checked_draft=safe_draft,
            failing_draft_fields=["row"],
            failing_source_paths=dup_paths + dup_row_paths,
            supporting_source_paths=[],
            cited_offer_index=None,
            observed_values={
                "draft_row": safe_draft.row,
                "duplicate_indices": [idx for idx, _ in matching_rows],
            },
            primary_inspect_path=dup_paths[0],
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    matched_idx, matched_offer = matching_rows[0]
    seller_ptr = f"capture.offers.{matched_idx}.seller"
    row_ptr = f"capture.offers.{matched_idx}"

    if not _is_nonblank(matched_offer.seller):
        checks.append(
            VerificationCheck(
                step=4,
                id="offer_ownership",
                label="Cited offer ownership",
                status="failed",
                reason_code="RECAPTURE",
                detail=f"Offer row {safe_draft.row} at index {matched_idx} has no seller ID.",
                source_paths=[seller_ptr, row_ptr],
            )
        )
        checks.extend(_build_remaining_unchecked(5))
        return VerificationResult(
            status="recapture",
            tone="missing",
            reason_code="RECAPTURE",
            heading="New capture needed",
            explanation=(
                f"Offer row {safe_draft.row} in capture {capture.id} has no seller ID. "
                "Request a new capture before proceeding."
            ),
            next_step="Request a complete capture where the cited offer contains a stable seller ID.",
            checked_draft=safe_draft,
            failing_draft_fields=["row"],
            failing_source_paths=[seller_ptr, row_ptr],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={
                "draft_row": safe_draft.row,
                "offer_index": matched_idx,
                "offer_seller": matched_offer.seller,
            },
            primary_inspect_path=seller_ptr,
            primary_inspect_label="Inspect capture",
            next_edits=[],
            checks=checks,
        )

    if matched_offer.seller != safe_draft.seller:
        draft_short = _format_seller_short(
            safe_draft.seller, directory, other_seller_id=matched_offer.seller
        )
        row_short = _format_seller_short(
            matched_offer.seller, directory, other_seller_id=safe_draft.seller
        )
        candidate = _find_unambiguous_candidate_offer(capture, safe_draft.seller)
        next_edits: list[NextEditAction] = []
        supporting_paths: list[str] = []
        candidate_row: str | None = None

        if candidate is not None:
            cand_idx, cand_offer = candidate
            assert cand_offer.row is not None
            candidate_row = cand_offer.row
            supporting_paths.append(f"capture.offers.{cand_idx}")
            supporting_paths.append(f"capture.offers.{cand_idx}.row")
            cand_entry = directory.get(safe_draft.seller or "")
            if (
                cand_entry
                and cand_entry.display_name
                and not cand_entry.ambiguous
                and not cand_entry.name_shared_with_other_seller
            ):
                cta_label = f"Cite {cand_entry.display_name}\u2019s offer"
            else:
                cta_label = f"Cite offer {candidate_row}"
            next_edits.append(
                NextEditAction(
                    id="cite_matching_offer",
                    label=cta_label,
                    field="row",
                    value=candidate_row,
                    description=(
                        f"Update only draft.row from {safe_draft.row} to {candidate_row}."
                    ),
                    primary=True,
                )
            )

        # Also check whether an order supports switching seller if no candidate offer exists
        if (
            not next_edits
            and order is not None
            and _is_nonblank(order.line)
            and _is_nonblank(order.market)
            and _is_nonblank(order.asin)
            and _is_nonblank(order.seller)
            and order.line == safe_draft.order_line
            and order.market == safe_draft.market
            and order.asin == safe_draft.asin
            and order.seller != safe_draft.seller
        ):
            assert order.seller is not None
            supporting_paths.append("order.seller")
            next_edits.append(
                NextEditAction(
                    id="use_order_seller",
                    label="Use order seller",
                    field="seller",
                    value=order.seller,
                    description=(
                        f"Update only draft.seller from {safe_draft.seller} to {order.seller}."
                    ),
                    primary=True,
                )
            )

        checks.append(
            VerificationCheck(
                step=4,
                id="offer_ownership",
                label="Cited offer ownership",
                status="failed",
                reason_code="ROW_SELLER",
                detail=(
                    f"Row {safe_draft.row} at index {matched_idx} belongs to "
                    f"{_format_seller_full(matched_offer.seller, directory)}, not "
                    f"{_format_seller_full(safe_draft.seller, directory)}."
                ),
                source_paths=[seller_ptr, row_ptr],
            )
        )
        checks.extend(_build_remaining_unchecked(5))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="ROW_SELLER",
            heading="Wrong offer cited",
            explanation=(
                f"The draft names {draft_short}, but row {safe_draft.row} belongs to {row_short}."
            ),
            next_step=(
                f"Cite offer row {candidate_row} for {draft_short}, or review the captured offers."
                if candidate_row
                else "Inspect the captured offers and verify which offer row belongs to the drafted seller."
            ),
            checked_draft=safe_draft,
            failing_draft_fields=["row"],
            failing_source_paths=[seller_ptr, row_ptr],
            supporting_source_paths=supporting_paths,
            candidate_offer_row=candidate_row,
            cited_offer_index=matched_idx,
            observed_values={
                "draft_seller": safe_draft.seller,
                "draft_row": safe_draft.row,
                "offer_index": matched_idx,
                "offer_seller": matched_offer.seller,
                "candidate_offer_row": candidate_row,
            },
            primary_inspect_path=seller_ptr,
            primary_inspect_label="Inspect cited offer",
            next_edits=next_edits,
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=4,
            id="offer_ownership",
            label="Cited offer ownership",
            status="passed",
            detail=(
                f"Row {safe_draft.row} (index {matched_idx}) belongs to "
                f"{_format_seller_full(matched_offer.seller, directory)}."
            ),
            source_paths=[row_ptr, seller_ptr],
        )
    )

    # ------------------------------------------------------------------
    # Step 5: Require order line, market, asin, seller.
    # Compare order_line, market, asin, seller in that order.
    # ------------------------------------------------------------------
    if order is None:
        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="MISSING_ORDER",
                detail="No test order receipt is attached.",
                source_paths=["order"],
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="missing",
            reason_code="MISSING_ORDER",
            heading="Test order missing",
            explanation=(
                f"No test order receipt is attached for order line {safe_draft.order_line}."
            ),
            next_step="Attach the independent test order receipt before reviewing seller attribution.",
            checked_draft=safe_draft,
            failing_draft_fields=["order_line"],
            failing_source_paths=["order"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"draft_order_line": safe_draft.order_line, "order": None},
            primary_inspect_path="order",
            primary_inspect_label="Inspect order record",
            next_edits=[],
            checks=checks,
        )

    missing_order_fields = [
        f for f in ("line", "market", "asin", "seller") if not _is_nonblank(getattr(order, f, None))
    ]
    if missing_order_fields:
        missing_paths = [f"order.{f}" for f in missing_order_fields]
        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="MISSING_ORDER",
                detail=f"Order receipt is missing fields: {', '.join(missing_order_fields)}.",
                source_paths=missing_paths,
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="missing",
            reason_code="MISSING_ORDER",
            heading="Incomplete test order",
            explanation=(
                f"The attached test order receipt is missing required fields ({', '.join(missing_order_fields)})."
            ),
            next_step="Obtain a complete test order receipt before attributing the seller.",
            checked_draft=safe_draft,
            failing_draft_fields=["order_line"],
            failing_source_paths=missing_paths,
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"missing_order_fields": missing_order_fields},
            primary_inspect_path=missing_paths[0],
            primary_inspect_label="Inspect order",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.order_line != order.line:
        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="ORDER_LINE",
                detail=f"Draft cites order line {safe_draft.order_line}; receipt is {order.line}.",
                source_paths=["order.line"],
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="ORDER_LINE",
            heading="Order line mismatch",
            explanation=(
                f"The draft cites order line {safe_draft.order_line}, but the attached receipt is for {order.line}."
            ),
            next_step="Confirm the draft references the correct test order line.",
            checked_draft=safe_draft,
            failing_draft_fields=["order_line"],
            failing_source_paths=["order.line"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"draft_order_line": safe_draft.order_line, "order_line": order.line},
            primary_inspect_path="order.line",
            primary_inspect_label="Inspect order",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.market != order.market:
        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="ORDER_MARKET",
                detail=f"Draft targets market {safe_draft.market}; order {order.line} is on {order.market}.",
                source_paths=["order.market"],
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="ORDER_MARKET",
            heading="Order market mismatch",
            explanation=(
                f"The draft specifies market {safe_draft.market}, but order {order.line} was placed on {order.market}."
            ),
            next_step="Match the draft and capture to an order from the same marketplace.",
            checked_draft=safe_draft,
            failing_draft_fields=["market"],
            failing_source_paths=["order.market"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"draft_market": safe_draft.market, "order_market": order.market},
            primary_inspect_path="order.market",
            primary_inspect_label="Inspect order",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.asin != order.asin:
        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="ORDER_ASIN",
                detail=f"Draft cites {safe_draft.asin}; order {order.line} purchased {order.asin}.",
                source_paths=["order.asin"],
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="ORDER_ASIN",
            heading="Order product mismatch",
            explanation=(
                f"The draft cites {safe_draft.asin}, but order {order.line} purchased product {order.asin}."
            ),
            next_step="Verify the test purchase covers the exact product ID named in the draft.",
            checked_draft=safe_draft,
            failing_draft_fields=["asin"],
            failing_source_paths=["order.asin"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"draft_asin": safe_draft.asin, "order_asin": order.asin},
            primary_inspect_path="order.asin",
            primary_inspect_label="Inspect order",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.seller != order.seller:
        assert order.seller is not None
        draft_full = _format_seller_full(safe_draft.seller, directory)
        order_full = _format_seller_full(order.seller, directory)
        next_edits = [
            NextEditAction(
                id="use_order_seller",
                label="Use order seller",
                field="seller",
                value=order.seller,
                description=(
                    f"Update only draft.seller from {safe_draft.seller} to {order.seller}."
                ),
                primary=True,
            )
        ]
        # Highlight both the order's seller and the draft's currently cited offer row
        failing_sources = ["order.seller", row_ptr]
        supporting_sources: list[str] = ["order.seller"]
        order_cand = _find_unambiguous_candidate_offer(capture, order.seller)
        if order_cand is not None:
            supporting_sources.append(f"capture.offers.{order_cand[0]}")

        checks.append(
            VerificationCheck(
                step=5,
                id="order_match",
                label="Test order receipt match",
                status="failed",
                reason_code="ORDER_SELLER",
                detail=f"Draft names {draft_full}; order {order.line} identifies {order_full}.",
                source_paths=["order.seller", row_ptr],
            )
        )
        checks.extend(_build_remaining_unchecked(6))
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="ORDER_SELLER",
            heading="Seller mismatch",
            explanation=(
                f"The draft names {draft_full}. Order {order.line} identifies {order_full}."
            ),
            next_step=f"Update the draft seller to {order_full} from order {order.line}, then verify the cited offer row.",
            checked_draft=safe_draft,
            failing_draft_fields=["seller"],
            failing_source_paths=failing_sources,
            supporting_source_paths=supporting_sources,
            candidate_offer_row=None,
            cited_offer_index=matched_idx,
            observed_values={
                "draft_seller": safe_draft.seller,
                "order_seller": order.seller,
                "order_line": order.line,
                "cited_row": safe_draft.row,
                "cited_offer_index": matched_idx,
            },
            primary_inspect_path="order.seller",
            primary_inspect_label="Inspect order",
            next_edits=next_edits,
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=5,
            id="order_match",
            label="Test order receipt match",
            status="passed",
            detail=(
                f"Order {order.line} matches market {order.market}, product {order.asin} "
                f"and seller {_format_seller_full(order.seller, directory)}."
            ),
            source_paths=["order.line", "order.market", "order.asin", "order.seller"],
        )
    )

    # ------------------------------------------------------------------
    # Step 6: Require inspection id and order_line, else MISSING_INSPECTION.
    # Check draft.inspection == inspection.id, then inspection.order_line == order.line.
    # ------------------------------------------------------------------
    if inspection is None:
        checks.append(
            VerificationCheck(
                step=6,
                id="inspection_chain",
                label="Inspection link",
                status="failed",
                reason_code="MISSING_INSPECTION",
                detail="No inspection record is attached.",
                source_paths=["inspection"],
            )
        )
        return VerificationResult(
            status="hold",
            tone="missing",
            reason_code="MISSING_INSPECTION",
            heading="Inspection record missing",
            explanation=(
                f"No physical inspection record is attached for {safe_draft.inspection}."
            ),
            next_step="Attach the inspection record linked to the test purchase before reviewing.",
            checked_draft=safe_draft,
            failing_draft_fields=["inspection"],
            failing_source_paths=["inspection"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"draft_inspection": safe_draft.inspection, "inspection": None},
            primary_inspect_path="inspection",
            primary_inspect_label="Inspect inspection record",
            next_edits=[],
            checks=checks,
        )

    missing_insp_fields = [
        f for f in ("id", "order_line") if not _is_nonblank(getattr(inspection, f, None))
    ]
    if missing_insp_fields:
        missing_paths = [f"inspection.{f}" for f in missing_insp_fields]
        checks.append(
            VerificationCheck(
                step=6,
                id="inspection_chain",
                label="Inspection link",
                status="failed",
                reason_code="MISSING_INSPECTION",
                detail=f"Inspection record is missing fields: {', '.join(missing_insp_fields)}.",
                source_paths=missing_paths,
            )
        )
        return VerificationResult(
            status="hold",
            tone="missing",
            reason_code="MISSING_INSPECTION",
            heading="Incomplete inspection record",
            explanation=(
                f"The attached inspection record is missing required fields ({', '.join(missing_insp_fields)})."
            ),
            next_step="Obtain a complete inspection record before proceeding.",
            checked_draft=safe_draft,
            failing_draft_fields=["inspection"],
            failing_source_paths=missing_paths,
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={"missing_inspection_fields": missing_insp_fields},
            primary_inspect_path=missing_paths[0],
            primary_inspect_label="Inspect inspection",
            next_edits=[],
            checks=checks,
        )

    if safe_draft.inspection != inspection.id:
        checks.append(
            VerificationCheck(
                step=6,
                id="inspection_chain",
                label="Inspection link",
                status="failed",
                reason_code="INSPECTION_ID",
                detail=f"Draft cites {safe_draft.inspection}; attached record is {inspection.id}.",
                source_paths=["inspection.id"],
            )
        )
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="INSPECTION_ID",
            heading="Inspection ID mismatch",
            explanation=(
                f"The draft cites inspection {safe_draft.inspection}, but the attached record is {inspection.id}."
            ),
            next_step="Confirm the draft cites the inspection record attached to this case.",
            checked_draft=safe_draft,
            failing_draft_fields=["inspection"],
            failing_source_paths=["inspection.id"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={
                "draft_inspection": safe_draft.inspection,
                "inspection_id": inspection.id,
            },
            primary_inspect_path="inspection.id",
            primary_inspect_label="Inspect inspection",
            next_edits=[],
            checks=checks,
        )

    if inspection.order_line != order.line:
        checks.append(
            VerificationCheck(
                step=6,
                id="inspection_chain",
                label="Inspection link",
                status="failed",
                reason_code="INSPECTION_LINE",
                detail=(
                    f"Inspection {inspection.id} links to order line {inspection.order_line}, "
                    f"not {order.line}."
                ),
                source_paths=["inspection.order_line", "order.line"],
            )
        )
        return VerificationResult(
            status="hold",
            tone="hold",
            reason_code="INSPECTION_LINE",
            heading="Unlinked inspection",
            explanation=(
                f"Inspection {inspection.id} references order line {inspection.order_line}, not order {order.line}."
            ),
            next_step="Verify the inspection report belongs to the same test order line before review.",
            checked_draft=safe_draft,
            failing_draft_fields=["inspection", "order_line"],
            failing_source_paths=["inspection.order_line", "order.line"],
            supporting_source_paths=[],
            cited_offer_index=matched_idx,
            observed_values={
                "inspection_id": inspection.id,
                "inspection_order_line": inspection.order_line,
                "order_line": order.line,
            },
            primary_inspect_path="inspection.order_line",
            primary_inspect_label="Inspect inspection",
            next_edits=[],
            checks=checks,
        )

    checks.append(
        VerificationCheck(
            step=6,
            id="inspection_chain",
            label="Inspection link",
            status="passed",
            detail=f"Inspection {inspection.id} links cleanly to order {order.line}.",
            source_paths=["inspection.id", "inspection.order_line"],
        )
    )

    # ------------------------------------------------------------------
    # Step 7: All checks passed -> CONSISTENT ("Ready for review" only).
    # ------------------------------------------------------------------
    seller_full = _format_seller_full(safe_draft.seller, directory)
    return VerificationResult(
        status="ready",
        tone="consistent",
        reason_code="CONSISTENT",
        heading="Ready for review",
        explanation=(
            f"Order {order.line}, inspection {inspection.id} and offer {safe_draft.row} "
            f"trace to {seller_full}."
        ),
        next_step="Evidence trace is consistent. Ready for human reviewer decision only.",
        checked_draft=safe_draft,
        failing_draft_fields=[],
        failing_source_paths=[],
        supporting_source_paths=[row_ptr, "order.seller", "inspection.order_line"],
        candidate_offer_row=None,
        cited_offer_index=matched_idx,
        observed_values={
            "seller": safe_draft.seller,
            "row": safe_draft.row,
            "offer_index": matched_idx,
            "order_line": order.line,
            "inspection_id": inspection.id,
            "capture_id": capture.id,
        },
        primary_inspect_path=row_ptr,
        primary_inspect_label="Inspect offer",
        next_edits=[],
        checks=checks,
    )


def evaluate_page_only(
    draft: DraftComplaint | None, capture: CaptureRecord | None
) -> bool:
    """Page only: checks draft market & ASIN against capture and finds draft seller anywhere in offers."""
    if draft is None or capture is None:
        return False
    if not (
        _is_nonblank(draft.market)
        and _is_nonblank(draft.asin)
        and _is_nonblank(draft.seller)
        and _is_nonblank(capture.market)
        and _is_nonblank(capture.asin)
        and isinstance(capture.offers, list)
    ):
        return False
    if draft.market != capture.market or draft.asin != capture.asin:
        return False
    return any(
        _is_nonblank(offer.seller) and offer.seller == draft.seller
        for offer in capture.offers
    )


def evaluate_page_and_order(
    draft: DraftComplaint | None,
    capture: CaptureRecord | None,
    order: OrderRecord | None,
) -> bool:
    """Page + order: Page only PLUS matching order market, ASIN, and seller (ignores row & inspection)."""
    if not evaluate_page_only(draft, capture):
        return False
    assert draft is not None
    if order is None:
        return False
    if not (
        _is_nonblank(order.market)
        and _is_nonblank(order.asin)
        and _is_nonblank(order.seller)
    ):
        return False
    return (
        order.market == draft.market
        and order.asin == draft.asin
        and order.seller == draft.seller
    )


def evaluate_full_trace(
    draft: DraftComplaint | None,
    capture: CaptureRecord | None,
    order: OrderRecord | None,
    inspection: InspectionRecord | None,
) -> VerificationResult:
    """Full trace: calls the exact same pure verifier as the interactive reviewer."""
    return verify_evidence(draft, capture, order, inspection)
