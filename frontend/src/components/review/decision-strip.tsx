"use client";

import {
  ClipboardCheck,
  FileText,
  Receipt,
  Tag,
} from "lucide-react";
import { cn } from "cn";
import type {
  DraftComplaint,
  SourceRecords,
  VerificationResult,
} from "@/lib/types";

interface SourceSummaryStripProps {
  draft: DraftComplaint;
  sources: SourceRecords;
  verification: VerificationResult;
  isVerifying: boolean;
  onInspectPath: (path: string) => void;
}

function EmeraldHaloDot() {
  return (
    <span
      className="inline-flex size-[13px] shrink-0 items-center justify-center rounded-full bg-[#1E9E63]/16"
      aria-hidden="true"
    >
      <span className="size-[6px] rounded-full bg-[#1E9E63]" />
    </span>
  );
}

function BlueHaloDot() {
  return (
    <span
      className="inline-flex size-[13px] shrink-0 items-center justify-center rounded-full bg-[#2F66E2]/16"
      aria-hidden="true"
    >
      <span className="size-[6px] rounded-full bg-[#2F66E2]" />
    </span>
  );
}

function getSellerDisplay(
  sellerId: string | null | undefined,
  sources: SourceRecords
): string {
  if (!sellerId) return "Missing";
  return sources.seller_directory[sellerId]?.label ?? sellerId;
}

