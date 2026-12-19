"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import {
  AlertCircle,
  ArrowRight,
  Download,
  FileCode2,
  History,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type {
  DraftRevisionEntry,
  SourceRecords,
  SourceReference,
} from "@/lib/types";

export type DrawerMode = "evidence" | "changes";

interface WorkspaceDrawerProps {
  open: boolean;
  mode: DrawerMode;
  selectedSourcePath: string;
  sourceReferences: Record<string, SourceReference>;
  sources: SourceRecords;
  history: DraftRevisionEntry[];
  isVerifying: boolean;
  onOpenChange: (open: boolean) => void;
  onModeChange: (mode: DrawerMode) => void;
  onSelectSourcePath: (path: string) => void;
  onUndo: () => void;
  onReset: () => void;
  onDownloadJson: () => void;
}

function renderHighlightedSnippet(ref: SourceReference) {
  const snippet = ref.snippet ?? "";
  const start = Math.max(0, Math.min(ref.highlight_start ?? 0, snippet.length));
  const end = Math.max(start, Math.min(ref.highlight_end ?? start, snippet.length));
  const lineStart = ref.line_start ?? 1;

  const before = snippet.slice(0, start);
  const match = snippet.slice(start, end);
  const after = snippet.slice(end);
  const lineCount = snippet.split("\n").length;

  return (
    <div className="rounded-[12px] border border-[#E8EAEF] bg-[#FAFAFC] overflow-x-auto">
      <div className="flex min-w-0 font-mono-tabular text-[12px] leading-[1.65]">
        <div
          aria-hidden="true"
          className="select-none border-r border-[#F0F1F4] bg-[#F5F6F8] px-2.5 py-2.5 text-right text-[#9398A3]"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx}>{lineStart + idx}</div>
          ))}
        </div>
        <pre className="m-0 flex-1 overflow-x-auto p-2.5 text-[#18191B] whitespace-pre">
          <code>
            {before}
            {match ? (
              <mark className="rounded-[3px] bg-[#DBEAFE] px-0.5 text-[#18191B] font-medium">
                {match}
              </mark>
            ) : null}
            {after}
          </code>
        </pre>
      </div>
    </div>
  );
}

function sourceTypeLabel(sourceType: SourceReference["source_type"]): string {
  switch (sourceType) {
    case "capture_html":
      return "Marketplace capture HTML";
    case "order_record":
      return "Test order receipt";
    case "inspection_record":
      return "Physical inspection report";
  }
}

function formatCapturedValue(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "Missing (null / blank)";
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "Empty";
    return entries
      .map(([k, v]) => `${k}: ${v === null ? "null" : String(v)}`)
      .join(" · ");
  }
  return String(value);
}

