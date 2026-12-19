"use client";

import { cn } from "cn";
import type {
  DraftComplaint,
  SourceRecords,
  VerificationResult,
} from "@/lib/types";

interface DraftPanelProps {
  draft: DraftComplaint;
  originalDraft: DraftComplaint;
  sources: SourceRecords;
  verification: VerificationResult;
  isVerifying: boolean;
  onChangeSeller: (sellerId: string) => void;
  onChangeRow: (rowId: string) => void;
  onFocusSource: (path: string, openDrawer?: boolean) => void;
}

interface SellerOption {
  id: string;
  name: string | null;
  monogram: string;
}

interface RowOption {
  row: string;
  sellerLabel: string;
  monogram: string;
  isCandidate: boolean;
}

function buildSellerOptions(
  draft: DraftComplaint,
  originalDraft: DraftComplaint,
  sources: SourceRecords
): SellerOption[] {
  const seen = new Set<string>();
  const ids: string[] = [];

  const push = (id: string | null | undefined) => {
    if (id && id.trim() !== "" && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };

  if (sources.capture?.offers) {
    for (const offer of sources.capture.offers) {
      push(offer.seller);
    }
  }
  push(sources.order?.seller);
  push(originalDraft.seller);
  push(draft.seller);

  return ids.map((id) => {
    const resolved = sources.seller_directory[id];
    const name = resolved?.display_name ?? null;
    const monogram = name ? name.slice(0, 1).toUpperCase() : id.slice(0, 2);
    return { id, name, monogram };
  });
}

function buildRowOptions(
  draft: DraftComplaint,
  originalDraft: DraftComplaint,
  sources: SourceRecords,
  candidateRow: string | null
): RowOption[] {
  const seen = new Set<string>();
  const items: RowOption[] = [];

  const add = (rowId: string | null | undefined) => {
    if (!rowId || rowId.trim() === "" || seen.has(rowId)) return;
    seen.add(rowId);
    const matching = (sources.capture?.offers ?? []).filter(
      (o) => o.row === rowId
    );
    if (matching.length === 1) {
      const offer = matching[0];
      const sellerLabel = offer.name
        ? `${offer.name} · ${offer.seller ?? "Missing"}`
        : offer.seller || "Missing seller ID";
      const monogram = offer.name
        ? offer.name.slice(0, 1).toUpperCase()
        : rowId.slice(0, 2);
      items.push({
        row: rowId,
        sellerLabel,
        monogram,
        isCandidate: candidateRow === rowId,
      });
    } else if (matching.length > 1) {
      items.push({
        row: rowId,
        sellerLabel: `Duplicate (${matching.length} rows)`,
        monogram: "!",
        isCandidate: false,
      });
    } else {
      items.push({
        row: rowId,
        sellerLabel: "Not in capture",
        monogram: "?",
        isCandidate: false,
      });
    }
  };

  if (sources.capture?.offers) {
    for (const offer of sources.capture.offers) {
      add(offer.row);
    }
  }
  add(originalDraft.row);
  add(draft.row);

  return items;
}

export function DraftPanel({
  draft,
  originalDraft,
  sources,
  verification,
  isVerifying,
  onChangeSeller,
  onChangeRow,
  onFocusSource,
}: DraftPanelProps) {
  const sellerOptions = buildSellerOptions(draft, originalDraft, sources);
  const rowOptions = buildRowOptions(
    draft,
    originalDraft,
    sources,
    verification.candidate_offer_row
  );

  const failingFields = new Set(verification.failing_draft_fields);
  const sellerFailing = failingFields.has("seller");
  const rowFailing = failingFields.has("row");

  const contextualConflicts = [
    failingFields.has("capture")
      ? {
          label: `Capture ${draft.capture} ≠ ${sources.capture?.id ?? "missing"}`,
          path: "capture.id",
        }
      : null,
    failingFields.has("asin")
      ? {
          label: `Product ${draft.asin} ≠ ${
            verification.reason_code === "ORDER_ASIN"
              ? sources.order?.asin ?? "different"
              : sources.capture?.asin ?? "different"
          }`,
          path:
            verification.reason_code === "ORDER_ASIN"
              ? "order.asin"
              : "capture.asin",
        }
      : null,
    failingFields.has("market")
      ? {
          label: `Market ${draft.market} ≠ ${
            verification.reason_code === "ORDER_MARKET"
              ? sources.order?.market ?? "different"
              : sources.capture?.market ?? "different"
          }`,
          path:
            verification.reason_code === "ORDER_MARKET"
              ? "order.market"
              : "capture.market",
        }
      : null,
    failingFields.has("order_line")
      ? {
          label: sources.order
            ? `Order line ${draft.order_line} ≠ ${sources.order.line}`
            : `Order ${draft.order_line} receipt missing`,
          path: sources.order ? "order.line" : "order",
        }
      : null,
    failingFields.has("inspection")
      ? {
          label: sources.inspection
            ? verification.reason_code === "INSPECTION_LINE"
              ? `Inspection ${sources.inspection.id} → ${sources.inspection.order_line}`
              : `Inspection ${draft.inspection} ≠ ${sources.inspection.id}`
            : `Inspection ${draft.inspection} missing`,
          path:
            verification.reason_code === "INSPECTION_LINE"
              ? "inspection.order_line"
              : sources.inspection
                ? "inspection.id"
                : "inspection",
        }
      : null,
  ].filter((item): item is { label: string; path: string } => item !== null);

  return (
    <div className="flex flex-col justify-between p-4 sm:p-5 min-w-0 bg-white">
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="section-kicker">Draft seller</span>
            <button
              type="button"
              onClick={() =>
                onFocusSource(sources.order ? "order.seller" : "order", true)
              }
              className="text-[11.5px] text-[#8D939E] hover:text-[#18191B] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
            >
              Order source
            </button>
          </div>

          <div
            role="radiogroup"
            aria-label="Draft seller"
            className="flex flex-col gap-2"
          >
            {sellerOptions.map((opt) => {
              const selected = draft.seller === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isVerifying}
                  onClick={() => {
                    if (!selected) onChangeSeller(opt.id);
                  }}
                  className={cn(
                    "group flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left bg-white transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] focus-visible:ring-offset-1 disabled:opacity-60",
                    selected
                      ? "border-[1.5px] border-[#2F66E2] text-[#18191B] shadow-[0_1px_2px_rgba(47,102,226,0.08)]"
                      : "border border-[#ECEEF2] text-[#8D939E] hover:border-[#D4D8E0] hover:text-[#18191B]"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={cn(
                        "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold transition-colors",
                        selected
                          ? "bg-[#EEF3FE] text-[#2F66E2]"
                          : "bg-[#F5F6F8] text-[#9398A3] group-hover:text-[#5C626D]"
                      )}
                      aria-hidden="true"
                    >
                      {opt.monogram}
                    </span>
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "truncate text-[13.5px]",
                          selected ? "font-semibold text-[#18191B]" : "font-medium"
                        )}
                        title={opt.name || opt.id}
                      >
                        {opt.name || opt.id}
                      </span>
                      <span className="font-mono-tabular text-[11.5px] text-[#9398A3] shrink-0">
                        {opt.id}
                      </span>
                    </div>
                  </div>

                  {selected && (
                    <span
                      className="size-[7px] shrink-0 rounded-full bg-[#2F66E2]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {sellerFailing && sources.order?.seller && (
            <p className="mt-1.5 text-[11.5px] text-[#5C626D]">
              Order <span className="font-mono-tabular font-medium text-[#18191B]">{sources.order.line}</span>{" "}
              identifies <span className="font-mono-tabular font-medium text-[#18191B]">{sources.order.seller}</span>.
            </p>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="section-kicker">Cited offer</span>
            <button
              type="button"
              onClick={() =>
                onFocusSource(
                  verification.cited_offer_index !== null
                    ? `capture.offers.${verification.cited_offer_index}`
                    : "capture",
                  true
                )
              }
              className="text-[11.5px] text-[#8D939E] hover:text-[#18191B] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
            >
              Row source
            </button>
          </div>

          <div
            role="radiogroup"
            aria-label="Draft cited offer"
            className="flex flex-col gap-2"
          >
            {rowOptions.map((opt) => {
              const selected = draft.row === opt.row;
              return (
                <button
                  key={opt.row}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isVerifying}
                  onClick={() => {
                    if (!selected) onChangeRow(opt.row);
                  }}
                  className={cn(
                    "group flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left bg-white transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] focus-visible:ring-offset-1 disabled:opacity-60",
                    selected
                      ? "border-[1.5px] border-[#2F66E2] text-[#18191B] shadow-[0_1px_2px_rgba(47,102,226,0.08)]"
                      : "border border-[#ECEEF2] text-[#8D939E] hover:border-[#D4D8E0] hover:text-[#18191B]"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={cn(
                        "inline-flex size-6 shrink-0 items-center justify-center rounded-md font-mono-tabular text-[11px] font-semibold transition-colors",
                        selected
                          ? "bg-[#EEF3FE] text-[#2F66E2]"
                          : opt.isCandidate
                            ? "bg-[#EDF9F3] text-[#1E7E52]"
                            : "bg-[#F5F6F8] text-[#9398A3] group-hover:text-[#5C626D]"
                      )}
                      aria-hidden="true"
                    >
                      {opt.monogram}
                    </span>
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "font-mono-tabular text-[13px] shrink-0",
                          selected || opt.isCandidate
                            ? "font-semibold text-[#18191B]"
                            : "font-medium"
                        )}
                      >
                        {opt.row}
                      </span>
                      <span
                        className="truncate text-[12px] text-[#7D828C]"
                        title={opt.sellerLabel}
                      >
                        {opt.sellerLabel}
                      </span>
                    </div>
                  </div>

                  {selected ? (
                    <span
                      className="size-[7px] shrink-0 rounded-full bg-[#2F66E2]"
                      aria-hidden="true"
                    />
                  ) : opt.isCandidate ? (
                    <span className="text-[11px] font-medium text-[#1E7E52] shrink-0">
                      Match
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {rowFailing && (
            <p className="mt-1.5 text-[11.5px] text-[#5C626D]">
              {verification.reason_code === "ROW_SELLER"
                ? `Row ${draft.row} does not belong to ${draft.seller}.`
                : "Offer row cannot be verified from this capture."}
            </p>
          )}
        </div>

        {contextualConflicts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {contextualConflicts.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => onFocusSource(item.path, true)}
                className="flex items-center justify-between gap-2 rounded-[9px] border border-[#2F66E2]/50 bg-[#F7F9FE] px-2.5 py-1.5 text-left text-[12px] font-medium text-[#18191B] hover:border-[#2F66E2]"
              >
                <span className="truncate">{item.label}</span>
                <span className="text-[11px] text-[#2F66E2] shrink-0">
                  Inspect
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-[#F0F1F4] text-[11.5px] leading-[1.6] text-[#8D939E]">
        <div className="flex flex-wrap items-center gap-x-1.5">
          <span>Product</span>
          <button
            type="button"
            onClick={() =>
              onFocusSource(
                verification.reason_code === "ORDER_ASIN"
                  ? "order.asin"
                  : "capture.asin",
                true
              )
            }
            className="font-mono-tabular whitespace-nowrap text-[#5C626D] hover:text-[#18191B] hover:underline"
          >
            {draft.asin || "—"}
          </button>
          <span>·</span>
          <span>Market</span>
          <button
            type="button"
            onClick={() =>
              onFocusSource(
                verification.reason_code === "ORDER_MARKET"
                  ? "order.market"
                  : "capture.market",
                true
              )
            }
            className="font-mono-tabular whitespace-nowrap text-[#5C626D] hover:text-[#18191B] hover:underline"
          >
            {draft.market || "—"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5">
          <button
            type="button"
            onClick={() => onFocusSource("capture.id", true)}
            className="font-mono-tabular whitespace-nowrap hover:text-[#18191B] hover:underline"
          >
            Capture {draft.capture || "—"}
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() =>
              onFocusSource(sources.order ? "order.line" : "order", true)
            }
            className="font-mono-tabular whitespace-nowrap hover:text-[#18191B] hover:underline"
          >
            Order {draft.order_line || "—"}
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() =>
              onFocusSource(
                sources.inspection ? "inspection.id" : "inspection",
                true
              )
            }
            className="font-mono-tabular whitespace-nowrap hover:text-[#18191B] hover:underline"
          >
            Inspection {draft.inspection || "—"}
          </button>
        </div>
      </div>
    </div>
  );
}
