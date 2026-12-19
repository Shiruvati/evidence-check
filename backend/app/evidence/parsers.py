from __future__ import annotations

from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any

from .models import CaptureRecord, InspectionRecord, OfferRecord, OrderRecord, SourceReference


def _line_offsets(text: str) -> list[int]:
    """Return the character start offset for each 1-based line number."""
    offsets = [0]
    for idx, ch in enumerate(text):
        if ch == "\n":
            offsets.append(idx + 1)
    return offsets


def _pos_to_offset(offsets: list[int], line: int, col: int) -> int:
    line_idx = max(0, min(line - 1, len(offsets) - 1))
    return offsets[line_idx] + col


def _extract_snippet(
    raw_text: str,
    offsets: list[int],
    start_offset: int,
    end_offset: int,
    context_lines: int = 2,
) -> tuple[str, int, int, int]:
    """Return (snippet, highlight_start, highlight_end, line_start_1based)."""
    lines = raw_text.splitlines(keepends=True)
    if not lines:
        return ("", 0, 0, 1)

    start_line_idx = 0
    for idx, off in enumerate(offsets):
        if off <= start_offset:
            start_line_idx = idx
        else:
            break

    end_line_idx = start_line_idx
    for idx, off in enumerate(offsets):
        if off < end_offset:
            end_line_idx = idx
        else:
            break

    win_start = max(0, start_line_idx - context_lines)
    win_end = min(len(lines) - 1, end_line_idx + context_lines)

    base_offset = offsets[win_start]
    snippet = "".join(lines[win_start : win_end + 1]).rstrip("\r\n")
    hl_start = max(0, min(start_offset - base_offset, len(snippet)))
    hl_end = max(hl_start, min(end_offset - base_offset, len(snippet)))
    return (snippet, hl_start, hl_end, win_start + 1)


def _find_attr_span(tag_text: str, attr_name: str, tag_start_offset: int) -> tuple[int, int]:
    marker = f'{attr_name}="'
    pos = tag_text.find(marker)
    if pos == -1:
        return (tag_start_offset, tag_start_offset + len(tag_text))
    end_quote = tag_text.find('"', pos + len(marker))
    if end_quote == -1:
        return (tag_start_offset + pos, tag_start_offset + len(tag_text))
    return (tag_start_offset + pos, tag_start_offset + end_quote + 1)


@dataclass
class ParsedCaptureBundle:
    capture: CaptureRecord
    layout: str
    document_name: str
    raw_html: str
    references: dict[str, SourceReference]


