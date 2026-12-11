import assert from "node:assert/strict";
import test from "node:test";
import { createVaultPortalDemo } from "../src/data/vaultPortalDemo.ts";
import {
  canViewSecret,
  claimRequest,
  decideRequest,
  effectiveStatus,
  leadDirectRead,
  setCredentialMapping,
  setMonitoredBots,
  setPolicyOperation,
  submitRequest,
  CLAIM_WINDOW_MS,
} from "../src/services/vaultPortalService.ts";
import { loadVaultPortalState, persistVaultPortalState, resetVaultPortalState } from "../src/services/vaultPortalPersistence.ts";

const now = new Date("2026-12-01T10:00:00Z");
const cfRead = {
  operation: "Read",
  environment: "Dev",
  scope: "CF-Finance",
  secretName: "cf-payroll-api",
  incident: "INC-DEMO-1",
  justification: "Investigate the fictional payroll integration alert.",
};
const cfUpdate = { ...cfRead, operation: "Update" };

function request(state, userId, input, approverId, at = now) {
  const submitted = submitRequest(state, userId, input, at);
  assert.equal(submitted.error, undefined);
  assert.ok(submitted.request);
  const decision = decideRequest(submitted.state, submitted.request.id, approverId, "Approved", "Reviewed for the demo.", at);
  assert.equal(decision.error, undefined);
  return decision;
}

test("Division Lead Instant Read is own-division only, creates no request, and logs LeadDirectRead", () => {
  const state = createVaultPortalDemo(now);
  const ownSecret = state.secrets.find((secret) => secret.id === "cf-payroll-dev");
  const crossDivisionSecret = state.secrets.find((secret) => secret.id === "sc-line-dev");
  const result = leadDirectRead(state, "lead-cf", ownSecret.id, now);
  assert.equal(result.error, undefined);
  assert.equal(result.secret.id, ownSecret.id);
  assert.equal(result.state.requests.length, state.requests.length);
  assert.equal(result.state.audit[0].action, "LeadDirectRead");
  assert.match(result.state.audit[0].detail, /no real secret/i);
  assert.match(leadDirectRead(state, "lead-cf", crossDivisionSecret.id, now).error, /own division/i);
  assert.match(leadDirectRead(state, "dev-cf", ownSecret.id, now).error, /Division Lead/i);
});

test("Division Lead writes require an independent eligible approver and a single-use claim", () => {
  const state = createVaultPortalDemo(now);
  const submitted = submitRequest(state, "lead-cf", cfUpdate, now);
  assert.equal(submitted.error, undefined);
  assert.ok(!submitted.request.eligibleApproverIds.includes("lead-cf"));
  for (const id of ["kv-admin", "team-manager", "product-owner"]) assert.ok(submitted.request.eligibleApproverIds.includes(id));
  assert.match(decideRequest(submitted.state, submitted.request.id, "lead-cf", "Approved", "Self-approval", now).error, /eligible/i);
  const approved = decideRequest(submitted.state, submitted.request.id, "team-manager", "Approved", "Approved.", now);
  assert.equal(approved.error, undefined);
  const claimed = claimRequest(approved.state, approved.request.id, "lead-cf", now);
  assert.equal(claimed.request.status, "Consumed");
  assert.match(claimRequest(claimed.state, claimed.request.id, "lead-cf", now).error, /once/i);
});

test("Tower Developer request uses mapped division lead plus the shared approver pool", () => {
  const state = createVaultPortalDemo(now);
  const submitted = submitRequest(state, "dev-cf", cfRead, now);
  assert.equal(submitted.error, undefined);
  for (const id of ["lead-cf", "kv-admin", "team-manager", "product-owner"]) assert.ok(submitted.request.eligibleApproverIds.includes(id));
  assert.ok(!submitted.request.eligibleApproverIds.includes("dev-cf"));
  assert.match(decideRequest(submitted.state, submitted.request.id, "lead-sc", "Approved", "Wrong division.", now).error, /eligible/i);
  const approved = decideRequest(submitted.state, submitted.request.id, "lead-cf", "Approved", "First response.", now);
  assert.equal(approved.error, undefined);
  assert.match(decideRequest(approved.state, submitted.request.id, "kv-admin", "Rejected", "Too late.", now).error, /pending/i);
  const claimed = claimRequest(approved.state, approved.request.id, "dev-cf", now);
  assert.equal(claimed.request.status, "Consumed");
  assert.equal(claimed.request.resultVersion, "demo-v1");
  assert.equal(JSON.stringify(claimed.state).includes("NOT-A-REAL-SECRET"), false);
});

test("AME visibility and requests are limited to linked monitored bots and Read", () => {
  const state = createVaultPortalDemo(now);
  const monitored = state.secrets.find((secret) => secret.id === "sc-line-dev");
  const unmonitored = state.secrets.find((secret) => secret.id === "cf-payroll-dev");
  const crossTowerMonitored = state.secrets.find((secret) => secret.id === "cf-shared-dev");
  assert.equal(canViewSecret(state, "ame-monitor", monitored), true);
  assert.equal(canViewSecret(state, "ame-monitor", crossTowerMonitored), true);
  assert.equal(canViewSecret(state, "ame-monitor", unmonitored), false);
  assert.equal(canViewSecret(state, "dev-cf", state.secrets.find((secret) => secret.id === "sc-line-dev")), false);

  const read = submitRequest(state, "ame-monitor", {
    ...cfRead,
    scope: "SC-Factory",
    secretName: "sc-line-control",
  }, now);
  assert.equal(read.error, undefined);
  assert.ok(read.request.eligibleApproverIds.includes("lead-sc"));
  assert.match(submitRequest(state, "ame-monitor", cfRead, now).error, /authorized division or monitored-bot scope/i);
  assert.match(submitRequest(state, "ame-monitor", { ...cfRead, operation: "Update" }, now).error, /read-only/i);
});

