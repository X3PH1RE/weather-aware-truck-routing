import { ApiError, analyze, suggest } from "./client";
import type { AnalyzeRequest } from "./types";

const request: AnalyzeRequest = {
  origin: { label: "Chicago, IL", lat: 41.88, lng: -87.63 },
  destination: { label: "Denver, CO", lat: 39.74, lng: -104.99 },
  departure: "2026-12-21T13:00:00Z",
  load_lbs: 42000,
  interval_miles: 25,
};

function mockFetch(status: number, body: unknown, asText = false) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (asText) throw new SyntaxError("not json");
      return body;
    },
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("analyze", () => {
  it("posts the request as JSON and returns the body", async () => {
    const fetchMock = mockFetch(200, { routes: [] });

    const result = await analyze(request);

    expect(result).toEqual({ routes: [] });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/routes/analyze");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(request);
  });

  it("declares a JSON content type on a POST but not on a GET, which would force a CORS preflight", async () => {
    const post = mockFetch(200, { routes: [] });
    await analyze(request);
    expect((post.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ "Content-Type": "application/json" });

    const get = mockFetch(200, { results: [] });
    await suggest("chi");
    expect((get.mock.calls[0]![1] as RequestInit).headers).not.toHaveProperty("Content-Type");
  });

  it("surfaces the server's error text in an ApiError", async () => {
    mockFetch(422, { error: "No truck route was found between those places." });

    await expect(analyze(request)).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      message: "No truck route was found between those places.",
    });
  });

  it("turns field validation errors into a readable message and keeps the fields", async () => {
    mockFetch(400, { load_lbs: ["Ensure this value is less than or equal to 80000."] });

    const error = await analyze(request).catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toContain("Ensure this value is less than or equal to 80000.");
    expect(error.fieldErrors).toEqual({ load_lbs: ["Ensure this value is less than or equal to 80000."] });
  });

  it("explains a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(analyze(request)).rejects.toMatchObject({ status: 0 });
    await expect(analyze(request)).rejects.toThrow(/could not reach the server/i);
  });

  it("handles a non-JSON error page", async () => {
    mockFetch(502, null, true);

    await expect(analyze(request)).rejects.toMatchObject({ status: 502 });
  });

  it("rethrows an abort so callers can ignore it", async () => {
    const abort = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));

    await expect(analyze(request)).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("suggest", () => {
  it("returns places and encodes the query", async () => {
    const fetchMock = mockFetch(200, { results: [{ label: "Denver, CO", lat: 39.7, lng: -105 }] });

    const places = await suggest("St. Louis & more");

    expect(places).toEqual([{ label: "Denver, CO", lat: 39.7, lng: -105 }]);
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe("/api/geocode/suggest?q=St.%20Louis%20%26%20more");
  });
});
