from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from .evidence.models import (
    CaseDetailResponse,
    CaseListResponse,
    ErrorDetail,
    EvaluationRunResponse,
    StructuredErrorResponse,
    VerifyDraftRequest,
    VerifyDraftResponse,
)
from .evidence.repository import (
    get_case_detail,
    list_cases,
    run_evaluations,
    verify_case_draft,
)

router = APIRouter(prefix="/api", tags=["Evidence Check"])


def _error_response(status_code: int, code: str, message: str) -> JSONResponse:
    body = StructuredErrorResponse(error=ErrorDetail(code=code, message=message))
    return JSONResponse(status_code=status_code, content=body.model_dump())


@router.get("/health")
async def api_health() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "podqi-evidence-check",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/cases", response_model=CaseListResponse)
async def get_cases() -> CaseListResponse:
    return list_cases()


@router.get(
    "/cases/{case_id}",
    response_model=CaseDetailResponse,
    responses={404: {"model": StructuredErrorResponse}},
)
async def get_case(case_id: str) -> CaseDetailResponse | JSONResponse:
    detail = get_case_detail(case_id)
    if detail is None:
        return _error_response(
            404,
            "CASE_NOT_FOUND",
            f"Case '{case_id}' does not exist in the synthetic fixture suite.",
        )
    return detail


@router.post(
    "/cases/{case_id}/verify",
    response_model=VerifyDraftResponse,
    responses={
        404: {"model": StructuredErrorResponse},
        422: {"model": StructuredErrorResponse},
    },
)
async def verify_case(
    case_id: str, payload: VerifyDraftRequest
) -> VerifyDraftResponse | JSONResponse:
    result = verify_case_draft(case_id, payload.draft)
    if result is None:
        return _error_response(
            404,
            "CASE_NOT_FOUND",
            f"Case '{case_id}' does not exist in the synthetic fixture suite.",
        )
    return result


@router.post("/evaluations/run", response_model=EvaluationRunResponse)
async def run_evaluation_suite() -> EvaluationRunResponse:
    return run_evaluations()
