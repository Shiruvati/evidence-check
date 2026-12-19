"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApiError,
  fetchCaseDetail,
  fetchCaseList,
  verifyCaseDraft,
} from "@/lib/api";
import {
  buildCaseExportJson,
  clearStoredEditsForCase,
  loadStoredEditsForCase,
  saveStoredEditsForCase,
} from "@/lib/storage";
import type {
  CaseDetailResponse,
  CaseSummary,
  DraftComplaint,
  DraftRevisionEntry,
  NextEditAction,
  StoredDraftEdit,
} from "@/lib/types";
import { DecisionStrip } from "./decision-strip";
import { DraftPanel } from "./draft-panel";
import { OffersLedgerPanel } from "./offers-ledger-panel";
import { TracePanel } from "./trace-panel";
import { type DrawerMode, WorkspaceDrawer } from "./workspace-drawer";

const DEFAULT_CASE_ID = "swapped";

interface PendingFailedEdit {
  field: "seller" | "row";
  value: string;
  draft: DraftComplaint;
}

export function ReviewWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const caseSelectId = useId();

  const requestedCaseId = searchParams.get("case") || DEFAULT_CASE_ID;

  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [caseDetail, setCaseDetail] = useState<CaseDetailResponse | null>(null);
  const [history, setHistory] = useState<DraftRevisionEntry[]>([]);
  const [reloadToken, setReloadToken] = useState<number>(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [failedEdit, setFailedEdit] = useState<PendingFailedEdit | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>("evidence");
  const [selectedSourcePath, setSelectedSourcePath] =
    useState<string>("capture");
  const [highlightedSourcePath, setHighlightedSourcePath] = useState<
    string | null
  >(null);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [copiedFeedback, setCopiedFeedback] = useState<boolean>(false);

  const loadSeqRef = useRef<number>(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const verifySeqRef = useRef<number>(0);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    return () => {
      setExportMenuOpen(false);
    };
  }, []);

  const triggerReloadCase = useCallback(() => {
    setLoadError(null);
    setVerifyError(null);
    setFailedEdit(null);
    setReloadToken((t) => t + 1);
  }, []);

  useEffect(() => {
    loadAbortRef.current?.abort();
    verifyAbortRef.current?.abort();

    const controller = new AbortController();
    loadAbortRef.current = controller;
    const seq = ++loadSeqRef.current;
    verifySeqRef.current += 1;

    let active = true;

    async function runLoad() {
      try {
        const [listRes, detailRes] = await Promise.all([
          fetchCaseList(controller.signal),
          fetchCaseDetail(requestedCaseId, controller.signal),
        ]);

        if (!active || seq !== loadSeqRef.current) return;

        setCases(listRes.cases);
        setCaseDetail(detailRes);
        setLoadError(null);
        setVerifyError(null);
        setFailedEdit(null);
        setHighlightedSourcePath(null);

        const originalEntry: DraftRevisionEntry = {
          revision: 0,
          label: "Original",
          field: null,
          before: null,
          after: null,
          draft: detailRes.original_draft,
          verification: detailRes.verification,
          editedAt: null,
        };

        const storedEdits = loadStoredEditsForCase(
          detailRes.id,
          detailRes.fixture_version
        );

        if (storedEdits.length === 0) {
          setHistory([originalEntry]);
          setIsVerifying(false);
          return;
        }

        // Restore draft edits ONLY after revalidating against the backend verifier
        setHistory([originalEntry]);
        setIsVerifying(true);

        const rebuilt: DraftRevisionEntry[] = [originalEntry];
        const validEdits: StoredDraftEdit[] = [];

        for (const edit of storedEdits) {
          const verifyRes = await verifyCaseDraft(
            detailRes.id,
            edit.draft,
            controller.signal
          );
          if (!active || seq !== loadSeqRef.current) return;
          const revNumber = rebuilt.length;
          rebuilt.push({
            revision: revNumber,
            label: `Revision ${revNumber}`,
            field: edit.field,
            before: edit.before,
            after: edit.after,
            draft: edit.draft,
            verification: verifyRes.verification,
            editedAt: edit.editedAt,
          });
          validEdits.push({ ...edit, revision: revNumber });
        }

        if (!active || seq !== loadSeqRef.current) return;
        saveStoredEditsForCase(
          detailRes.id,
          detailRes.fixture_version,
          validEdits
        );
        setHistory(rebuilt);
        setIsVerifying(false);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (!active || seq !== loadSeqRef.current) return;

        const message =
          error instanceof ApiError
            ? error.message
            : "Unable to load case data from the backend service.";
        setLoadError(message);
        setIsVerifying(false);
      }
    }

    void runLoad();

    return () => {
      active = false;
      controller.abort();
      verifyAbortRef.current?.abort();
    };
  }, [requestedCaseId, reloadToken]);

  const isLoadingCase =
    !loadError && (!caseDetail || caseDetail.id !== requestedCaseId);

  const currentEntry = history[history.length - 1] ?? null;
  const currentDraft = currentEntry?.draft ?? caseDetail?.original_draft ?? null;
  const currentVerification =
    currentEntry?.verification ?? caseDetail?.verification ?? null;
  const revisionCount = Math.max(0, history.length - 1);

  const handleSelectCase = useCallback(
    (nextCaseId: string) => {
      if (!nextCaseId || nextCaseId === requestedCaseId) return;
      setDrawerOpen(false);
      const targetUrl =
        nextCaseId === DEFAULT_CASE_ID
          ? "/"
          : `/?case=${encodeURIComponent(nextCaseId)}`;
      router.replace(targetUrl, { scroll: false });
    },
    [requestedCaseId, router]
  );

  const submitSingleFieldEdit = useCallback(
    async (field: "seller" | "row", nextValue: string) => {
      if (!caseDetail || !currentDraft) return;
      const beforeValue = currentDraft[field];
      if (beforeValue === nextValue) return;

      const nextDraft: DraftComplaint = {
        ...currentDraft,
        [field]: nextValue,
      };

      verifyAbortRef.current?.abort();
      const controller = new AbortController();
      verifyAbortRef.current = controller;
      const seq = ++verifySeqRef.current;

      setIsVerifying(true);
      setVerifyError(null);
      setFailedEdit(null);

      try {
        const res = await verifyCaseDraft(
          caseDetail.id,
          nextDraft,
          controller.signal
        );
        if (seq !== verifySeqRef.current) return;

        const nowIso = new Date().toISOString();
        setHistory((prev) => {
          const revNum = prev.length;
          const nextEntry: DraftRevisionEntry = {
            revision: revNum,
            label: `Revision ${revNum}`,
            field,
            before: beforeValue,
            after: nextValue,
            draft: nextDraft,
            verification: res.verification,
            editedAt: nowIso,
          };
          const updated = [...prev, nextEntry];
          const editsOnly: StoredDraftEdit[] = updated
            .slice(1)
            .map((item) => ({
              revision: item.revision,
              field: item.field ?? field,
              before: item.before,
              after: item.after,
              draft: item.draft,
              editedAt: item.editedAt ?? nowIso,
            }));
          saveStoredEditsForCase(
            caseDetail.id,
            caseDetail.fixture_version,
            editsOnly
          );
          return updated;
        });
        setIsVerifying(false);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (seq !== verifySeqRef.current) return;

        const msg =
          error instanceof ApiError
            ? error.message
            : "Backend verification request failed.";
        setVerifyError(msg);
        setFailedEdit({ field, value: nextValue, draft: nextDraft });
        setIsVerifying(false);
      }
    },
    [caseDetail, currentDraft]
  );

  const handleApplyNextEdit = useCallback(
    (edit: NextEditAction) => {
      void submitSingleFieldEdit(edit.field, edit.value);
    },
    [submitSingleFieldEdit]
  );

  const handleUndoLast = useCallback(async () => {
    if (!caseDetail || history.length <= 1) return;

    const targetHistory = history.slice(0, -1);
    const targetDraft = targetHistory[targetHistory.length - 1].draft;

    verifyAbortRef.current?.abort();
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    const seq = ++verifySeqRef.current;

    setIsVerifying(true);
    setVerifyError(null);
    setFailedEdit(null);

    try {
      const res = await verifyCaseDraft(
        caseDetail.id,
        targetDraft,
        controller.signal
      );
      if (seq !== verifySeqRef.current) return;

      const updatedLast: DraftRevisionEntry = {
        ...targetHistory[targetHistory.length - 1],
        verification: res.verification,
      };
      const updated = [...targetHistory.slice(0, -1), updatedLast];
      setHistory(updated);

      const editsOnly: StoredDraftEdit[] = updated.slice(1).map((item) => ({
        revision: item.revision,
        field: item.field ?? "seller",
        before: item.before,
        after: item.after,
        draft: item.draft,
        editedAt: item.editedAt ?? new Date().toISOString(),
      }));
      saveStoredEditsForCase(
        caseDetail.id,
        caseDetail.fixture_version,
        editsOnly
      );
      setIsVerifying(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      if (seq !== verifySeqRef.current) return;

      setVerifyError(
        error instanceof ApiError
          ? error.message
          : "Unable to recheck draft while undoing."
      );
      setIsVerifying(false);
    }
  }, [caseDetail, history]);

  const handleReset = useCallback(() => {
    if (!caseDetail || history.length === 0) return;
    verifyAbortRef.current?.abort();
    verifySeqRef.current += 1;

    clearStoredEditsForCase(caseDetail.id);
    setVerifyError(null);
    setFailedEdit(null);
    setIsVerifying(false);
    setHistory([
      {
        revision: 0,
        label: "Original",
        field: null,
        before: null,
        after: null,
        draft: caseDetail.original_draft,
        verification: caseDetail.verification,
        editedAt: null,
      },
    ]);
  }, [caseDetail, history.length]);

  const openDrawer = useCallback((mode: DrawerMode, sourcePath?: string) => {
    if (document.activeElement instanceof HTMLElement) {
      lastTriggerRef.current = document.activeElement;
    }
    if (sourcePath) {
      setSelectedSourcePath(sourcePath);
      setHighlightedSourcePath(sourcePath);
    }
    setDrawerMode(mode);
    setDrawerOpen(true);
  }, []);

  const handleDrawerOpenChange = useCallback((open: boolean) => {
    setDrawerOpen(open);
    if (!open) {
      const trigger = lastTriggerRef.current;
      if (trigger && trigger.isConnected) {
        requestAnimationFrame(() => trigger.focus());
      }
    }
  }, []);

  const handleDownloadJson = useCallback(() => {
    if (!caseDetail || history.length === 0) return;
    const payload = buildCaseExportJson(caseDetail, history);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `evidence-check-${caseDetail.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [caseDetail, history]);

  const handleCopyJson = useCallback(async () => {
    if (!caseDetail || history.length === 0) return;
    const payload = buildCaseExportJson(caseDetail, history);
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  }, [caseDetail, history]);

  const handleRetryVerify = useCallback(() => {
    if (failedEdit) {
      void submitSingleFieldEdit(failedEdit.field, failedEdit.value);
    } else if (caseDetail) {
      triggerReloadCase();
    }
  }, [failedEdit, submitSingleFieldEdit, caseDetail, triggerReloadCase]);

  const selectedCaseSummary = cases.find((c) => c.id === requestedCaseId);

  if (isLoadingCase && !caseDetail) {
    return (
      <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 py-6 sm:px-6 lg:px-8">
        <div className="surface-card p-6">
          <div className="h-6 w-56 rounded bg-[#F1F2F5]" />
          <div className="mt-3 h-4 w-80 rounded bg-[#F5F6F8]" />
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="h-56 rounded-xl bg-[#FAFAFC]" />
            <div className="h-56 rounded-xl bg-[#FAFAFC]" />
            <div className="h-56 rounded-xl bg-[#FAFAFC]" />
          </div>
        </div>
      </main>
    );
  }

  if (loadError || !caseDetail || !currentDraft || !currentVerification) {
    return (
      <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 py-10 sm:px-6 lg:px-8">
        <div role="alert" className="surface-card mx-auto max-w-lg p-6">
          <div className="flex items-start gap-3">
            <AlertCircle
              className="size-5 shrink-0 text-[#18191B] mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-[#18191B]">
                Unable to load verification case
              </h1>
              <p className="mt-1.5 text-[14px] leading-5 text-[#5C626D]">
                {loadError ||
                  "The Evidence Check backend API could not be reached."}
              </p>
              <p className="mt-2 text-[12.5px] text-[#8D939E]">
                Evidence Check never fabricates verification results when the
                server verifier is unavailable.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={triggerReloadCase}
                  className="h-9 rounded-full bg-[#18191B] px-4 text-[13px] font-medium text-white hover:bg-[#2C2E33]"
                >
                  <RefreshCw className="size-3.5 mr-1.5" />
                  Retry connection
                </Button>
                {requestedCaseId !== DEFAULT_CASE_ID && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleSelectCase(DEFAULT_CASE_ID)}
                    className="h-9 rounded-full border-[#E2E5EC] bg-white px-4 text-[#18191B]"
                  >
                    Open default case
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const metaMarket =
    caseDetail.sources.capture?.market || currentDraft.market || "—";
  const metaAsin =
    caseDetail.sources.capture?.asin || currentDraft.asin || "—";
  const metaCapture =
    caseDetail.sources.capture?.id || currentDraft.capture || "—";

  const primaryEdit =
    currentVerification.next_edits.find((e) => e.primary) ??
    currentVerification.next_edits[0] ??
    null;

  return (
    <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 pt-2 pb-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-5">
        <section
          aria-label="Verification status and case controls"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <h1 className="text-[24px] sm:text-[28px] font-semibold leading-[1.16] tracking-[-0.03em] text-[#18191B]">
                <span>
                  {isVerifying
                    ? "Checking draft…"
                    : currentVerification.heading}
                </span>
                <span className="text-[#8D939E] font-medium">
                  {" "}
                  — {caseDetail.item_title}.
                </span>
              </h1>
              <p className="mt-1 text-[16px] sm:text-[18px] font-medium leading-[1.35] tracking-[-0.02em] text-[#8D939E]">
                {isVerifying
                  ? "Recomputing attribution trace against immutable source records."
                  : currentVerification.explanation}
              </p>
            </div>

            <div className="flex shrink-0 items-center lg:pb-0.5">
              {primaryEdit ? (
                <Button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => handleApplyNextEdit(primaryEdit)}
                  className="min-h-[44px] w-full sm:min-h-0 sm:h-10 sm:w-auto rounded-full bg-[#18191B] px-5 text-[13.5px] font-medium text-white hover:bg-[#2C2E33] shadow-xs transition-colors duration-150 focus-visible:ring-[#2F66E2]"
                >
                  {isVerifying && (
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  )}
                  <span>{primaryEdit.label}</span>
                  <ArrowRight className="size-3.5 ml-1.5" aria-hidden="true" />
                </Button>
              ) : currentVerification.status === "ready" ? (
                <Button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => openDrawer("changes")}
                  className="min-h-[44px] w-full sm:min-h-0 sm:h-10 sm:w-auto rounded-full bg-[#18191B] px-5 text-[13.5px] font-medium text-white hover:bg-[#2C2E33] shadow-xs transition-colors duration-150 focus-visible:ring-[#2F66E2]"
                >
                  <span>View changes</span>
                  <ArrowRight className="size-3.5 ml-1.5" aria-hidden="true" />
                </Button>
              ) : currentVerification.primary_inspect_path ? (
                <Button
                  type="button"
                  disabled={isVerifying}
                  onClick={() =>
                    openDrawer(
                      "evidence",
                      currentVerification.primary_inspect_path || "capture"
                    )
                  }
                  className="min-h-[44px] w-full sm:min-h-0 sm:h-10 sm:w-auto rounded-full bg-[#18191B] px-5 text-[13.5px] font-medium text-white hover:bg-[#2C2E33] shadow-xs transition-colors duration-150 focus-visible:ring-[#2F66E2]"
                >
                  <span>
                    {currentVerification.primary_inspect_label ||
                      "Inspect source"}
                  </span>
                  <ArrowRight className="size-3.5 ml-1.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          </div>

          {/* Quiet utility row: Case selector + selectable metadata + View changes / Reset / Export pills */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
              <div className="w-full sm:w-[218px] shrink-0">
                <label htmlFor={caseSelectId} className="sr-only">
                  Select synthetic case
                </label>
                <Select
                  value={caseDetail.id}
                  onValueChange={(val) => {
                    if (val) handleSelectCase(val);
                  }}
                >
                  <SelectTrigger
                    id={caseSelectId}
                    aria-label="Select case"
                    className="min-h-[40px] sm:min-h-0 sm:h-8 w-full rounded-full bg-white border-[#E2E5EC] px-3 text-[12.5px] font-medium text-[#18191B] hover:border-[#BFC5D1] focus-visible:border-[#2F66E2] focus-visible:ring-[#2F66E2]/20"
                  >
                    <SelectValue>
                      {() => (
                        <span className="truncate">
                          {selectedCaseSummary?.title ?? caseDetail.title}
                        </span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent align="start" className="min-w-[270px] max-h-80">
                    {cases.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        <span className="truncate">{item.title}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <span className="font-mono-tabular text-[12.5px] text-[#7D828C] select-text">
                {metaMarket} · {metaAsin} · Capture {metaCapture}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => openDrawer("changes")}
                className="min-h-[40px] sm:min-h-0 sm:h-8 rounded-full border-[#E2E5EC] bg-white px-3 text-[12.5px] font-medium text-[#18191B] hover:border-[#BFC5D1] hover:bg-[#FAFBFD]"
              >
                <History className="size-3.5 mr-1.5 text-[#7D828C]" />
                <span>View changes</span>
                <span className="ml-1.5 font-mono-tabular text-[11.5px] text-[#7D828C]">
                  {revisionCount}
                </span>
              </Button>

              {revisionCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isVerifying}
                  onClick={handleReset}
                  className="min-h-[40px] sm:min-h-0 sm:h-8 rounded-full border-[#E2E5EC] bg-white px-3 text-[12.5px] font-medium text-[#18191B] hover:border-[#BFC5D1] hover:bg-[#FAFBFD]"
                >
                  <RotateCcw className="size-3.5 mr-1.5 text-[#7D828C]" />
                  <span>Reset</span>
                </Button>
              )}

              <DropdownMenu
                open={exportMenuOpen}
                onOpenChange={setExportMenuOpen}
              >
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-[40px] sm:min-h-0 sm:h-8 rounded-full border-[#E2E5EC] bg-white px-3 text-[12.5px] font-medium text-[#18191B] hover:border-[#BFC5D1] hover:bg-[#FAFBFD]"
                    />
                  }
                >
                  <span>Export</span>
                  <ChevronDown className="size-3.5 ml-1 text-[#7D828C]" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[180px]">
                  <DropdownMenuItem onClick={handleDownloadJson}>
                    <Download className="size-3.5 mr-1.5 text-[#7D828C]" />
                    <span>Download case JSON</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void handleCopyJson()}>
                    {copiedFeedback ? (
                      <Check className="size-3.5 mr-1.5 text-[#1E9E63]" />
                    ) : (
                      <Copy className="size-3.5 mr-1.5 text-[#7D828C]" />
                    )}
                    <span>
                      {copiedFeedback ? "Copied JSON" : "Copy case JSON"}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {verifyError && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2F66E2]/50 bg-[#F7F9FE] px-4 py-2.5 text-[13px] text-[#18191B] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="size-4 shrink-0 mt-0.5 text-[#2F66E2]" />
                <span>
                  <strong>Recheck failed.</strong> {verifyError}{" "}
                  {failedEdit
                    ? "Last confirmed draft is preserved; your unconfirmed edit has not been applied."
                    : ""}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRetryVerify}
                  className="h-8 rounded-full border-[#2F66E2] bg-white px-3 text-[#18191B] hover:bg-[#EEF3FE]"
                >
                  <RefreshCw className="size-3.5 mr-1" />
                  Retry
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setVerifyError(null);
                    setFailedEdit(null);
                  }}
                  className="h-8 rounded-full px-3 text-[#5C626D] hover:bg-[#EAEEF8]"
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}
        </section>

        <DecisionStrip
          draft={currentDraft}
          sources={caseDetail.sources}
          verification={currentVerification}
          isVerifying={isVerifying}
          onInspectPath={(path) => openDrawer("evidence", path)}
        />

        <section
          aria-label="Draft complaint and source records comparison"
          className="flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className="inline-flex size-[20px] shrink-0 items-center justify-center rounded-full bg-[#18191B] text-[11px] font-semibold text-white tabular-nums"
              aria-hidden="true"
            >
              2
            </span>
            <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#18191B]">
              Resolve draft attribution
            </h2>
            <span className="rounded-full border border-[#E2E5EC] bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#7D828C]">
              Offline HTML
            </span>
            <span className="text-[13.5px] text-[#7D828C]">
              Select seller and offer independently — rechecked on every change.
            </span>
          </div>

          <div className="surface-card overflow-hidden">
            <div className="grid grid-cols-1 divide-y divide-[#F0F1F4] lg:grid-cols-[27%_37%_36%] lg:divide-y-0 lg:divide-x">
              <DraftPanel
                draft={currentDraft}
                originalDraft={caseDetail.original_draft}
                sources={caseDetail.sources}
                verification={currentVerification}
                isVerifying={isVerifying}
                onChangeSeller={(sellerId) =>
                  void submitSingleFieldEdit("seller", sellerId)
                }
                onChangeRow={(rowId) =>
                  void submitSingleFieldEdit("row", rowId)
                }
                onFocusSource={(path, open) => {
                  setHighlightedSourcePath(path);
                  if (open) openDrawer("evidence", path);
                }}
              />

              <TracePanel
                draft={currentDraft}
                itemTitle={caseDetail.item_title}
                sources={caseDetail.sources}
                verification={currentVerification}
                revisionCount={revisionCount}
                isVerifying={isVerifying}
                onInspectSource={(path) => openDrawer("evidence", path)}
              />

              <OffersLedgerPanel
                draft={currentDraft}
                sources={caseDetail.sources}
                verification={currentVerification}
                history={history}
                highlightedSourcePath={highlightedSourcePath}
                isVerifying={isVerifying}
                onInspectSource={(path) => openDrawer("evidence", path)}
                onCiteRow={(rowId) => void submitSingleFieldEdit("row", rowId)}
                onOpenChanges={() => openDrawer("changes")}
              />
            </div>
          </div>
        </section>

        <section
          aria-label="Verification guarantees"
          className="mt-3 grid grid-cols-1 gap-5 pt-4 text-[13px] sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <div className="font-semibold text-[#18191B]">
              Immutable source records
            </div>
            <p className="mt-1 text-[#7D828C] leading-[1.45]">
              Offline HTML captures, receipts, and inspections are never edited.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#18191B]">
              One field per revision
            </div>
            <p className="mt-1 text-[#7D828C] leading-[1.45]">
              Seller and cited offer change independently with instant recheck.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#18191B]">
              Stable seller ID matching
            </div>
            <p className="mt-1 text-[#7D828C] leading-[1.45]">
              Attribution compares IDs in-market, never Buy Box featured rank.
            </p>
          </div>
          <div>
            <div className="font-semibold text-[#18191B]">
              Ready for review only
            </div>
            <p className="mt-1 text-[#7D828C] leading-[1.45]">
              Consistent traces never adjudicate infringement or send notices.
            </p>
          </div>
        </section>

        <footer className="flex flex-col gap-3 border-t border-[#F0F1F4] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[15px] font-semibold tracking-[-0.015em] text-[#18191B]">
              Benchmark all 24 synthetic cases
            </div>
            <p className="text-[13px] text-[#7D828C]">
              Compare Page only, Page + order, and Full trace checks from scratch.
            </p>
          </div>
          <Link
            href="/evaluations"
            className="inline-flex min-h-[42px] sm:min-h-0 sm:h-10 items-center justify-center rounded-full bg-[#18191B] px-5 text-[13.5px] font-medium text-white hover:bg-[#2C2E33] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2] focus-visible:ring-offset-2 shrink-0"
          >
            <span>Open Evaluations</span>
            <ArrowRight className="size-3.5 ml-1.5" aria-hidden="true" />
          </Link>
        </footer>
      </div>

      <WorkspaceDrawer
        open={drawerOpen}
        mode={drawerMode}
        selectedSourcePath={selectedSourcePath}
        sourceReferences={caseDetail.source_references}
        sources={caseDetail.sources}
        history={history}
        isVerifying={isVerifying}
        onOpenChange={handleDrawerOpenChange}
        onModeChange={setDrawerMode}
        onSelectSourcePath={(path) => {
          setSelectedSourcePath(path);
          setHighlightedSourcePath(path);
        }}
        onUndo={() => void handleUndoLast()}
        onReset={handleReset}
        onDownloadJson={handleDownloadJson}
      />
    </main>
  );
}
