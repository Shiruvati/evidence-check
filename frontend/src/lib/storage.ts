import type {
  CaseDetailResponse,
  DraftRevisionEntry,
  EvaluationRunResponse,
  StoredDraftEdit,
} from "./types";

const REVISIONS_KEY = "evidence-check:revisions:v1";
const EVALUATIONS_KEY = "evidence-check:evaluations:v1";

interface StoredCaseRevisions {
  fixtureVersion: string;
  edits: StoredDraftEdit[];
}

type StoredRevisionMap = Record<string, StoredCaseRevisions>;

function safeReadMap(): StoredRevisionMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(REVISIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed as StoredRevisionMap;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function safeWriteMap(map: StoredRevisionMap): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(REVISIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function loadStoredEditsForCase(
  caseId: string,
  fixtureVersion: string
): StoredDraftEdit[] {
  const map = safeReadMap();
  const entry = map[caseId];
  if (!entry) return [];
  if (entry.fixtureVersion !== fixtureVersion) {
    // Clear stale revisions when fixture version changes
    delete map[caseId];
    safeWriteMap(map);
    return [];
  }
  return Array.isArray(entry.edits) ? entry.edits : [];
}

export function saveStoredEditsForCase(
  caseId: string,
  fixtureVersion: string,
  edits: StoredDraftEdit[]
): void {
  const map = safeReadMap();
  if (edits.length === 0) {
    delete map[caseId];
  } else {
    map[caseId] = { fixtureVersion, edits };
  }
  safeWriteMap(map);
}

export function clearStoredEditsForCase(caseId: string): void {
  const map = safeReadMap();
  if (caseId in map) {
    delete map[caseId];
    safeWriteMap(map);
  }
}

const evalListeners = new Set<() => void>();
let cachedEvalRaw: string | null = null;
let cachedEvalParsed: EvaluationRunResponse | null = null;

export function subscribeStoredEvaluation(listener: () => void): () => void {
  evalListeners.add(listener);
  return () => {
    evalListeners.delete(listener);
  };
}

export function getStoredEvaluationSnapshot(): EvaluationRunResponse | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(EVALUATIONS_KEY);
    if (raw === cachedEvalRaw) {
      return cachedEvalParsed;
    }
    cachedEvalRaw = raw;
    cachedEvalParsed = raw ? (JSON.parse(raw) as EvaluationRunResponse) : null;
    return cachedEvalParsed;
  } catch {
    return null;
  }
}

export function getServerEvaluationSnapshot(): EvaluationRunResponse | null {
  return null;
}

export function loadStoredEvaluation(): EvaluationRunResponse | null {
  return getStoredEvaluationSnapshot();
}

export function saveStoredEvaluation(data: EvaluationRunResponse): void {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(data);
    window.sessionStorage.setItem(EVALUATIONS_KEY, raw);
    cachedEvalRaw = raw;
    cachedEvalParsed = data;
    for (const listener of evalListeners) {
      listener();
    }
  } catch {
    // Ignore storage errors
  }
}

export function buildCaseExportJson(
  caseDetail: CaseDetailResponse,
  history: DraftRevisionEntry[]
): Record<string, unknown> {
  const current = history[history.length - 1];
  return {
    schema: "evidence-check.case-export.v1",
    synthetic_data: true,
    provenance: {
      note: "Independent prototype using fictional synthetic marketplace, order, and inspection records. Does not represent Podqi systems, real merchants, or submitted enforcement actions.",
      execution_mode: caseDetail.execution_mode,
      fixture_version: caseDetail.fixture_version,
      exported_at: new Date().toISOString(),
    },
    case: {
      id: caseDetail.id,
      title: caseDetail.title,
      item_title: caseDetail.item_title,
    },
    immutable_sources: {
      capture: caseDetail.sources.capture,
      capture_layout: caseDetail.sources.capture_layout,
      order: caseDetail.sources.order,
      inspection: caseDetail.sources.inspection,
      source_references: caseDetail.source_references,
    },
    original_draft: caseDetail.original_draft,
    current_draft: current ? current.draft : caseDetail.original_draft,
    revisions: history.map((entry) => ({
      revision: entry.revision,
      label: entry.label,
      changed_field: entry.field ? `draft.${entry.field}` : null,
      before: entry.before,
      after: entry.after,
      edited_at: entry.editedAt,
      draft: entry.draft,
      result: {
        status: entry.verification.status,
        reason_code: entry.verification.reason_code,
        heading: entry.verification.heading,
        explanation: entry.verification.explanation,
        failing_source_paths: entry.verification.failing_source_paths,
      },
    })),
    current_verification: current
      ? current.verification
      : caseDetail.verification,
  };
}
