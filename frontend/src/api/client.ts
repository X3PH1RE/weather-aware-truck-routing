import type { AnalyzeRequest, AnalyzeResponse, Place } from "./types";

const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(status: number, message: string, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function collectMessages(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(collectMessages);
  if (value && typeof value === "object") return Object.values(value).flatMap(collectMessages);
  return [];
}

function toApiError(status: number, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    if (typeof record.error === "string") return new ApiError(status, record.error);
    if (typeof record.detail === "string") return new ApiError(status, record.detail);

    const fieldErrors: Record<string, string[]> = {};
    for (const [field, value] of Object.entries(record)) {
      const messages = collectMessages(value);
      if (messages.length > 0) fieldErrors[field] = messages;
    }
    const all = Object.values(fieldErrors).flat();
    if (all.length > 0) return new ApiError(status, `Check the form. ${all.join(" ")}`, fieldErrors);
  }
  return new ApiError(status, `Something went wrong (status ${status}). Please try again.`);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      // Only requests with a body declare a content type; on a GET it would force a CORS preflight.
      headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Could not reach the server. Check your connection and try again.");
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) throw toApiError(response.status, body);
  return body as T;
}

export function analyze(req: AnalyzeRequest, signal?: AbortSignal): Promise<AnalyzeResponse> {
  return request<AnalyzeResponse>("/api/routes/analyze", {
    method: "POST",
    body: JSON.stringify(req),
    signal,
  });
}

export async function suggest(query: string, signal?: AbortSignal): Promise<Place[]> {
  const data = await request<{ results: Place[] }>(
    `/api/geocode/suggest?q=${encodeURIComponent(query)}`,
    { signal },
  );
  return data.results;
}
