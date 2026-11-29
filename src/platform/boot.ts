import { loadCaps, type ClaudeRuntime } from "./runtime";
import { createPlatform, type Platform } from "./platform";

export type RuntimeKind = "claude" | "shim" | "none";

/** Inside Claude: the real runtime. On localhost dev: the shim. Else: nothing. */
export async function boot(): Promise<{ platform: Platform | null; kind: RuntimeKind }> {
  const w = globalThis as { claude?: ClaudeRuntime };
  if (w.claude?.use) return { platform: createPlatform(await loadCaps(w.claude)), kind: "claude" };
  if (import.meta.env.DEV) {
    const { createShim } = await import("./shim/index");
    return { platform: createPlatform(await loadCaps(createShim())), kind: "shim" };
  }
  return { platform: null, kind: "none" };
}
