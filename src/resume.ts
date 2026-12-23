import { goalText, nameText, PAYMENT_OPERATIONS, type EventRecord, type GoalOutcome, type Journal, type OperationRecord, type RunRecord, type Status } from "@b-agent/core";

/** States that a finished task never has. After a start of the app they mean that the task was cut off. */
const OPEN: ReadonlySet<Status> = new Set<Status>(["RUNNING", "CHECKING", "NEEDS_LOGIN", "NEEDS_OTP", "NEEDS_CAPTCHA", "NEEDS_DETAILS", "NEEDS_APPROVAL", "NEEDS_PRESS"]);

export interface Interrupted {
  readonly run: RunRecord;
  /** Actions that may have reached the site. They are checked first and never sent again. */
  readonly uncertain: readonly OperationRecord[];
  readonly lastStep: string;
  /** Adding to a cart is not journaled as an action, so only the user can tell if it happened. */
  readonly checkCart: boolean;
}

function describe(events: readonly EventRecord[]): string {
  for (const e of [...events].reverse()) {
    const target = String(e.detail["target"] ?? "");
    switch (e.action) {
      case "fill": return `Filled in “${nameText(target)}”`;
      case "click": return target === "next" ? "Went to the next page" : "Pressed a button on the page";
      case "navigate": return "Opened a page";
      case "details": return "You gave the details";
      case "user_took_over": return "You finished your step";
      case "confirm": return e.detail["approved"] ? "You approved the action" : "You refused the action";
      case "submit": return "Sent the action";
      case "verify": return "Checked the result";
      case "goal": return "Finished one part";
    }
  }
  return "Started the task";
}

/** Ends a task without repeating anything. Uncertain actions stay open for the user to answer in History. */
export async function endRun(j: Journal, runId: string): Promise<void> {
  await keepResults(j, runId);
  await j.voidUnused(runId);
  const run = await j.getRun(runId);
  if (!run) return;
  const all = run.goals.map((g) => run.outcomes[g.goalId]?.status);
  const status: Status = (await j.unresolved({ runId })).length > 0 || all.includes("UNKNOWN") ? "UNKNOWN" : all.every((s) => s === "DONE") ? "DONE" : all.every((s) => s === "DONE" || s === "AT_PAYMENT") ? "AT_PAYMENT" : "NOT_DONE";
  await j.updateRun(runId, { status });
  await j.log(runId, "ended_after_restart", { status });
}

/**
 * The result of an action and the result of its goal are saved one after the
 * other. If the app ended between them, the goal looks open although the site
 * already confirmed it, and the task would do it again.
 */
export async function keepResults(j: Journal, runId: string): Promise<void> {
  const run = await j.getRun(runId);
  if (!run) return;
  const outcomes: Record<string, GoalOutcome> = { ...run.outcomes };
  for (const op of await j.operations(runId)) {
    if (outcomes[op.goalId]) continue;
    if (op.state === "VERIFIED") outcomes[op.goalId] = { status: PAYMENT_OPERATIONS.has(op.operation) ? "AT_PAYMENT" : "DONE", reason: "VERIFIED", evidence: [] };
    if (op.state === "UNKNOWN") outcomes[op.goalId] = { status: "UNKNOWN", reason: "UNKNOWN", evidence: [] };
  }
  await j.updateRun(runId, { outcomes });
}

/** The newest task that was cut off, or null. Older ones are ended, because one page can serve only one task. */
export async function findInterrupted(j: Journal): Promise<Interrupted | null> {
  const [run, ...older] = (await j.listRuns()).filter((r) => OPEN.has(r.status));
  for (const r of older) await endRun(j, r.runId);
  if (!run) return null;
  const uncertain = await j.unresolved({ runId: run.runId });
  return { run, uncertain, lastStep: describe(await j.events(run.runId)), checkCart: run.goals.some((g) => g.operation === "SELECT_ITEM" && !run.outcomes[g.goalId]) };
}

export const interruptedTitle = (i: Interrupted): string => i.run.goals.map(goalText).join(", ");
