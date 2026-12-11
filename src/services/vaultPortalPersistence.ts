import { createVaultPortalDemo } from "../data/vaultPortalDemo.ts";
import type { PortalState } from "../models/vaultPortal";

const storageKey = "kone-jit-portal.demo.v4";

export function loadVaultPortalState(): { state: PortalState; warning?: string } {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return { state: createVaultPortalDemo() };
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || !("version" in parsed) || parsed.version !== 4 || !("state" in parsed)
      || typeof parsed.state !== "object" || parsed.state === null
      || !("users" in parsed.state) || !Array.isArray(parsed.state.users)
      || !("bots" in parsed.state) || !Array.isArray(parsed.state.bots)
      || !("secrets" in parsed.state) || !Array.isArray(parsed.state.secrets)
      || !("policies" in parsed.state) || !Array.isArray(parsed.state.policies)
      || !("requests" in parsed.state) || !Array.isArray(parsed.state.requests)
      || !("audit" in parsed.state) || !Array.isArray(parsed.state.audit)) {
      return { state: createVaultPortalDemo(), warning: "Saved demo data has an unsupported format. Reset the demo to replace it." };
    }
    return { state: parsed.state as PortalState };
  } catch (error) {
    console.error("Could not load local demo data.", error);
    return { state: createVaultPortalDemo(), warning: "Browser storage could not be read; fictional demo data is in use." };
  }
}

export function persistVaultPortalState(state: PortalState): void {
  window.localStorage.setItem(storageKey, JSON.stringify({ version: 4, state }));
}

export function resetVaultPortalState(): void {
  window.localStorage.removeItem(storageKey);
}
