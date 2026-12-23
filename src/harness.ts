import type { Planner, SiteAdapter } from "@b-agent/core";

/**
 * What the emulator tests need: a local page over plain HTTP and fixed answers
 * instead of an AI. scripts/build-reader.mjs writes harness.generated.ts. In a
 * store build its value is null, and none of this can be turned on in the app.
 */
export interface Harness { readonly origin: string; planner(): Planner; readonly adapters: readonly SiteAdapter[] }
