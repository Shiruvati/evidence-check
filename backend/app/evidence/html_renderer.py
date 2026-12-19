from __future__ import annotations

from html import escape
from typing import Any

from .fixtures_data import DEFAULT_ITEM_TITLE, ITEM_TITLES


def _attr(value: str | None) -> str:
    if value is None:
        return ""
    return escape(str(value), quote=True)


def render_capture_html_layout_a(capture: dict[str, Any]) -> str:
    """Render a synthetic marketplace capture into Layout A (offer_table_v1)."""
    cap_id = capture.get("id")
    cap_time = capture.get("time")
    market = capture.get("market")
    asin = capture.get("asin")
    image = capture.get("image")
    complete = capture.get("complete")
    offers = capture.get("offers")
    item_title = ITEM_TITLES.get(str(asin or ""), DEFAULT_ITEM_TITLE)

    attrs = [
        'class="marketplace-capture layout-offer-table"',
        'data-layout="offer_table_v1"',
    ]
    if cap_id is not None:
        attrs.append(f'data-capture-id="{_attr(cap_id)}"')
    if cap_time is not None:
        attrs.append(f'data-captured-at="{_attr(cap_time)}"')
    if market is not None:
        attrs.append(f'data-market="{_attr(market)}"')
    if asin is not None:
        attrs.append(f'data-asin="{_attr(asin)}"')
    if image is not None:
        attrs.append(f'data-image-ref="{_attr(image)}"')
    if complete is not None:
        attrs.append(f'data-render-complete="{"true" if complete else "false"}"')

    lines: list[str] = [
        "<!doctype html>",
        '<html lang="en">',
        "<body>",
        f'  <article {" ".join(attrs)}>',
        "    <header>",
        f"      <h1>{escape(item_title)}</h1>",
        f'      <p class="capture-meta">Capture {_attr(cap_id) or "(missing)"} · Market {_attr(market) or "(missing)"} · ASIN {_attr(asin) or "(missing)"} · UTC {_attr(cap_time) or "(missing)"}</p>',
        "    </header>",
    ]

    if isinstance(offers, list):
        lines.append('    <table class="offer-listing">')
        lines.append("      <thead><tr><th>Offer</th><th>Sold by</th><th>Seller ID</th><th>Position</th></tr></thead>")
        lines.append("      <tbody>")
        for offer in offers:
            row_id = offer.get("row")
            seller_id = offer.get("seller")
            name = offer.get("name")
            featured = offer.get("featured")

            tr_attrs: list[str] = []
            if row_id is not None:
                tr_attrs.append(f'data-offer-row="{_attr(row_id)}"')
            if featured is not None:
                tr_attrs.append(f'data-featured="{"true" if featured else "false"}"')
            attr_str = (" " + " ".join(tr_attrs)) if tr_attrs else ""

            row_cell = (
                f'<td class="col-row">{escape(str(row_id))}</td>'
                if row_id is not None
                else '<td class="col-row" data-null="true">—</td>'
            )
            name_cell = (
                f'<td class="col-merchant"><span class="merchant-name">{escape(str(name))}</span></td>'
                if name is not None
                else '<td class="col-merchant" data-null="true"><span class="merchant-missing">—</span></td>'
            )
            seller_cell = (
                f'<td class="col-seller"><code data-seller-id="{_attr(seller_id)}">{escape(str(seller_id))}</code></td>'
                if seller_id is not None
                else '<td class="col-seller" data-seller-missing="true"><span class="missing-id">Unresolved</span></td>'
            )
            role_label = "Featured offer" if featured else "Other offer"
            role_cell = f'<td class="col-role">{role_label}</td>'

            lines.append(f"        <tr{attr_str}>{row_cell}{name_cell}{seller_cell}{role_cell}</tr>")

        lines.append("      </tbody>")
        lines.append("    </table>")

    if complete is False:
        lines.append("    <!-- CAPTURE_TRUNCATED: offer drawer closed before DOM settled -->")

    lines.extend([
        "  </article>",
        "</body>",
        "</html>",
        "",
    ])
    return "\n".join(lines)


