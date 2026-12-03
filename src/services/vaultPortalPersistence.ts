import { createVaultPortalDemo } from "../data/vaultPortalDemo.ts";
import type { PortalState } from "../models/vaultPortal";

const storageKey = "kone-team-key-vault-portal.demo.v1";

type PersistedPortalState = Omit<PortalState, "bots" | "readRequests"> & Partial<Pick<PortalState, "bots" | "readRequests">>;

function isPortalState(value: unknown): value is PersistedPortalState {
  if (typeof value !== "object" || value === null) return false;
  const state = value as Partial<PersistedPortalState>;
  return typeof state.teamVault === "string"
    && Array.isArray(state.users)
    && Array.isArray(state.secrets)
    && Array.isArray(state.grants)
    && Array.isArray(state.requests)
    && Array.isArray(state.activity)
    && (state.bots === undefined || Array.isArray(state.bots))
    && (state.readRequests === undefined || Array.isArray(state.readRequests));
}

export function loadVaultPortalState(): { state: PortalState; warning?: string } {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return { state: createVaultPortalDemo() };
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || !("version" in parsed) || parsed.version !== 1 || !("state" in parsed)) {
      return {
        state: createVaultPortalDemo(),
        warning: "Saved team demo data has an unsupported format. Reset demo data to restore the fictional sample.",
      };
    }
    const savedState: unknown = parsed.state;
    if (!isPortalState(savedState)) {
      return {
        state: createVaultPortalDemo(),
        warning: "Saved team demo data has an unsupported format. Reset demo data to restore the fictional sample.",
      };
    }
    const defaults = createVaultPortalDemo();
    return {
      state: {
        ...savedState,
        users: [...savedState.users, ...defaults.users.filter((user) => !savedState.users.some((existing) => existing.id === user.id))],
        secrets: [...savedState.secrets, ...defaults.secrets.filter((secret) => !savedState.secrets.some((existing) => existing.id === secret.id))],
        bots: savedState.bots ?? defaults.bots,
        readRequests: savedState.readRequests ?? [],
      },
    };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DOMException) {
      return {
        state: createVaultPortalDemo(),
        warning: "Saved team demo data could not be read. Fresh fictional data is in use.",
      };
    }
    throw error;
  }
}

export function persistVaultPortalState(state: PortalState): void {
  window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, state }));
}

export function resetVaultPortalState(): void {
  window.localStorage.removeItem(storageKey);
}
