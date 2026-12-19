from __future__ import annotations

import os
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .api import router as evidence_router
from .evidence.models import ErrorDetail, StructuredErrorResponse

app = FastAPI(
    title="Podqi Evidence Check API",
    version="0.1.0",
)

_default_origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
_extra_origins = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=[*_default_origins, *_extra_origins],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = exc.errors()
    has_extra_forbidden = any(err.get("type") == "extra_forbidden" for err in errors)
    code = "FORBIDDEN_OVERRIDE" if has_extra_forbidden else "VALIDATION_ERROR"
    if has_extra_forbidden:
        forbidden_keys = [
            ".".join(str(part) for part in err.get("loc", ())[1:])
            for err in errors
            if err.get("type") == "extra_forbidden"
        ]
        message = (
            "Client requests may only submit a proposed draft; "
            f"unsupported or evidence-override fields are rejected ({', '.join(forbidden_keys)})."
        )
    else:
        message = "Malformed verification request payload."

    sanitized_details = [
        {
            "loc": [str(part) for part in err.get("loc", ())],
            "msg": str(err.get("msg", "")),
            "type": str(err.get("type", "")),
        }
        for err in errors
    ]
    body = StructuredErrorResponse(
        error=ErrorDetail(code=code, message=message, details=sanitized_details)
    )
    return JSONResponse(status_code=422, content=body.model_dump())


class HealthResponse(BaseModel):
    status: str
    service: str
    timestamp: str


@app.get("/health", response_model=HealthResponse, tags=["Health"])
async def health_check() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="podqi-backend",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


app.include_router(evidence_router)