class _MarketplaceCaptureHTMLParser(HTMLParser):
    """Deterministic HTMLParser supporting both Layout A (offer_table_v1) and Layout B (seller_cards_v2)."""

    def __init__(self, raw_html: str, document_name: str) -> None:
        super().__init__(convert_charrefs=True)
        self.raw_html = raw_html
        self.document_name = document_name
        self.offsets = _line_offsets(raw_html)

        self.layout: str = "offer_table_v1"
        self.capture_id: str | None = None
        self.capture_time: str | None = None
        self.market: str | None = None
        self.asin: str | None = None
        self.image: str | None = None
        self.complete: bool | None = None
        self.offers: list[OfferRecord] | None = None

        self.references: dict[str, SourceReference] = {}

        # Internal state tracking
        self._in_root = False
        self._root_start_offset: int | None = None
        self._root_tag_text: str = ""
        self._root_line: int = 1

        self._current_offer: dict[str, Any] | None = None
        self._current_offer_idx: int = -1
        self._current_offer_start: int = 0
        self._current_offer_line: int = 1
        self._current_offer_tag: str = ""

        self._capturing_name = False
        self._name_chunks: list[str] = []
        self._name_start_offset: int = 0
        self._name_line: int = 1

        self._capturing_seller = False
        self._seller_chunks: list[str] = []
        self._seller_start_offset: int = 0
        self._seller_line: int = 1

        self._saw_truncation_comment = False
        self._truncation_comment_span: tuple[int, int, int] | None = None

    def _add_ref(
        self,
        path: str,
        location: str,
        captured_value: Any,
        start_offset: int,
        end_offset: int,
        missing: bool = False,
        missing_reason: str | None = None,
    ) -> None:
        snippet, hl_start, hl_end, line_start = _extract_snippet(
            self.raw_html, self.offsets, start_offset, end_offset, context_lines=2
        )
        self.references[path] = SourceReference(
            path=path,
            source_type="capture_html",
            source_id=self.capture_id,
            document_name=self.document_name,
            layout=self.layout,
            location=location,
            captured_value=captured_value,
            snippet=snippet,
            highlight_start=hl_start,
            highlight_end=hl_end,
            line_start=line_start,
            missing=missing,
            missing_reason=missing_reason,
        )

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        line, col = self.getpos()
        start_offset = _pos_to_offset(self.offsets, line, col)
        tag_text = self.get_starttag_text() or f"<{tag}>"
        end_offset = start_offset + len(tag_text)

        # Detect Layout A root: <article data-layout="offer_table_v1" ...>
        if tag == "article" and (
            attr_map.get("data-layout") == "offer_table_v1" or "data-capture-id" in attr_map
        ):
            self.layout = "offer_table_v1"
            self._in_root = True
            self._root_start_offset = start_offset
            self._root_tag_text = tag_text
            self._root_line = line

            self.capture_id = attr_map.get("data-capture-id")
            self.capture_time = attr_map.get("data-captured-at")
            self.market = attr_map.get("data-market")
            self.asin = attr_map.get("data-asin")
            self.image = attr_map.get("data-image-ref")
            raw_complete = attr_map.get("data-render-complete")
            if raw_complete is not None:
                self.complete = raw_complete.lower() == "true"

            self._record_header_refs(
                tag_text,
                start_offset,
                line,
                id_attr="data-capture-id",
                time_attr="data-captured-at",
                market_attr="data-market",
                asin_attr="data-asin",
                image_attr="data-image-ref",
                complete_attr="data-render-complete",
            )
            return

        # Detect Layout B root: <section data-layout="seller_cards_v2" ...>
        if tag == "section" and (
            attr_map.get("data-layout") == "seller_cards_v2" or "data-snapshot-id" in attr_map
        ):
            self.layout = "seller_cards_v2"
            self._in_root = True
            self._root_start_offset = start_offset
            self._root_tag_text = tag_text
            self._root_line = line

            self.capture_id = attr_map.get("data-snapshot-id")
            self.capture_time = attr_map.get("data-utc")
            self.market = attr_map.get("data-mkt")
            self.asin = attr_map.get("data-product-code")
            self.image = attr_map.get("data-asset")
            raw_complete = attr_map.get("data-complete")
            if raw_complete is not None:
                self.complete = raw_complete.lower() in ("yes", "true", "1")

            self._record_header_refs(
                tag_text,
                start_offset,
                line,
                id_attr="data-snapshot-id",
                time_attr="data-utc",
                market_attr="data-mkt",
                asin_attr="data-product-code",
                image_attr="data-asset",
                complete_attr="data-complete",
            )
            return

        if not self._in_root:
            return

        # Layout A offer container & rows
        if self.layout == "offer_table_v1":
            if tag == "table" and "offer-listing" in (attr_map.get("class") or ""):
                if self.offers is None:
                    self.offers = []
                return

            if tag == "tr" and ("data-offer-row" in attr_map or "data-featured" in attr_map):
                if self.offers is None:
                    self.offers = []
                self._current_offer_idx = len(self.offers)
                self._current_offer_start = start_offset
                self._current_offer_line = line
                self._current_offer_tag = tag_text
                row_val = attr_map.get("data-offer-row")
                feat_raw = attr_map.get("data-featured")
                featured_val = feat_raw.lower() == "true" if feat_raw is not None else None
                self._current_offer = {
                    "row": row_val,
                    "seller": None,
                    "name": None,
                    "featured": featured_val,
                }
                row_span = _find_attr_span(tag_text, "data-offer-row", start_offset)
                self._add_ref(
                    f"capture.offers.{self._current_offer_idx}.row",
                    f"Line {line} · <tr data-offer-row>",
                    row_val,
                    row_span[0],
                    row_span[1],
                    missing=row_val is None or row_val.strip() == "",
                    missing_reason="Offer row identifier is absent in capture HTML."
                    if not row_val
                    else None,
                )
                return

            if self._current_offer is not None:
                if tag == "span" and "merchant-name" in (attr_map.get("class") or ""):
                    self._capturing_name = True
                    self._name_chunks = []
                    self._name_start_offset = start_offset
                    self._name_line = line
                elif tag == "code" and "data-seller-id" in attr_map:
                    seller_val = attr_map.get("data-seller-id")
                    self._current_offer["seller"] = seller_val
                    span = _find_attr_span(tag_text, "data-seller-id", start_offset)
                    self._add_ref(
                        f"capture.offers.{self._current_offer_idx}.seller",
                        f"Line {line} · <code data-seller-id>",
                        seller_val,
                        span[0],
                        span[1],
                        missing=seller_val is None or seller_val.strip() == "",
                        missing_reason="Seller ID attribute is blank in capture HTML."
                        if not seller_val
                        else None,
                    )
                elif tag == "td" and attr_map.get("data-seller-missing") == "true":
                    self._current_offer["seller"] = None
                    self._add_ref(
                        f"capture.offers.{self._current_offer_idx}.seller",
                        f"Line {line} · <td data-seller-missing=\"true\">",
                        None,
                        start_offset,
                        end_offset,
                        missing=True,
                        missing_reason="Seller ID is missing from this offer row in the captured HTML.",
                    )

        # Layout B offer container & rows
        elif self.layout == "seller_cards_v2":
            if tag == "ul" and "seller-stack" in (attr_map.get("class") or ""):
                if self.offers is None:
                    self.offers = []
                return

            if tag == "li" and "seller-slot" in (attr_map.get("class") or ""):
                if self.offers is None:
                    self.offers = []
                self._current_offer_idx = len(self.offers)
                self._current_offer_start = start_offset
                self._current_offer_line = line
                self._current_offer_tag = tag_text
                row_val = attr_map.get("data-slot-key")
                buybox_raw = attr_map.get("data-buybox")
                featured_val = (
                    buybox_raw in ("1", "true", "yes")
                    if buybox_raw is not None
                    else False
                )
                self._current_offer = {
                    "row": row_val,
                    "seller": None,
                    "name": None,
                    "featured": featured_val,
                }
                row_span = _find_attr_span(tag_text, "data-slot-key", start_offset)
                self._add_ref(
                    f"capture.offers.{self._current_offer_idx}.row",
                    f"Line {line} · <li data-slot-key>",
                    row_val,
                    row_span[0],
                    row_span[1],
                    missing=row_val is None or row_val.strip() == "",
                    missing_reason="Slot row key is absent in capture HTML."
                    if not row_val
                    else None,
                )
                return

            if self._current_offer is not None:
                if tag == "span" and "buybox-flag" in (attr_map.get("class") or ""):
                    self._current_offer["featured"] = True
                elif tag == "a":
                    self._capturing_name = True
                    self._name_chunks = []
                    self._name_start_offset = start_offset
                    self._name_line = line
                elif tag == "dd" and "merchant-ref" in (attr_map.get("class") or ""):
                    if attr_map.get("data-merchant-missing") == "true":
                        self._current_offer["seller"] = None
                        self._add_ref(
                            f"capture.offers.{self._current_offer_idx}.seller",
                            f"Line {line} · <dd data-merchant-missing=\"true\">",
                            None,
                            start_offset,
                            end_offset,
                            missing=True,
                            missing_reason="Merchant ID is missing from this seller card in the captured HTML.",
                        )
                    elif "data-merchant-id" in attr_map:
                        seller_val = attr_map.get("data-merchant-id")
                        self._current_offer["seller"] = seller_val
                        span = _find_attr_span(tag_text, "data-merchant-id", start_offset)
                        self._add_ref(
                            f"capture.offers.{self._current_offer_idx}.seller",
                            f"Line {line} · <dd data-merchant-id>",
                            seller_val,
                            span[0],
                            span[1],
                            missing=seller_val is None or seller_val.strip() == "",
                            missing_reason="Merchant ID attribute is blank in capture HTML."
                            if not seller_val
                            else None,
                        )
                    else:
                        self._capturing_seller = True
                        self._seller_chunks = []
                        self._seller_start_offset = start_offset
                        self._seller_line = line

    def _record_header_refs(
        self,
        tag_text: str,
        start_offset: int,
        line: int,
        *,
        id_attr: str,
        time_attr: str,
        market_attr: str,
        asin_attr: str,
        image_attr: str,
        complete_attr: str,
    ) -> None:
        self._add_ref(
            "capture",
            f"Line {line} · capture container ({self.layout})",
            self.capture_id,
            start_offset,
            start_offset + len(tag_text),
        )
        for field_name, attr_name, val in [
            ("id", id_attr, self.capture_id),
            ("time", time_attr, self.capture_time),
            ("market", market_attr, self.market),
            ("asin", asin_attr, self.asin),
            ("image", image_attr, self.image),
            ("complete", complete_attr, self.complete),
        ]:
            span = _find_attr_span(tag_text, attr_name, start_offset)
            is_missing = val is None or (isinstance(val, str) and val.strip() == "")
            reason = None
            if field_name == "time" and is_missing:
                reason = "Capture timestamp attribute is empty in the saved HTML."
            elif field_name == "complete" and val is False:
                reason = "Capture HTML marks the page render as incomplete."
            elif is_missing:
                reason = f"Capture {field_name} attribute is missing in HTML."
            self._add_ref(
                f"capture.{field_name}",
                f"Line {line} · {attr_name}",
                val,
                span[0],
                span[1],
                missing=is_missing or (field_name == "complete" and val is False),
                missing_reason=reason,
            )

    def handle_data(self, data: str) -> None:
        if self._capturing_name:
            self._name_chunks.append(data)
        if self._capturing_seller:
            self._seller_chunks.append(data)

    def handle_comment(self, data: str) -> None:
        upper = data.upper()
        if "TRUNCATED" in upper or "PARTIAL" in upper:
            self._saw_truncation_comment = True
            line, col = self.getpos()
            start_offset = _pos_to_offset(self.offsets, line, col)
            end_offset = start_offset + len(data) + 7  # <!-- ... -->
            self._truncation_comment_span = (start_offset, end_offset, line)

    def handle_endtag(self, tag: str) -> None:
        line, col = self.getpos()
        end_offset = _pos_to_offset(self.offsets, line, col) + len(f"</{tag}>")

        if self._capturing_name and (
            (self.layout == "offer_table_v1" and tag == "span")
            or (self.layout == "seller_cards_v2" and tag == "a")
        ):
            self._capturing_name = False
            name_text = "".join(self._name_chunks).strip()
            if self._current_offer is not None:
                self._current_offer["name"] = name_text
                self._add_ref(
                    f"capture.offers.{self._current_offer_idx}.name",
                    f"Line {self._name_line} · storefront label",
                    name_text,
                    self._name_start_offset,
                    end_offset,
                )
            return

        if self._capturing_seller and self.layout == "seller_cards_v2" and tag == "dd":
            self._capturing_seller = False
            seller_text = "".join(self._seller_chunks).strip()
            if self._current_offer is not None:
                self._current_offer["seller"] = seller_text or None
                self._add_ref(
                    f"capture.offers.{self._current_offer_idx}.seller",
                    f"Line {self._seller_line} · <dd class=\"merchant-ref\">",
                    seller_text or None,
                    self._seller_start_offset,
                    end_offset,
                    missing=not seller_text,
                )
            return

        if self._current_offer is not None and (
            (self.layout == "offer_table_v1" and tag == "tr")
            or (self.layout == "seller_cards_v2" and tag == "li")
        ):
            offer = OfferRecord(**self._current_offer)
            if self.offers is None:
                self.offers = []
            self.offers.append(offer)
            row_desc = f'row "{offer.row}"' if offer.row else "row (missing)"
            tag_label = f"<{tag}>"
            self._add_ref(
                f"capture.offers.{self._current_offer_idx}",
                f"Line {self._current_offer_line} · {tag_label} ({row_desc})",
                offer.model_dump(),
                self._current_offer_start,
                end_offset,
            )
            self._current_offer = None
            return

        if self._in_root and (
            (self.layout == "offer_table_v1" and tag == "article")
            or (self.layout == "seller_cards_v2" and tag == "section")
        ):
            self._in_root = False
            if self._saw_truncation_comment and self.complete is None:
                self.complete = False
            if self._saw_truncation_comment and self._truncation_comment_span is not None:
                c_start, c_end, c_line = self._truncation_comment_span
                self._add_ref(
                    "capture.complete",
                    f"Line {c_line} · truncated capture marker",
                    False,
                    c_start,
                    c_end,
                    missing=True,
                    missing_reason="Capture HTML terminated with a truncation marker before all offers rendered.",
                )


