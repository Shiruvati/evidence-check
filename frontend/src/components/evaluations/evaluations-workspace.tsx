"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { ApiError, runEvaluationsSuite } from "@/lib/api";
import {
  getServerEvaluationSnapshot,
  getStoredEvaluationSnapshot,
  saveStoredEvaluation,
  subscribeStoredEvaluation,
} from "@/lib/storage";
import type { EvaluationCaseRow } from "@/lib/types";

type FilterMode =
  | "all"
  | "simpler_passed_bad"
  | "unsupported"
  | "supported"
  | "recapture";

function renderCheckCell(passed: boolean, unsupportedPass: boolean) {
  if (unsupportedPass) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2F66E2]/50 bg-[#F7F9FE] px-2.5 py-0.5 text-[11.5px] font-medium text-[#2F66E2]">
        <span className="size-1.5 rounded-full bg-[#2F66E2]" aria-hidden="true" />
        <span>Unsupported pass</span>
      </span>
    );
  }
  if (passed) {
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#1E7E52]">
        <Check className="size-3.5 shrink-0 text-[#1E9E63]" aria-hidden="true" />
        <span>Passed</span>
      </span>
    );
  }
  return <span className="text-[12.5px] text-[#8D939E]">Held</span>;
}

export function EvaluationsWorkspace() {
  const result = useSyncExternalStore(
    subscribeStoredEvaluation,
    getStoredEvaluationSnapshot,
    getServerEvaluationSnapshot
  );
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("all");

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleRun = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;

    setIsRunning(true);
    setError(null);

    try {
      const data = await runEvaluationsSuite(controller.signal);
      if (seq !== seqRef.current) return;
      saveStoredEvaluation(data);
      setIsRunning(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (seq !== seqRef.current) return;
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to run the evaluation suite against the backend service."
      );
      setIsRunning(false);
    }
  }, []);

  const filteredCases: EvaluationCaseRow[] = result
    ? result.cases.filter((row) => {
        switch (filter) {
          case "simpler_passed_bad":
            return (
              row.page_only_unsupported_pass ||
              row.page_and_order_unsupported_pass
            );
          case "unsupported":
            return row.expected_outcome === "held";
          case "supported":
            return row.expected_outcome === "supported";
          case "recapture":
            return row.observed_status === "recapture";
          case "all":
          default:
            return true;
        }
      })
    : [];

  const simplerPassedBadCount = result
    ? result.cases.filter(
        (r) => r.page_only_unsupported_pass || r.page_and_order_unsupported_pass
      ).length
    : 0;

  const recaptureCount = result
    ? result.cases.filter((r) => r.observed_status === "recapture").length
    : 0;

  return (
    <main className="mx-auto w-full max-w-[1080px] flex-1 px-5 pt-3 pb-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-3xl">
            <h1 className="text-[26px] sm:text-[32px] font-semibold leading-[1.16] tracking-[-0.03em] text-[#18191B]">
              Evaluations{" "}
              <span className="font-medium text-[#8D939E]">
                across 24 synthetic cases.
              </span>
            </h1>
            <p className="mt-1.5 text-[14.5px] leading-6 text-[#5C626D]">
              Evaluates all 24 original, immutable synthetic fixtures from
              scratch on the backend. Draft edits made in the Review tab do not
              alter these fixtures or counts.
            </p>
          </div>

          <div className="shrink-0">
            <Button
              type="button"
              disabled={isRunning}
              onClick={() => void handleRun()}
              className="min-h-[44px] w-full sm:min-h-0 sm:h-10 sm:w-auto rounded-full bg-[#18191B] px-5 text-[13.5px] font-medium text-white hover:bg-[#2C2E33] shadow-xs focus-visible:ring-[#2F66E2]"
            >
              {isRunning ? (
                <>
                  <Loader2 className="size-4 mr-1.5 animate-spin" />
                  <span>Running 24 cases…</span>
                </>
              ) : (
                <>
                  <span>{result ? "Re-run 24 cases" : "Run 24 cases"}</span>
                  <ArrowRight className="size-4 ml-1.5" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        </section>

        {/* Clean neutral error banner */}
        {error && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-[14px] border border-[#2F66E2]/50 bg-[#F7F9FE] px-4 py-3 text-[13.5px] text-[#18191B] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="size-4 shrink-0 mt-0.5 text-[#2F66E2]"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRun()}
              className="h-8 rounded-full border-[#2F66E2] bg-white px-3 text-[#18191B] hover:bg-[#EEF3FE]"
            >
              <RefreshCw className="size-3.5 mr-1.5" />
              Retry
            </Button>
          </div>
        )}

        {/* Quiet pre-run prompt card */}
        {!result && !isRunning && !error && (
          <section className="surface-card p-6">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-[20px] items-center justify-center rounded-full bg-[#18191B] text-[11px] font-semibold text-white">
                1
              </span>
              <h2 className="text-[15px] font-semibold text-[#18191B]">
                Ready to benchmark the immutable suite
              </h2>
            </div>
            <p className="mt-2 max-w-2xl text-[14px] leading-6 text-[#5C626D]">
              Click <strong className="font-medium text-[#18191B]">Run 24 cases</strong>{" "}
              to compare <strong className="font-medium text-[#18191B]">Page only</strong>,{" "}
              <strong className="font-medium text-[#18191B]">Page + order</strong>, and{" "}
              <strong className="font-medium text-[#18191B]">Full trace</strong> across
              all 24 constructed cases (8 supported, 16 unsupported) and inspect
              every record where a simpler check passes a broken trace.
            </p>
            <p className="mt-2 text-[12.5px] text-[#8D939E]">
              Expected outcomes stay completely outside verifier decision logic
              and are used only to tabulate counts after each run finishes.
            </p>
          </section>
        )}

        {result && (
          <>
            <section
              aria-label="Evaluation summary by check approach"
              className="flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex size-[20px] shrink-0 items-center justify-center rounded-full bg-[#18191B] text-[11px] font-semibold text-white"
                    aria-hidden="true"
                  >
                    1
                  </span>
                  <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#18191B]">
                    Comparison summary
                  </h2>
                  <span className="text-[13.5px] text-[#7D828C]">
                    Three independent checks evaluated on identical immutable fixtures.
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono-tabular text-[12px] text-[#7D828C]">
                  <span>
                    Primary reasons matched:{" "}
                    <strong className="font-semibold text-[#18191B]">
                      {result.full_reason_matches}/{result.total_cases}
                    </strong>
                  </span>
                  <span className="text-[#D4D8E0]">·</span>
                  <span className="text-[#9398A3]">
                    Suite {result.fixture_version}
                  </span>
                </div>
              </div>

              <div className="surface-strip overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13.5px]">
                    <thead>
                      <tr className="border-b border-[#F0F1F4] bg-[#FAFAFC] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9398A3]">
                        <th scope="col" className="py-3 pl-5 pr-3 w-[165px]">
                          Check approach
                        </th>
                        <th scope="col" className="py-3 px-3">
                          What it verifies
                        </th>
                        <th
                          scope="col"
                          className="py-3 px-3 text-right whitespace-nowrap w-[180px]"
                        >
                          Unsupported passes
                        </th>
                        <th
                          scope="col"
                          className="py-3 pl-3 pr-5 text-right whitespace-nowrap w-[155px]"
                        >
                          Supported kept
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F1F4]">
                      {result.approaches.map((approach) => {
                        const isFull = approach.id === "full_trace";
                        return (
                          <tr key={approach.id} className="bg-white">
                            <td className="py-3.5 pl-5 pr-3 font-semibold text-[#18191B] whitespace-nowrap">
                              <span className="inline-flex items-center gap-2">
                                {isFull && (
                                  <span
                                    className="inline-flex size-[13px] items-center justify-center rounded-full bg-[#1E9E63]/16"
                                    aria-hidden="true"
                                  >
                                    <span className="size-[6px] rounded-full bg-[#1E9E63]" />
                                  </span>
                                )}
                                <span>{approach.name}</span>
                              </span>
                            </td>
                            <td className="py-3.5 px-3 text-[13px] text-[#5C626D]">
                              {approach.description}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-tabular whitespace-nowrap">
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[13px] font-semibold",
                                  approach.unsupported_passes > 0
                                    ? "border-[#2F66E2]/40 bg-[#F7F9FE] text-[#2F66E2]"
                                    : "border-[#CBEAD9] bg-[#F1FBF6] text-[#1E7E52]"
                                )}
                              >
                                {approach.unsupported_passes} /{" "}
                                {approach.unsupported_total}
                              </span>
                            </td>
                            <td className="py-3.5 pl-3 pr-5 text-right font-mono-tabular whitespace-nowrap">
                              <span className="font-semibold text-[#18191B]">
                                {approach.supported_kept}
                              </span>
                              <span className="text-[#9398A3]">
                                {" "}
                                / {approach.supported_total}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {result.mismatches.length > 0 && (
                  <div className="border-t border-[#E8EAEF] bg-[#F7F9FE] px-5 py-2.5 text-[13px] text-[#18191B]">
                    <AlertCircle
                      className="inline size-4 mr-1.5 -mt-0.5 text-[#2F66E2]"
                      aria-hidden="true"
                    />
                    {result.mismatches.length} case(s) differed from expected
                    primary reason.
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: Filterable 24-case breakdown */}
            <section
              aria-label="Per-case evaluation breakdown"
              className="flex flex-col gap-2.5"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex size-[20px] shrink-0 items-center justify-center rounded-full bg-[#18191B] text-[11px] font-semibold text-white"
                    aria-hidden="true"
                  >
                    2
                  </span>
                  <h2 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#18191B]">
                    Synthetic cases
                  </h2>
                  <span className="font-mono-tabular text-[12px] text-[#8D939E]">
                    Showing {filteredCases.length} of {result.total_cases}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Filter evaluation cases"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      { id: "all", label: `All (${result.total_cases})` },
                      {
                        id: "simpler_passed_bad",
                        label: `Passed by simpler checks (${simplerPassedBadCount})`,
                      },
                      {
                        id: "unsupported",
                        label: `Held / Recapture (${result.unsupported_total})`,
                      },
                      {
                        id: "supported",
                        label: `Supported (${result.supported_total})`,
                      },
                      {
                        id: "recapture",
                        label: `Needs capture (${recaptureCount})`,
                      },
                    ] as const
                  ).map((item) => {
                    const active = filter === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilter(item.id)}
                        className={cn(
                          "min-h-[36px] sm:min-h-0 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]",
                          active
                            ? "border-[#2F66E2] bg-white text-[#2F66E2]"
                            : "border-[#E8EAEF] bg-white text-[#7D828C] hover:border-[#C7CCD6] hover:text-[#18191B]"
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="surface-card overflow-hidden">
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13.5px]">
                    <thead>
                      <tr className="border-b border-[#F0F1F4] bg-[#FAFAFC] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9398A3]">
                        <th scope="col" className="py-3 pl-5 pr-3">
                          Case
                        </th>
                        <th
                          scope="col"
                          className="py-3 px-2.5 whitespace-nowrap"
                        >
                          Expected
                        </th>
                        <th
                          scope="col"
                          className="py-3 px-2.5 whitespace-nowrap"
                        >
                          Page only
                        </th>
                        <th
                          scope="col"
                          className="py-3 px-2.5 whitespace-nowrap"
                        >
                          Page + order
                        </th>
                        <th scope="col" className="py-3 px-2.5">
                          Full trace (observed)
                        </th>
                        <th
                          scope="col"
                          className="py-3 pl-2.5 pr-5 text-right whitespace-nowrap"
                        >
                          Review
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4F5F7]">
                      {filteredCases.map((row) => (
                        <tr
                          key={row.id}
                          className="bg-white hover:bg-[#FAFBFD] transition-colors duration-150"
                        >
                          <td className="py-3 pl-5 pr-3 align-middle">
                            <div className="font-medium text-[#18191B]">
                              {row.title}
                            </div>
                            <div className="font-mono-tabular text-[11.5px] text-[#9398A3]">
                              {row.id}
                            </div>
                          </td>
                          <td className="py-3 px-2.5 align-middle whitespace-nowrap">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium",
                                row.expected_outcome === "supported"
                                  ? "border-[#CBEAD9] bg-[#F1FBF6] text-[#1E7E52]"
                                  : "border-[#E8EAEF] bg-[#F7F8FA] text-[#5C626D]"
                              )}
                            >
                              {row.expected_outcome === "supported"
                                ? "Supported"
                                : "Hold"}
                            </span>
                          </td>
                          <td className="py-3 px-2.5 align-middle whitespace-nowrap">
                            {renderCheckCell(
                              row.page_only_passed,
                              row.page_only_unsupported_pass
                            )}
                          </td>
                          <td className="py-3 px-2.5 align-middle whitespace-nowrap">
                            {renderCheckCell(
                              row.page_and_order_passed,
                              row.page_and_order_unsupported_pass
                            )}
                          </td>
                          <td className="py-3 px-2.5 align-middle">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "text-[13px] font-medium",
                                  row.observed_status === "ready"
                                    ? "text-[#1E7E52]"
                                    : "text-[#18191B]"
                                )}
                              >
                                {row.observed_heading}
                              </span>
                              <span className="font-mono-tabular text-[11.5px] text-[#9398A3]">
                                {row.observed_reason}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 pl-2.5 pr-5 text-right align-middle whitespace-nowrap">
                            <Link
                              href={
                                row.id === "swapped"
                                  ? "/"
                                  : `/?case=${encodeURIComponent(row.id)}`
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E2E5EC] bg-white px-3 text-[12px] font-medium text-[#18191B] hover:border-[#18191B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F66E2]"
                            >
                              <span>Open case</span>
                              <ArrowUpRight
                                className="size-3.5"
                                aria-hidden="true"
                              />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile stacked cards */}
                <div className="divide-y divide-[#F0F1F4] md:hidden">
                  {filteredCases.map((row) => (
                    <div key={`m-${row.id}`} className="p-4 flex flex-col gap-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-semibold text-[#18191B]">
                            {row.title}
                          </div>
                          <div className="font-mono-tabular text-[12px] text-[#9398A3]">
                            {row.id} · Expected:{" "}
                            {row.expected_outcome === "supported"
                              ? "Supported"
                              : "Hold"}
                          </div>
                        </div>
                        <Link
                          href={
                            row.id === "swapped"
                              ? "/"
                              : `/?case=${encodeURIComponent(row.id)}`
                          }
                          className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full border border-[#E2E5EC] bg-white px-3.5 text-[12.5px] font-medium text-[#18191B]"
                        >
                          <span>Open case</span>
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-[#F0F1F4] bg-[#FAFAFC] p-2.5 text-[12.5px]">
                        <div>
                          <div className="section-kicker mb-1">Page only</div>
                          {renderCheckCell(
                            row.page_only_passed,
                            row.page_only_unsupported_pass
                          )}
                        </div>
                        <div>
                          <div className="section-kicker mb-1">Page + order</div>
                          {renderCheckCell(
                            row.page_and_order_passed,
                            row.page_and_order_unsupported_pass
                          )}
                        </div>
                      </div>

                      <div className="text-[13px]">
                        <span className="text-[#8D939E]">Full trace: </span>
                        <span
                          className={cn(
                            "font-medium",
                            row.observed_status === "ready"
                              ? "text-[#1E7E52]"
                              : "text-[#18191B]"
                          )}
                        >
                          {row.observed_heading}
                        </span>{" "}
                        <span className="font-mono-tabular text-[12px] text-[#9398A3]">
                          ({row.observed_reason})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
