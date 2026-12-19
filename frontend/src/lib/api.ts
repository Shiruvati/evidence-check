import type {
  CaseDetailResponse,
  CaseListResponse,
  DraftComplaint,
  EvaluationRunResponse,
  VerifyDraftResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function parseJsonOrError<T>(response: Response): Promise<T> {
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errObj =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      parsed.error &&
      typeof parsed.error === "object"
        ? (parsed.error as { code?: string; message?: string })
        : null;
    throw new ApiError(
      response.status,
      errObj?.code || `HTTP_${response.status}`,
      errObj?.message ||
        (response.status === 503
          ? "Unable to reach the Evidence Check backend service."
          : `Request failed with status ${response.status}.`)
    );
  }

  if (parsed === null) {
    throw new ApiError(
      502,
      "INVALID_RESPONSE",
      "The API returned an empty or invalid JSON response."
    );
  }

  return parsed as T;
}

async function fetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<T> {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
    });
    return await parseJsonOrError<T>(response);
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      503,
      "NETWORK_ERROR",
      "Unable to reach the Evidence Check API. Check that the backend service is running."
    );
  }
}

export async function fetchCaseList(
  signal?: AbortSignal
): Promise<CaseListResponse> {
  return fetchJson<CaseListResponse>("/api/cases", { signal });
}

export async function fetchCaseDetail(
  caseId: string,
  signal?: AbortSignal
): Promise<CaseDetailResponse> {
  return fetchJson<CaseDetailResponse>(
    `/api/cases/${encodeURIComponent(caseId)}`,
    { signal }
  );
}

export async function verifyCaseDraft(
  caseId: string,
  draft: DraftComplaint,
  signal?: AbortSignal
): Promise<VerifyDraftResponse> {
  return fetchJson<VerifyDraftResponse>(
    `/api/cases/${encodeURIComponent(caseId)}/verify`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft }),
      signal,
    }
  );
}

export async function runEvaluationsSuite(
  signal?: AbortSignal
): Promise<EvaluationRunResponse> {
  return fetchJson<EvaluationRunResponse>("/api/evaluations/run", {
    method: "POST",
    signal,
  });
}