export function WorkspaceDrawer({
  open,
  mode,
  selectedSourcePath,
  sourceReferences,
  sources,
  history,
  isVerifying,
  onOpenChange,
  onModeChange,
  onSelectSourcePath,
  onUndo,
  onReset,
  onDownloadJson,
}: WorkspaceDrawerProps) {
  const evidenceTabRef = useRef<HTMLButtonElement | null>(null);
  const changesTabRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    return () => {
      onOpenChange(false);
    };
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const target =
        mode === "changes" ? changesTabRef.current : evidenceTabRef.current;
      target?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, mode]);

  const activeRef: SourceReference | undefined =
    sourceReferences[selectedSourcePath] ??
    sourceReferences["capture"] ??
    Object.values(sourceReferences)[0];

  const quickSourceLinks: Array<{ path: string; label: string }> = [
    { path: sources.order ? "order.seller" : "order", label: "Order receipt" },
    {
      path: sources.inspection ? "inspection.order_line" : "inspection",
      label: "Inspection",
    },
    { path: "capture", label: "Capture header" },
    ...(sources.capture?.offers ?? []).map((offer, idx) => ({
      path: `capture.offers.${idx}`,
      label: `Offer ${offer.row ?? `#${idx + 1}`}`,
    })),
  ];

  const revisionCount = Math.max(0, history.length - 1);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="data-[side=right]:w-[92vw] data-[side=right]:max-w-[92vw] data-[side=right]:sm:w-full data-[side=right]:sm:max-w-[540px] p-0 gap-0 bg-white border-l border-[#E8EAEF]"
      >
        <SheetHeader className="border-b border-[#F0F1F4] px-4 sm:px-5 pt-4 pb-3.5 pr-12">
          <SheetTitle className="text-[16px] font-semibold tracking-[-0.02em] text-[#18191B]">
            {mode === "evidence" ? "Source evidence" : "Change history"}
          </SheetTitle>
          <SheetDescription className="text-[13px] text-[#7D828C]">
            {mode === "evidence"
              ? "Exact escaped excerpt extracted from immutable offline source files."
              : "Revision audit of draft-only edits. Underlying evidence records are never edited."}
          </SheetDescription>

          <div
            role="tablist"
            aria-label="Drawer view"
            className="mt-3 inline-flex w-fit max-w-full rounded-full border border-[#E8EAEF] bg-[#F5F6F8] p-0.5"
          >
            <button
              ref={evidenceTabRef}
              type="button"
              role="tab"
              aria-selected={mode === "evidence"}
              onClick={() => onModeChange("evidence")}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                mode === "evidence"
                  ? "bg-white text-[#18191B] shadow-2xs"
                  : "text-[#7D828C] hover:text-[#18191B]"
              )}
            >
              <FileCode2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Evidence details</span>
            </button>
            <button
              ref={changesTabRef}
              type="button"
              role="tab"
              aria-selected={mode === "changes"}
              onClick={() => onModeChange("changes")}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                mode === "changes"
                  ? "bg-white text-[#18191B] shadow-2xs"
                  : "text-[#7D828C] hover:text-[#18191B]"
              )}
            >
              <History className="size-3.5 shrink-0" aria-hidden="true" />
              <span>View changes ({revisionCount})</span>
            </button>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4">
          {mode === "evidence" ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">
                {quickSourceLinks.map((item) => {
                  const isActive =
                    selectedSourcePath === item.path ||
                    (item.path === "capture" &&
                      selectedSourcePath.startsWith("capture.") &&
                      !selectedSourcePath.startsWith("capture.offers."));
                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => onSelectSourcePath(item.path)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                        isActive
                          ? "border-[#2F66E2] bg-white text-[#2F66E2]"
                          : "border-[#E8EAEF] bg-white text-[#7D828C] hover:border-[#C7CCD6] hover:text-[#18191B]"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {activeRef ? (
                <>
                  <dl className="grid grid-cols-1 gap-y-2.5 rounded-[12px] border border-[#E8EAEF] bg-[#FAFAFC] p-3.5 text-[13px] sm:grid-cols-2 sm:gap-x-4">
                    <div>
                      <dt className="section-kicker mb-0.5">Source type</dt>
                      <dd className="font-medium text-[#18191B]">
                        {sourceTypeLabel(activeRef.source_type)}
                      </dd>
                    </div>
                    <div>
                      <dt className="section-kicker mb-0.5">Source ID</dt>
                      <dd className="font-mono-tabular font-medium text-[#18191B]">
                        {activeRef.source_id || "Missing"}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="section-kicker mb-0.5">Saved record</dt>
                      <dd className="font-mono-tabular text-[12px] text-[#18191B] break-words">
                        {activeRef.document_name || "No document attached"}
                      </dd>
                    </div>
                    <div>
                      <dt className="section-kicker mb-0.5">Location</dt>
                      <dd className="font-mono-tabular text-[12px] text-[#18191B]">
                        {activeRef.location}
                      </dd>
                    </div>
                    <div>
                      <dt className="section-kicker mb-0.5">Pointer path</dt>
                      <dd className="font-mono-tabular text-[12px] text-[#18191B]">
                        {activeRef.path}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="section-kicker mb-0.5">Captured value</dt>
                      <dd className="font-mono-tabular text-[12px] font-medium text-[#18191B] break-words">
                        {formatCapturedValue(activeRef.captured_value)}
                      </dd>
                    </div>
                  </dl>

                  {activeRef.missing && !activeRef.snippet ? (
                    <div className="rounded-[12px] border border-[#E2E5EC] bg-[#FAFAFC] p-4">
                      <div className="flex items-start gap-2.5 text-[#18191B]">
                        <AlertCircle
                          className="size-4 shrink-0 mt-0.5 text-[#2F66E2]"
                          aria-hidden="true"
                        />
                        <div className="text-[13px]">
                          <p className="font-semibold">
                            Source document missing
                          </p>
                          <p className="mt-1 text-[#5C626D]">
                            {activeRef.missing_reason ||
                              "No raw source document is available for this field. Evidence Check never fabricates missing excerpts."}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-[12px] text-[#7D828C]">
                        <span>Raw excerpt (HTML-escaped text)</span>
                        {activeRef.layout && (
                          <span className="font-mono-tabular text-[#9398A3]">
                            {activeRef.layout}
                          </span>
                        )}
                      </div>
                      {renderHighlightedSnippet(activeRef)}
                      {activeRef.missing && activeRef.missing_reason && (
                        <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-[#5C626D]">
                          <AlertCircle
                            className="size-3.5 shrink-0 text-[#2F66E2]"
                            aria-hidden="true"
                          />
                          <span>{activeRef.missing_reason}</span>
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[13px] text-[#7D828C]">
                  Select a field or offer row to inspect its source excerpt.
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="rounded-[10px] border border-[#F0F1F4] bg-[#FAFAFC] px-3.5 py-2.5 text-[12.5px] text-[#5C626D]">
                Evidence records are read-only. Every revision below changes
                draft fields only and was recomputed by the backend verifier.
              </div>

              <ol className="flex flex-col gap-3">
                {history.map((entry, idx) => {
                  const isCurrent = idx === history.length - 1;
                  const relevantPaths = Array.from(
                    new Set([
                      ...entry.verification.failing_source_paths,
                      ...entry.verification.supporting_source_paths,
                    ])
                  ).filter((p) => p in sourceReferences);

                  return (
                    <li
                      key={`${entry.revision}-${idx}`}
                      className={cn(
                        "rounded-[12px] bg-white p-3.5",
                        isCurrent
                          ? "border-[1.5px] border-[#2F66E2] shadow-[0_1px_2px_rgba(47,102,226,0.08)]"
                          : "border border-[#E8EAEF]"
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-[#18191B]">
                            {entry.label}
                          </span>
                          {isCurrent && (
                            <span className="rounded-full border border-[#2F66E2]/40 bg-[#F7F9FE] px-2 py-0.5 text-[11px] font-medium text-[#2F66E2]">
                              Current
                            </span>
                          )}
                        </div>
                        <span
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium",
                            entry.verification.tone === "consistent"
                              ? "border-[#CBEAD9] bg-[#F1FBF6] text-[#1E7E52]"
                              : "border-[#E8EAEF] bg-[#F7F8FA] text-[#4C515A]"
                          )}
                        >
                          {entry.verification.heading}
                        </span>
                      </div>

                      {entry.field ? (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-[#F5F6F8] px-2.5 py-1.5 font-mono-tabular text-[12px] text-[#18191B]">
                          <span className="text-[#7D828C]">
                            draft.{entry.field}:
                          </span>
                          <span className="line-through text-[#8D939E]">
                            {entry.before ?? "null"}
                          </span>
                          <ArrowRight
                            className="size-3 text-[#9398A3]"
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-[#18191B]">
                            {entry.after ?? "null"}
                          </span>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-[#8D939E]">
                          Opening draft loaded from synthetic fixture.
                        </p>
                      )}

                      <p className="mt-2 text-[13px] leading-5 text-[#5C626D]">
                        {entry.verification.explanation}
                      </p>

                      {relevantPaths.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11.5px] text-[#9398A3]">
                            Sources:
                          </span>
                          {relevantPaths.map((path) => (
                            <button
                              key={path}
                              type="button"
                              onClick={() => {
                                onSelectSourcePath(path);
                                onModeChange("evidence");
                              }}
                              className="rounded-full border border-[#E2E5EC] bg-white px-2.5 py-0.5 font-mono-tabular text-[11.5px] text-[#18191B] hover:border-[#2F66E2] hover:text-[#2F66E2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]"
                            >
                              {path}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#F0F1F4] bg-[#FAFAFC] px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={revisionCount === 0 || isVerifying}
              onClick={onUndo}
              className="h-9 rounded-full border-[#E2E5EC] bg-white px-3.5 text-[#18191B] hover:bg-[#F5F6F8]"
            >
              <Undo2 className="size-3.5 mr-1.5" />
              Undo last
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={revisionCount === 0 || isVerifying}
              onClick={onReset}
              className="h-9 rounded-full border-[#E2E5EC] bg-white px-3.5 text-[#18191B] hover:bg-[#F5F6F8]"
            >
              <RotateCcw className="size-3.5 mr-1.5" />
              Reset
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDownloadJson}
            className="h-9 rounded-full border-[#E2E5EC] bg-white px-3.5 text-[#18191B] hover:bg-[#F5F6F8]"
          >
            <Download className="size-3.5 mr-1.5" />
            Download JSON
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
