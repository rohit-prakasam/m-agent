/** The page changed before its answer arrived, or no answer came in time. The script may have run. */
export const LOST: ReadonlySet<string> = new Set(["PAGE_LEFT", "NO_ANSWER"]);
export const codeOf = (e: unknown): string => (e as { code?: string } | null)?.code ?? "";

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Runs one script in the page. Android drops the answer if the page changes
 * while the script runs, so every call has an end. `waitMs` is how long to wait
 * for a page that is loading. Only scripts that change nothing may use `again`.
 */
export async function pageCall<T>(run: () => Promise<string | null>, o: { waitMs: number; again: boolean; answerMs?: number }): Promise<T> {
  const until = Date.now() + o.waitMs;
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_ok, no) => { timer = setTimeout(() => no(Object.assign(new Error("No answer from the page"), { code: "NO_ANSWER" })), o.answerMs ?? 10_000); });
      const raw = await Promise.race([run(), late]);
      let v: unknown = raw === null || raw === "undefined" ? null : JSON.parse(raw);
      if (typeof v === "string") { try { v = JSON.parse(v); } catch { /* already the value */ } }
      return v as T;
    } catch (e) {
      const code = codeOf(e);
      if (!(code === "NOT_READY" || (o.again && LOST.has(code))) || Date.now() > until) throw e;
      await wait(200);
    } finally { clearTimeout(timer); }
  }
}