def render_capture_html_layout_b(capture: dict[str, Any]) -> str:
    """Render a synthetic marketplace capture into Layout B (seller_cards_v2)."""
    cap_id = capture.get("id")
    cap_time = capture.get("time")
    market = capture.get("market")
    asin = capture.get("asin")
    image = capture.get("image")
    complete = capture.get("complete")
    offers = capture.get("offers")
    item_title = ITEM_TITLES.get(str(asin or ""), DEFAULT_ITEM_TITLE)

    attrs = [
        'class="mp-snapshot"',
        'data-layout="seller_cards_v2"',
    ]
    if cap_id is not None:
        attrs.append(f'data-snapshot-id="{_attr(cap_id)}"')
    if cap_time is not None:
        attrs.append(f'data-utc="{_attr(cap_time)}"')
    if market is not None:
        attrs.append(f'data-mkt="{_attr(market)}"')
    if asin is not None:
        attrs.append(f'data-product-code="{_attr(asin)}"')
    if image is not None:
        attrs.append(f'data-asset="{_attr(image)}"')
    if complete is not None:
        attrs.append(f'data-complete="{"yes" if complete else "no"}"')

    lines: list[str] = [
        "<!doctype html>",
        '<html lang="en">',
        "<body>",
        f'  <section {" ".join(attrs)}>',
        f'    <div class="listing-banner"><strong>{escape(item_title)}</strong> <span>({_attr(market)} / {_attr(asin)})</span></div>',
    ]

    if isinstance(offers, list):
        lines.append('    <ul class="seller-stack">')
        for offer in offers:
            row_id = offer.get("row")
            seller_id = offer.get("seller")
            name = offer.get("name")
            featured = offer.get("featured")

            li_attrs = ['class="seller-slot"']
            if row_id is not None:
                li_attrs.append(f'data-slot-key="{_attr(row_id)}"')
            if featured is not None:
                li_attrs.append(f'data-buybox="{"1" if featured else "0"}"')

            lines.append(f'      <li {" ".join(li_attrs)}>')
            if featured:
                lines.append('        <span class="buybox-flag">Featured offer</span>')
            if name is not None:
                lines.append(f'        <div class="storefront"><a>{escape(str(name))}</a></div>')
            else:
                lines.append('        <div class="storefront" data-null="true">Unavailable</div>')
            if seller_id is not None:
                lines.append(
                    f'        <dl class="merchant-meta"><dt>Merchant ID</dt><dd class="merchant-ref" data-merchant-id="{_attr(seller_id)}">{escape(str(seller_id))}</dd></dl>'
                )
            else:
                lines.append(
                    '        <dl class="merchant-meta"><dt>Merchant ID</dt><dd class="merchant-ref" data-merchant-missing="true">Missing</dd></dl>'
                )
            lines.append("      </li>")
        lines.append("    </ul>")

    if complete is False:
        lines.append("    <!-- SNAPSHOT_PARTIAL: remaining seller cards did not hydrate -->")

    lines.extend([
        "  </section>",
        "</body>",
        "</html>",
        "",
    ])
    return "\n".join(lines)


def render_capture_html(capture: dict[str, Any], layout: str = "offer_table_v1") -> str:
    if layout == "seller_cards_v2":
        return render_capture_html_layout_b(capture)
    return render_capture_html_layout_a(capture)


def render_order_receipt(order: dict[str, Any]) -> str:
    """Render an independent test-purchase order receipt record."""
    asin = order.get("asin")
    item_title = ITEM_TITLES.get(str(asin or ""), DEFAULT_ITEM_TITLE)
    lines = [
        "TEST PURCHASE ORDER RECEIPT (SYNTHETIC)",
        f"ORDER_LINE: {order['line']}" if order.get("line") is not None else "ORDER_LINE: <null>",
        f"MARKET: {order['market']}" if order.get("market") is not None else "MARKET: <null>",
        f"PRODUCT_ID: {order['asin']}" if order.get("asin") is not None else "PRODUCT_ID: <null>",
        f"ITEM_TITLE: {item_title}",
        f"FULFILLING_SELLER_ID: {order['seller']}" if order.get("seller") is not None else "FULFILLING_SELLER_ID: <null>",
        "NOTE: Independent purchase record. Seller display names are not authoritative here.",
        "",
    ]
    return "\n".join(lines)


def render_inspection_record(inspection: dict[str, Any]) -> str:
    """Render an independent physical item inspection record."""
    lines = [
        "PHYSICAL INSPECTION RECORD (SYNTHETIC)",
        f"INSPECTION_ID: {inspection['id']}" if inspection.get("id") is not None else "INSPECTION_ID: <null>",
        f"LINKED_ORDER_LINE: {inspection['order_line']}" if inspection.get("order_line") is not None else "LINKED_ORDER_LINE: <null>",
        "SCOPE: Chain-of-custody verification only. Does not adjudicate authenticity.",
        "",
    ]
    return "\n".join(lines)