test("Key Vault Admin can demonstrate manual mappings and AME assignment without granting broad division access", () => {
  const state = createVaultPortalDemo(now);
  const secret = state.secrets.find((item) => item.id === "cf-payroll-dev");
  assert.match(setCredentialMapping(state, "dev-cf", secret.id, "SC", ["bot-sc-line"], now).error, /Key Vault Admin/i);
  const mapped = setCredentialMapping(state, "kv-admin", secret.id, "SC", ["bot-sc-line"], now);
  assert.equal(mapped.error, undefined);
  assert.equal(canViewSecret(mapped.state, "dev-cf", mapped.secret), false);
  assert.equal(canViewSecret(mapped.state, "dev-sc-santosh", mapped.secret), true);
  assert.equal(canViewSecret(mapped.state, "ame-monitor", mapped.secret), true);

  const reassigned = setMonitoredBots(mapped.state, "kv-admin", "ame-monitor", ["bot-cno-ops"], now);
  assert.equal(canViewSecret(reassigned.state, "ame-monitor", mapped.secret), false);
  assert.equal(reassigned.state.audit[0].action, "AME bot assignment changed");
});

test("claim expires at the exact 15-minute boundary and rechecks policy", () => {
  const state = createVaultPortalDemo(now);
  const submitted = submitRequest(state, "dev-cf", cfRead, now);
  const approved = decideRequest(submitted.state, submitted.request.id, "lead-cf", "Approved", "Reviewed.", now);
  assert.equal(Date.parse(approved.request.claimExpiresAt) - now.getTime(), CLAIM_WINDOW_MS);
  const boundary = new Date(now.getTime() + CLAIM_WINDOW_MS);
  assert.equal(effectiveStatus(approved.request, new Date(boundary.getTime() - 1)), "Approved");
  assert.equal(effectiveStatus(approved.request, boundary), "Expired");
  const expired = claimRequest(approved.state, approved.request.id, "dev-cf", boundary);
  assert.match(expired.error, /expired/i);
  assert.equal(expired.state.requests.find((item) => item.id === approved.request.id).status, "Expired");

  const another = submitRequest(state, "dev-cf", cfRead, now);
  const revoked = setPolicyOperation(another.state, "kv-admin", "cf-dev", "Read", false, now);
  assert.match(decideRequest(revoked.state, another.request.id, "lead-cf", "Approved", "No longer allowed.", now).error, /no longer authorized/i);
});

test("Create and Update modify only demo metadata, enforce prefixes, and reject self-approval", () => {
  const state = createVaultPortalDemo(now);
  const createInput = { ...cfRead, operation: "Create", secretName: "cf-demo-token" };
  assert.match(submitRequest(state, "dev-cf", { ...createInput, secretName: "other-token" }, now).error, /start with/i);
  assert.match(submitRequest(state, "dev-cf", { ...createInput, secretName: "cf-payroll-api" }, now).error, /already exists/i);
  const submitted = submitRequest(state, "dev-cf", createInput, now);
  assert.equal(submitted.error, undefined);
  assert.match(decideRequest(submitted.state, submitted.request.id, "dev-cf", "Approved", "Self-approval", now).error, /eligible/i);
  const approved = decideRequest(submitted.state, submitted.request.id, "lead-cf", "Approved", "Approved.", now);
  const created = claimRequest(approved.state, approved.request.id, "dev-cf", now);
  assert.equal(created.request.status, "Consumed");
  assert.equal(created.state.secrets.find((secret) => secret.name === "cf-demo-token").division, "CF");
  assert.equal(JSON.stringify(created.state).includes("secretValue"), false);

  const update = request(state, "dev-cf", cfUpdate, "lead-cf");
  const written = claimRequest(update.state, update.request.id, "dev-cf", now);
  assert.notEqual(written.request.resultVersion, "demo-v1");
  assert.equal(written.state.secrets.find((secret) => secret.id === "cf-payroll-dev").version, written.request.resultVersion);
});

test("prototype persists the new role and bot-scoped data separately from older demos", () => {
  const values = new Map([
    ["kone-team-key-vault-portal.demo.v1", "legacy"],
    ["kone-jit-portal.demo.v2", "previous"],
    ["kone-jit-portal.demo.v3", "older-roster"],
    ["kone-jit-portal.demo.v4", "team-roster"],
  ]);
  const oldWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  };
  try {
    const state = createVaultPortalDemo(now);
    persistVaultPortalState(state);
    assert.deepEqual(loadVaultPortalState().state, state);
    assert.ok(values.has("kone-jit-portal.demo.v2"));
    assert.ok(values.has("kone-jit-portal.demo.v3"));
    assert.ok(values.has("kone-jit-portal.demo.v4"));
    resetVaultPortalState();
    assert.equal(values.has("kone-jit-portal.demo.v5"), false);
    assert.equal(loadVaultPortalState().state.requests.length, 1);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
