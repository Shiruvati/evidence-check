"use client";

import { Code2 } from "lucide-react";
import { cn } from "cn";
import type {
  DraftComplaint,
  DraftRevisionEntry,
  SourceRecords,
  VerificationResult,
} from "@/lib/types";

interface OffersLedgerPanelProps {
  draft: DraftComplaint;
  sources: SourceRecords;
  verification: VerificationResult;
  history: DraftRevisionEntry[];
  highlightedSourcePath: string | null;
  isVerifying: boolean;
  onInspectSource: (path: string) => void;
  onCiteRow: (rowId: string) => void;
  onOpenChanges: () => void;
}

export function OffersLedgerPanel({
  draft,
  sources,
  verification,
  history,
  highlightedSourcePath,
  isVerifying,
  onInspectSource,
  onCiteRow,
  onOpenChanges,
}: OffersLedgerPanelProps) {
  const { capture } = sources;
  const offers = capture?.offers ?? [];
  const failingPaths = new Set(verification.failing_source_paths);
  const captureIncomplete = capture?.complete !== true;
  const captureTimestampMissing = !capture?.time || capture.time.trim() === "";

  const rowCounts = new Map<string, number>();
  for (const offer of offers) {
    if (offer.row) {
      rowCounts.set(offer.row, (rowCounts.get(offer.row) ?? 0) + 1);
    }
  }

  const recentFeed = [...history].reverse().slice(0, 4);

  return (
    <div className="flex flex-col justify-between p-4 sm:p-5 min-w-0 bg-white">
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="section-kicker">Captured offers</span>
            {captureIncomplete && (
              <span className="rounded-full border border-[#DDE0E7] bg-[#F5F6F8] px-2 py-0.5 text-[10.5px] font-medium text-[#5C626D]">
                Incomplete
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              onInspectSource(
                captureIncomplete
                  ? "capture.complete"
                  : captureTimestampMissing
                    ? "capture.time"
                    : "capture"
              )
            }
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#7D828C] hover:text-[#18191B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            <span>Inspect HTML</span>
          </button>
        </div>

        <div className="hidden sm:block">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#F0F1F4] text-[10px] font-semibold uppercase tracking-[0.07em] text-[#9398A3]">
                <th scope="col" className="pb-2 pr-2">
                  Offer
                </th>
                <th scope="col" className="pb-2 px-2">
                  Sold by / ID
                </th>
                <th scope="col" className="pb-2 px-2">
                  Role
                </th>
                <th scope="col" className="pb-2 pl-2 text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F5F7] text-[13px]">
              {offers.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-4 text-center text-[12.5px] text-[#8D939E]"
                  >
                    No offer rows recorded in this capture.
                  </td>
                </tr>
              ) : (
                offers.map((offer, idx) => {
                  const rowPath = `capture.offers.${idx}`;
                  const sellerPath = `capture.offers.${idx}.seller`;
                  const rowKeyPath = `capture.offers.${idx}.row`;

                  const isCited = offer.row !== null && offer.row === draft.row;
                  const isDuplicateRow =
                    offer.row !== null && (rowCounts.get(offer.row) ?? 0) > 1;
                  const isFailingRow =
                    failingPaths.has(rowPath) ||
                    failingPaths.has(sellerPath) ||
                    failingPaths.has(rowKeyPath);
                  const isCandidateMatch =
                    offer.row !== null &&
                    verification.candidate_offer_row === offer.row;
                  const isSelectedInspect =
                    highlightedSourcePath === rowPath ||
                    highlightedSourcePath === sellerPath;
                  const sellerMissing =
                    !offer.seller || offer.seller.trim() === "";

                  return (
                    <tr
                      key={`${offer.row ?? "null"}-${idx}`}
                      className={cn(
                        "bg-white transition-colors duration-150 hover:bg-[#FAFBFD]",
                        isSelectedInspect && "ring-1 ring-inset ring-[#2F66E2]"
                      )}
                    >
                      <td className="py-2.5 pr-2 align-middle">
                        <button
                          type="button"
                          onClick={() => onInspectSource(rowPath)}
                          aria-label={`Inspect offer ${offer.row ?? idx} HTML source`}
                          className="font-mono-tabular font-semibold text-[#18191B] hover:text-[#2F66E2] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
                        >
                          {offer.row || "—"}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 align-middle max-w-[140px]">
                        <button
                          type="button"
                          onClick={() => onInspectSource(sellerPath)}
                          className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
                          title={offer.name || "Unknown storefront"}
                        >
                          <div className="truncate font-medium text-[#18191B] hover:text-[#2F66E2]">
                            {offer.name || "—"}
                          </div>
                          <div className="font-mono-tabular text-[11.5px] text-[#7D828C]">
                            {sellerMissing ? "Missing ID" : offer.seller}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-2 align-middle">
                        <div className="flex flex-wrap items-center gap-1">
                          {offer.featured && (
                            <span className="inline-flex items-center rounded-full border border-[#E8EAEF] bg-[#F7F8FA] px-2 py-0.5 text-[11px] font-medium text-[#5C626D]">
                              Featured
                            </span>
                          )}
                          {isCited && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                verification.status === "ready"
                                  ? "border-[#CBEAD9] bg-[#F1FBF6] text-[#1E7E52]"
                                  : isFailingRow
                                    ? "border-[#2F66E2] bg-[#F7F9FE] text-[#2F66E2]"
                                    : "border-[#2F66E2]/50 bg-[#F7F9FE] text-[#2F66E2]"
                              )}
                            >
                              <span>Cited</span>
                            </span>
                          )}
                          {isDuplicateRow && (
                            <span className="inline-flex items-center rounded-full border border-[#DDE0E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5C626D]">
                              Duplicate
                            </span>
                          )}
                          {isCandidateMatch && !isCited && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#CBEAD9] bg-[#F1FBF6] px-2 py-0.5 text-[11px] font-medium text-[#1E7E52]">
                              <span
                                className="size-1.5 rounded-full bg-[#1E9E63]"
                                aria-hidden="true"
                              />
                              <span>Matches draft</span>
                            </span>
                          )}
                          {!offer.featured &&
                            !isCited &&
                            !isCandidateMatch &&
                            !isDuplicateRow && (
                              <span className="text-[11.5px] text-[#9398A3]">
                                Other offer
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="py-2.5 pl-2 text-right align-middle">
                        {offer.row && !isCited ? (
                          <button
                            type="button"
                            disabled={isVerifying}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (offer.row) onCiteRow(offer.row);
                            }}
                            aria-label={`Cite offer ${offer.row}`}
                            className="inline-flex h-7 items-center rounded-full border border-[#E2E5EC] bg-white px-2.5 text-[11.5px] font-medium text-[#18191B] hover:border-[#18191B] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]"
                          >
                            Cite
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onInspectSource(rowPath)}
                            aria-label={`Inspect offer ${offer.row ?? idx} source`}
                            className="inline-flex h-7 items-center rounded-full px-2 text-[11.5px] text-[#7D828C] hover:bg-[#F5F6F8] hover:text-[#18191B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]"
                          >
                            Source
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile stacked pure-white offer cards */}
        <div className="flex flex-col gap-2 sm:hidden">
          {offers.length === 0 ? (
            <div className="rounded-[10px] border border-[#E8EAEF] p-3 text-center text-[13px] text-[#7D828C]">
              No offer rows recorded in this capture.
            </div>
          ) : (
            offers.map((offer, idx) => {
              const rowPath = `capture.offers.${idx}`;
              const isCited = offer.row !== null && offer.row === draft.row;
              const isCandidateMatch =
                offer.row !== null &&
                verification.candidate_offer_row === offer.row;
              const sellerMissing = !offer.seller || offer.seller.trim() === "";

              return (
                <div
                  key={`mobile-${offer.row ?? "null"}-${idx}`}
                  className={cn(
                    "rounded-[10px] bg-white p-3",
                    isCited
                      ? "border-[1.5px] border-[#2F66E2]"
                      : "border border-[#ECEEF2]"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular text-[13.5px] font-semibold text-[#18191B]">
                          {offer.row || "—"}
                        </span>
                        <span className="text-[#C7CCD6]">·</span>
                        <span className="font-mono-tabular text-[13px] font-medium text-[#5C626D]">
                          {sellerMissing ? "Missing ID" : offer.seller}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#5C626D] break-words">
                        {offer.name || "Unknown storefront"}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1">
                      {offer.featured && (
                        <span className="rounded-full border border-[#E8EAEF] bg-[#F7F8FA] px-2 py-0.5 text-[11px] font-medium text-[#5C626D]">
                          Featured
                        </span>
                      )}
                      {isCited && (
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                            verification.status === "ready"
                              ? "border-[#CBEAD9] bg-[#F1FBF6] text-[#1E7E52]"
                              : "border-[#2F66E2] bg-[#F7F9FE] text-[#2F66E2]"
                          )}
                        >
                          Cited
                        </span>
                      )}
                      {isCandidateMatch && !isCited && (
                        <span className="rounded-full border border-[#CBEAD9] bg-[#F1FBF6] px-2 py-0.5 text-[11px] font-medium text-[#1E7E52]">
                          Matches draft
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectSource(rowPath)}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-full border border-[#E2E5EC] bg-white px-3 text-[12.5px] font-medium text-[#18191B]"
                    >
                      Inspect source
                    </button>
                    {offer.row && !isCited && (
                      <button
                        type="button"
                        disabled={isVerifying}
                        onClick={() => {
                          if (offer.row) onCiteRow(offer.row);
                        }}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-full bg-[#18191B] px-3 text-[12.5px] font-medium text-white disabled:opacity-50"
                      >
                        Cite {offer.row}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="mt-4 pt-3.5 border-t border-[#F0F1F4]">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="section-kicker">Recent revisions</span>
          <button
            type="button"
            onClick={onOpenChanges}
            className="text-[11.5px] text-[#8D939E] hover:text-[#18191B] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs"
          >
            View all
          </button>
        </div>

        <ul className="flex flex-col gap-1.5 text-[12px] leading-[1.45]">
          {recentFeed.map((entry, idx) => {
            const fadeClass =
              idx === 0
                ? "text-[#18191B]"
                : idx === 1
                  ? "text-[#7D828C]"
                  : idx === 2
                    ? "text-[#B0B5BF]"
                    : "text-[#D4D8E0]";

            return (
              <li key={`${entry.revision}-${idx}`}>
                <button
                  type="button"
                  onClick={onOpenChanges}
                  className={cn(
                    "w-full text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] rounded-xs",
                    fadeClass
                  )}
                >
                  <span className="font-medium">{entry.label}</span>
                  {" · "}
                  {entry.field ? (
                    <span className="font-mono-tabular">
                      draft.{entry.field}: {entry.before ?? "null"} →{" "}
                      {entry.after ?? "null"}
                    </span>
                  ) : (
                    <span>Initial check</span>
                  )}
                  {" · "}
                  <span>{entry.verification.heading}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
