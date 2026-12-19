import { NextRequest, NextResponse } from "next/server";

const ALLOWED_GET_PATTERNS = [
  /^health$/,
  /^cases$/,
  /^cases\/[A-Za-z0-9_-]+$/,
];

const ALLOWED_POST_PATTERNS = [
  /^cases\/[A-Za-z0-9_-]+\/verify$/,
  /^evaluations\/run$/,
];

function getBackendOrigin(): string {
  const configured =
    process.env.EVIDENCE_API_URL ||
    process.env.BACKEND_URL ||
    "http://127.0.0.1:8000";
  return configured.replace(/\/+$/, "");
}

function isAllowed(method: string, joinedPath: string): boolean {
  if (method === "GET") {
    return ALLOWED_GET_PATTERNS.some((re) => re.test(joinedPath));
  }
  if (method === "POST") {
    return ALLOWED_POST_PATTERNS.some((re) => re.test(joinedPath));
  }
  return false;
}

async function forwardRequest(
  request: NextRequest,
  segments: string[]
): Promise<NextResponse> {
  const joinedPath = segments.join("/");
  if (!isAllowed(request.method, joinedPath)) {
    return NextResponse.json(
      {
        error: {
          code: "ROUTE_NOT_ALLOWED",
          message: `Unsupported API path: /api/${joinedPath}`,
        },
      },
      { status: 404 }
    );
  }

  const targetUrl = `${getBackendOrigin()}/api/${joinedPath}${request.nextUrl.search}`;

  try {
    const init: RequestInit = {
      method: request.method,
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    };

    if (request.method === "POST") {
      const rawBody = await request.text();
      init.headers = {
        ...init.headers,
        "Content-Type": request.headers.get("content-type") || "application/json",
      };
      init.body = rawBody;
    }

    const upstream = await fetch(targetUrl, init);
    const text = await upstream.text();
    const contentType =
      upstream.headers.get("content-type") || "application/json";

    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "BACKEND_UNAVAILABLE",
          message:
            "Unable to reach the Evidence Check backend service. Confirm FastAPI is running and try again.",
        },
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardRequest(request, path);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path } = await context.params;
  return forwardRequest(request, path);
}
