"use client";

import {
  Check,
  ClipboardCheck,
  Minus,
  Receipt,
  Tag,
} from "lucide-react";
import { cn } from "cn";
import type {
  DraftComplaint,
  SourceRecords,
  VerificationResult,
} from "@/lib/types";

interface TracePanelProps {
  draft: DraftComplaint;
  itemTitle: string;
  sources: SourceRecords;
  verification: VerificationResult;
  revisionCount: number;
  isVerifying: boolean;
  onInspectSource: (path: string) => void;
}

function formatUtcShort(iso: string | null | undefined): string {
  if (!iso || iso.trim() === "") return "No UTC time";
  const match = iso.match(/T(\d{2}:\d{2})/);
  if (match) return `${match[1]} UTC`;
  return iso;
}

function shortCheckLabel(checkId: string, fallback: string): string {
  switch (checkId) {
    case "draft_fields":
      return "Draft";
    case "capture_integrity":
      return "Capture";
    case "capture_match":
      return "Page ID";
    case "offer_ownership":
      return "Cited offer";
    case "order_match":
      return "Test order";
    case "inspection_chain":
      return "Inspection";
    default:
      return fallback;
  }
}

export function TracePanel({
  draft,
  itemTitle,
  sources,
  verification,
  revisionCount,
  isVerifying,
  onInspectSource,
}: TracePanelProps) {
  const passedCount = verification.checks.filter(
    (c) => c.status === "passed"
  ).length;
  const totalChecks = verification.checks.length || 6;
  const failedCheck = verification.checks.find((c) => c.status === "failed");

  const isReady = !isVerifying && verification.status === "ready";
  const layoutShort =
    sources.capture_layout === "seller_cards_v2"
      ? "HTML Layout B"
      : "HTML Layout A";

  const sellerDisplay =
    draft.seller && sources.seller_directory[draft.seller]
      ? sources.seller_directory[draft.seller].label
      : draft.seller || "—";

  const orderCheck = verification.checks.find((c) => c.id === "order_match");
  const inspCheck = verification.checks.find(
    (c) => c.id === "inspection_chain"
  );

  return (
    <div className="flex flex-col justify-between p-4 sm:p-5 min-w-0 bg-white">
      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "inline-flex size-[12px] shrink-0 items-center justify-center rounded-full",
                isReady ? "bg-[#1E9E63]/18" : "bg-[#2F66E2]/16"
              )}
              aria-hidden="true"
            >
              <span
                className={cn(
                  "size-[6px] rounded-full",
                  isReady ? "bg-[#1E9E63]" : "bg-[#2F66E2]"
                )}
              />
            </span>
            <span className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#18191B]">
              {isVerifying ? "Checking draft…" : verification.heading}
            </span>
          </div>
          <span className="font-mono-tabular text-[12px] text-[#9398A3] shrink-0">
            {formatUtcShort(sources.capture?.time)}
          </span>
        </div>

        <p className="mt-1 truncate text-[12px] text-[#8D939E]">
          {itemTitle} · {sources.capture?.market || draft.market || "—"} ·{" "}
          <span className="font-mono-tabular">
            {sources.capture?.asin || draft.asin || "—"}
          </span>{" "}
          · {layoutShort}
        </p>

        <div className="my-3.5 h-px bg-[#F0F1F4]" />

        <div>
          <div className="text-[12px] text-[#8D939E]">
            {revisionCount === 0
              ? "Original draft"
              : `Revision ${revisionCount}`}{" "}
            ·{" "}
            {failedCheck
              ? `step ${failedCheck.step} of ${totalChecks}`
              : `${totalChecks} of ${totalChecks} verified`}
          </div>

          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-[34px] font-semibold leading-none tracking-[-0.04em] text-[#18191B] tabular-nums">
              {passedCount}
            </span>
            <span className="text-[13px] leading-[1.35] text-[#5C626D]">
              of {totalChecks} checks passed{" "}
              {isReady
                ? `for ${sellerDisplay}`
                : failedCheck
                  ? `— held at ${shortCheckLabel(
                      failedCheck.id,
                      failedCheck.label
                    ).toLowerCase()}`
                  : ""}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {verification.checks.map((check) => {
            const targetPath =
              check.source_paths[0] ??
              (check.id === "order_match"
                ? "order"
                : check.id === "inspection_chain"
                  ? "inspection"
                  : "capture");

            const isPassed = check.status === "passed";
            const isFailed = check.status === "failed";

            return (
              <button
                key={check.id}
                type="button"
                title={check.detail}
                onClick={() => onInspectSource(targetPath)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                  isPassed &&
                    "border-[#E8EAEF] bg-white text-[#18191B] hover:border-[#C7CCD6]",
                  isFailed &&
                    "border-[#2F66E2] bg-[#F7F9FE] font-medium text-[#18191B] hover:bg-[#EEF3FE]",
                  !isPassed &&
                    !isFailed &&
                    "border-[#F0F1F4] bg-white text-[#A3A8B2] hover:border-[#DDE0E7]"
                )}
              >
                {isPassed ? (
                  <Check
                    className="size-3 shrink-0 text-[#1E9E63]"
                    aria-hidden="true"
                  />
                ) : isFailed ? (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-[#2F66E2]"
                    aria-hidden="true"
                  />
                ) : (
                  <Minus
                    className="size-3 shrink-0 text-[#C5C9D2]"
                    aria-hidden="true"
                  />
                )}
                <span>{shortCheckLabel(check.id, check.label)}</span>
                <span className="font-mono-tabular text-[11px] text-[#9398A3]">
                  {isPassed ? "OK" : isFailed ? "Hold" : "—"}
                </span>
                <span className="sr-only">
                  ({check.status}: {check.detail})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 pt-4 border-t border-[#F0F1F4]">
        <div className="flex items-center justify-between gap-2 px-1">
          {/* Node 1: Order Receipt */}
          <button
            type="button"
            onClick={() =>
              onInspectSource(sources.order ? "order.seller" : "order")
            }
            className="group flex flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-md p-0.5"
          >
            <div
              className={cn(
                "flex size-11 items-center justify-center rounded-[11px] bg-white transition-colors",
                orderCheck?.status === "failed"
                  ? "border-[1.5px] border-[#2F66E2] text-[#2F66E2]"
                  : "border border-[#E8EAEF] text-[#18191B] group-hover:border-[#C5CAD3]"
              )}
            >
              <Receipt className="size-4" aria-hidden="true" />
            </div>
            <div className="text-center">
              <div className="font-mono-tabular text-[11px] font-medium text-[#18191B] group-hover:underline">
                {sources.order?.line || "Missing"}
              </div>
              <div className="font-mono-tabular text-[10.5px] text-[#8D939E]">
                {sources.order?.seller || "No order"}
              </div>
            </div>
          </button>

          {/* Dotted connector 1 */}
          <div
            className={cn(
              "mb-6 flex-1 border-t-[1.5px] border-dotted",
              isReady ? "border-[#1E9E63]/50" : "border-[#D5D9E2]"
            )}
            aria-hidden="true"
          />

          {/* Node 2: Inspection */}
          <button
            type="button"
            onClick={() =>
              onInspectSource(
                sources.inspection ? "inspection.order_line" : "inspection"
              )
            }
            className="group flex flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-md p-0.5"
          >
            <div
              className={cn(
                "flex size-11 items-center justify-center rounded-[11px] bg-white transition-colors",
                inspCheck?.status === "failed"
                  ? "border-[1.5px] border-[#2F66E2] text-[#2F66E2]"
                  : "border border-[#E8EAEF] text-[#18191B] group-hover:border-[#C5CAD3]"
              )}
            >
              <ClipboardCheck className="size-4" aria-hidden="true" />
            </div>
            <div className="text-center">
              <div className="font-mono-tabular text-[11px] font-medium text-[#18191B] group-hover:underline">
                {sources.inspection?.id || "Missing"}
              </div>
              <div className="font-mono-tabular text-[10.5px] text-[#8D939E]">
                → {sources.inspection?.order_line || "—"}
              </div>
            </div>
          </button>

          {/* Dotted connector 2 */}
          <div
            className={cn(
              "mb-6 flex-1 border-t-[1.5px] border-dotted",
              isReady ? "border-[#1E9E63]/50" : "border-[#D5D9E2]"
            )}
            aria-hidden="true"
          />

          <button
            type="button"
            onClick={() =>
              onInspectSource(
                verification.cited_offer_index !== null
                  ? `capture.offers.${verification.cited_offer_index}`
                  : "capture"
              )
            }
            className="group flex flex-col items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-md p-0.5"
          >
            <div
              className={cn(
                "flex size-11 items-center justify-center rounded-[11px] bg-white transition-colors",
                isReady
                  ? "border-[1.5px] border-[#1E9E63] text-[#1E7E52]"
                  : "border-[1.5px] border-[#2F66E2] text-[#2F66E2] shadow-[0_1px_2px_rgba(47,102,226,0.1)]"
              )}
            >
              <Tag className="size-4" aria-hidden="true" />
            </div>
            <div className="text-center">
              <div className="font-mono-tabular text-[11px] font-medium text-[#18191B] group-hover:underline">
                {draft.row || "—"}
              </div>
              <div className="font-mono-tabular text-[10.5px] text-[#8D939E]">
                {sources.capture?.id || "—"}
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