def parse_capture_html(raw_html: str, document_name: str) -> ParsedCaptureBundle:
    """Parse an offline marketplace capture HTML document using Python's HTMLParser."""
    parser = _MarketplaceCaptureHTMLParser(raw_html, document_name)
    parser.feed(raw_html)
    parser.close()

    # If the root element was never closed cleanly (truly truncated HTML file),
    # mark complete=False so unclosed HTML cannot masquerade as a complete capture.
    complete = parser.complete
    if parser._in_root:
        complete = False
        if "capture.complete" not in parser.references and parser._root_start_offset is not None:
            parser._add_ref(
                "capture.complete",
                f"Line {parser._root_line} · unclosed capture document",
                False,
                parser._root_start_offset,
                parser._root_start_offset + len(parser._root_tag_text),
                missing=True,
                missing_reason="Capture HTML ended unexpectedly before closing the listing container.",
            )

    capture = CaptureRecord(
        id=parser.capture_id,
        time=parser.capture_time,
        market=parser.market,
        asin=parser.asin,
        image=parser.image,
        complete=complete,
        offers=parser.offers,
    )
    return ParsedCaptureBundle(
        capture=capture,
        layout=parser.layout,
        document_name=document_name,
        raw_html=raw_html,
        references=parser.references,
    )


