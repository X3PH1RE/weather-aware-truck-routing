import { useCallback, useRef, useState } from "react";
import { analyze } from "./api/client";
import type { AnalyzeRequest, AnalyzeResponse } from "./api/types";

export type AnalysisState =
  | { status: "idle" }
  | { status: "loading"; request: AnalyzeRequest }
  | { status: "error"; request: AnalyzeRequest; error: Error }
  | { status: "success"; request: AnalyzeRequest; data: AnalyzeResponse };

/** Runs one analysis at a time; starting a new one cancels the previous request. */
export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  const run = useCallback((request: AnalyzeRequest) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setState({ status: "loading", request });

    analyze(request, current.signal)
      .then((data) => {
        if (!current.signal.aborted) setState({ status: "success", request, data });
      })
      .catch((error: unknown) => {
        if (current.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setState({ status: "error", request, error: error instanceof Error ? error : new Error(String(error)) });
      });
  }, []);

  const retry = useCallback(() => {
    if (state.status === "error") run(state.request);
  }, [state, run]);

  return { state, run, retry };
}