export function DecisionStrip({
  draft,
  sources,
  verification,
  isVerifying,
  onInspectPath,
}: SourceSummaryStripProps) {
  const failingFields = new Set(verification.failing_draft_fields);
  const failingSources = new Set(verification.failing_source_paths);

  const orderCheck = verification.checks.find((c) => c.id === "order_match");
  const offerCheck = verification.checks.find((c) => c.id === "offer_ownership");
  const inspCheck = verification.checks.find((c) => c.id === "inspection_chain");
  const captureCheck = verification.checks.find(
    (c) => c.id === "capture_integrity"
  );

  const citedOffer =
    verification.cited_offer_index !== null && sources.capture?.offers
      ? sources.capture.offers[verification.cited_offer_index]
      : null;

  const orderSellerName = sources.order?.seller
    ? sources.seller_directory[sources.order.seller]?.display_name
    : null;

  const sellerVerified =
    !isVerifying &&
    !failingFields.has("seller") &&
    (verification.status === "ready" || orderCheck?.status === "passed");

  const orderVerified = !isVerifying && orderCheck?.status === "passed";
  const orderNeedsAttention =
    !isVerifying &&
    (!sources.order ||
      failingSources.has("order.seller") ||
      failingSources.has("order.line") ||
      failingSources.has("order.market") ||
      failingSources.has("order.asin") ||
      failingSources.has("order"));

  const offerVerified =
    !isVerifying &&
    offerCheck?.status === "passed" &&
    captureCheck?.status === "passed";

  const inspVerified = !isVerifying && inspCheck?.status === "passed";

  return (
    <section aria-label="Source verification strip" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          className="inline-flex size-[20px] shrink-0 items-center justify-center rounded-full bg-[#18191B] text-[11px] font-semibold text-white tabular-nums"
          aria-hidden="true"
        >
          1
        </span>
        <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#18191B]">
          Verify draft against source records
        </h2>
        <span className="text-[13.5px] text-[#7D828C]">
          Each card reflects an immutable source — click any record to inspect its
          saved excerpt.
        </span>
      </div>

      <div className="surface-strip overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-[#F0F1F4] sm:grid-cols-2 lg:grid-cols-4 lg:divide-y-0 lg:divide-x">
          {/* Cell 1: Draft Seller */}
          <div className="flex flex-col justify-between gap-2.5 px-4 py-3.5 bg-white">
            <div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#F4F5F8] text-[#18191B]">
                  <FileText className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#18191B]">
                  {getSellerDisplay(draft.seller, sources)}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#8D939E]">
                {failingFields.has("seller") && sources.order?.seller
                  ? `Draft seller · differs from ${sources.order.line}`
                  : "Draft seller"}
              </p>
            </div>
            <div>
              {sellerVerified ? (
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#1E7E52]">
                  <EmeraldHaloDot />
                  <span>Matches order</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onInspectPath(sources.order ? "order.seller" : "order")
                  }
                  className={cn(
                    "inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                    failingFields.has("seller")
                      ? "border-[#2F66E2] bg-white text-[#18191B] hover:bg-[#F5F8FF]"
                      : "border-[#E2E5EC] bg-white text-[#18191B] hover:border-[#BFC5D1]"
                  )}
                >
                  {failingFields.has("seller") ? "Compare order" : "Inspect draft"}
                </button>
              )}
            </div>
          </div>

          {/* Cell 2: Test Order */}
          <div className="flex flex-col justify-between gap-2.5 px-4 py-3.5 bg-white">
            <div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#F4F5F8] text-[#18191B]">
                  <Receipt className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#18191B]">
                  {sources.order ? (
                    <>
                      <span>Order {sources.order.line}</span>
                      <span className="ml-1.5 font-mono-tabular font-normal text-[#7D828C] text-[13px]">
                        {sources.order.seller || "—"}
                      </span>
                    </>
                  ) : (
                    "Order missing"
                  )}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#8D939E] truncate">
                {sources.order
                  ? orderSellerName
                    ? `Receipt identifies ${orderSellerName} (${sources.order.seller})`
                    : `Receipt seller ID ${sources.order.seller ?? "missing"}`
                  : "No test purchase receipt attached"}
              </p>
            </div>
            <div>
              {orderVerified ? (
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#1E7E52]">
                  <EmeraldHaloDot />
                  <span>Verified · {sources.order?.market}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onInspectPath(sources.order ? "order.seller" : "order")
                  }
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                    orderNeedsAttention
                      ? "border-[#2F66E2] bg-white text-[#18191B] hover:bg-[#F5F8FF]"
                      : "border-[#E2E5EC] bg-white text-[#18191B] hover:border-[#BFC5D1]"
                  )}
                >
                  {orderNeedsAttention && <BlueHaloDot />}
                  <span>{sources.order ? "Inspect receipt" : "Inspect missing"}</span>
                </button>
              )}
            </div>
          </div>

          {/* Cell 3: Cited Offer */}
          <div className="flex flex-col justify-between gap-2.5 px-4 py-3.5 bg-white">
            <div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#F4F5F8] text-[#18191B]">
                  <Tag className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#18191B]">
                  <span className="font-mono-tabular">{draft.row || "—"}</span>
                  {citedOffer?.name && (
                    <span className="ml-1.5 font-normal text-[#7D828C] text-[13px]">
                      {citedOffer.name}
                    </span>
                  )}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#8D939E] truncate">
                {captureCheck?.status === "failed"
                  ? `Capture ${sources.capture?.id ?? "—"} incomplete`
                  : verification.reason_code === "ROW_SELLER" && citedOffer
                    ? `Owned by ${citedOffer.name ?? citedOffer.seller} (${citedOffer.seller})`
                    : `Capture ${sources.capture?.id ?? draft.capture ?? "—"}`}
              </p>
            </div>
            <div>
              {offerVerified ? (
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#1E7E52]">
                  <EmeraldHaloDot />
                  <span>
                    {verification.status === "ready"
                      ? `Verified · ${draft.row}`
                      : `Row belongs to ${citedOffer?.name || draft.seller}`}
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onInspectPath(
                      verification.cited_offer_index !== null
                        ? `capture.offers.${verification.cited_offer_index}`
                        : captureCheck?.status === "failed"
                          ? "capture.complete"
                          : "capture"
                    )
                  }
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                    verification.reason_code === "ROW_SELLER" ||
                      verification.reason_code === "RECAPTURE"
                      ? "border-[#2F66E2] bg-white text-[#18191B] hover:bg-[#F5F8FF]"
                      : "border-[#E2E5EC] bg-white text-[#18191B] hover:border-[#BFC5D1]"
                  )}
                >
                  {(verification.reason_code === "ROW_SELLER" ||
                    verification.reason_code === "RECAPTURE") && <BlueHaloDot />}
                  <span>
                    {verification.reason_code === "RECAPTURE"
                      ? "Inspect capture"
                      : "Inspect offer"}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Cell 4: Inspection */}
          <div className="flex flex-col justify-between gap-2.5 px-4 py-3.5 bg-white">
            <div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[#F4F5F8] text-[#18191B]">
                  <ClipboardCheck className="size-3.5" aria-hidden="true" />
                </span>
                <span className="truncate font-mono-tabular text-[14px] font-semibold tracking-[-0.01em] text-[#18191B]">
                  Inspection {sources.inspection?.id || draft.inspection || "—"}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[#8D939E] truncate">
                {sources.inspection
                  ? `Linked to order line ${sources.inspection.order_line ?? "—"}`
                  : "No physical inspection attached"}
              </p>
            </div>
            <div>
              {inspVerified ? (
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#1E7E52]">
                  <EmeraldHaloDot />
                  <span>Connected · {sources.inspection?.order_line}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onInspectPath(
                      sources.inspection
                        ? "inspection.order_line"
                        : "inspection"
                    )
                  }
                  className={cn(
                    "inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                    inspCheck?.status === "failed"
                      ? "border-[#2F66E2] bg-white text-[#18191B] hover:bg-[#F5F8FF]"
                      : "border-[#E2E5EC] bg-white text-[#68707A] hover:border-[#BFC5D1] hover:text-[#18191B]"
                  )}
                >
                  {inspCheck?.status === "failed"
                    ? "Inspect link"
                    : "Pending check"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