def _parse_kv_document(
    raw_text: str,
    *,
    source_type: str,
    document_name: str,
    layout: str,
    field_map: dict[str, str],
    root_path: str,
    source_id_key: str,
) -> tuple[dict[str, str | None], dict[str, SourceReference]]:
    offsets = _line_offsets(raw_text)
    lines = raw_text.splitlines()
    parsed: dict[str, str | None] = {}
    line_spans: dict[str, tuple[int, int, int, str]] = {}

    for idx, line in enumerate(lines):
        if ":" not in line:
            continue
        key, raw_val = line.split(":", 1)
        key = key.strip()
        val_str = raw_val.strip()
        if key in field_map:
            field_name = field_map[key]
            val: str | None = None if val_str == "<null>" else val_str
            parsed[field_name] = val
            start_off = offsets[idx]
            end_off = start_off + len(line)
            line_spans[field_name] = (start_off, end_off, idx + 1, key)

    source_id = parsed.get(source_id_key)
    references: dict[str, SourceReference] = {}

    # Root reference covers full document
    full_snippet = raw_text.rstrip("\r\n")
    references[root_path] = SourceReference(
        path=root_path,
        source_type=source_type,  # type: ignore[arg-type]
        source_id=source_id,
        document_name=document_name,
        layout=layout,
        location=f"Lines 1–{len(lines)} · {document_name}",
        captured_value=parsed,
        snippet=full_snippet,
        highlight_start=0,
        highlight_end=len(lines[0]) if lines else 0,
        line_start=1,
        missing=False,
    )

    for field_name, (start_off, end_off, line_no, raw_key) in line_spans.items():
        val = parsed.get(field_name)
        snippet, hl_start, hl_end, line_start = _extract_snippet(
            raw_text, offsets, start_off, end_off, context_lines=2
        )
        is_missing = val is None or val.strip() == ""
        references[f"{root_path}.{field_name}"] = SourceReference(
            path=f"{root_path}.{field_name}",
            source_type=source_type,  # type: ignore[arg-type]
            source_id=source_id,
            document_name=document_name,
            layout=layout,
            location=f"Line {line_no} · {raw_key}",
            captured_value=val,
            snippet=snippet,
            highlight_start=hl_start,
            highlight_end=hl_end,
            line_start=line_start,
            missing=is_missing,
            missing_reason=f"{raw_key} is empty in {document_name}." if is_missing else None,
        )

    return parsed, references


