import { after } from "next/server";

/**
 * Runs background work that must outlive the HTTP response (sending a push or SMS right after the transaction commits).
 * On serverless hosting a plain un-awaited promise can be frozen the moment the response is sent, so the work is handed to Next's
 * `after()`, which keeps the invocation alive until it finishes. Outside a request (scripts, tests, cron) it just runs. Never throws.
 */
export function runAfterResponse(label: string, task: () => Promise<unknown>): void {
  const guarded = async () => {
    try { await task(); } catch (err) { console.error(`${label} failed`, err instanceof Error ? err.message : err); }
  };
  try { after(guarded); } catch { void guarded(); }
}