def parse_order_receipt(
    raw_text: str | None, document_name: str | None
) -> tuple[OrderRecord | None, dict[str, SourceReference]]:
    if raw_text is None:
        missing_ref = SourceReference(
            path="order",
            source_type="order_record",
            source_id=None,
            document_name=None,
            layout=None,
            location="No attached order receipt",
            captured_value=None,
            snippet=None,
            missing=True,
            missing_reason="No test order receipt was attached to this case.",
        )
        refs = {"order": missing_ref}
        for sub in ("line", "market", "asin", "seller"):
            refs[f"order.{sub}"] = missing_ref.model_copy(update={"path": f"order.{sub}"})
        return None, refs

    parsed, refs = _parse_kv_document(
        raw_text,
        source_type="order_record",
        document_name=document_name or "orders/receipt.txt",
        layout="receipt_text_v1",
        field_map={
            "ORDER_LINE": "line",
            "MARKET": "market",
            "PRODUCT_ID": "asin",
            "FULFILLING_SELLER_ID": "seller",
        },
        root_path="order",
        source_id_key="line",
    )
    return OrderRecord(**parsed), refs


def parse_inspection_record(
    raw_text: str | None, document_name: str | None
) -> tuple[InspectionRecord | None, dict[str, SourceReference]]:
    if raw_text is None:
        missing_ref = SourceReference(
            path="inspection",
            source_type="inspection_record",
            source_id=None,
            document_name=None,
            layout=None,
            location="No attached inspection record",
            captured_value=None,
            snippet=None,
            missing=True,
            missing_reason="No physical inspection record was attached to this case.",
        )
        refs = {"inspection": missing_ref}
        for sub in ("id", "order_line"):
            refs[f"inspection.{sub}"] = missing_ref.model_copy(
                update={"path": f"inspection.{sub}"}
            )
        return None, refs

    parsed, refs = _parse_kv_document(
        raw_text,
        source_type="inspection_record",
        document_name=document_name or "inspections/report.txt",
        layout="inspection_text_v1",
        field_map={
            "INSPECTION_ID": "id",
            "LINKED_ORDER_LINE": "order_line",
        },
        root_path="inspection",
        source_id_key="id",
    )
    return InspectionRecord(**parsed), refs
