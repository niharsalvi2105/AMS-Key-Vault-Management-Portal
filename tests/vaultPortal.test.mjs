import assert from "node:assert/strict";
import test from "node:test";

const [{ createVaultPortalDemo }, portal] = await Promise.all([
  import("../src/data/vaultPortalDemo.ts"),
  import("../src/services/vaultPortalService.ts"),
]);
const persistence = await import("../src/services/vaultPortalPersistence.ts");

test("team users only see secret references covered by an active grant", () => {
  const state = createVaultPortalDemo();
  const readerSecrets = portal.getAccessibleSecrets(state, "team-reader");
  const adminSecrets = portal.getAccessibleSecrets(state, "team-admin");

  assert.deepEqual(readerSecrets.map((secret) => secret.id).sort(), ["secret-cache-connection", "secret-db-primary"]);
  assert.equal(adminSecrets.length, state.secrets.length);
});

test("demo fetch records access metadata without placing a secret value in portal state", () => {
  const state = createVaultPortalDemo();
  const result = portal.recordDemoFetch(state, "team-reader", "secret-db-primary");

  assert.equal(result.error, undefined);
  assert.ok(result.state.activity[0].details.includes("no live vault value"));
  assert.ok(result.state.grants.find((grant) => grant.id === "grant-reader-db").lastFetchedAt);
  assert.equal(JSON.stringify(result.state).includes("secretValue"), false);

  const denied = portal.recordDemoFetch(state, "team-reader", "secret-payments-api");
  assert.match(denied.error, /active team grant/i);
  assert.equal(denied.state, state);
});

test("cross-team read requests need bot-owner and portal-admin approval before a 30-day grant", () => {
  const state = createVaultPortalDemo();
  const now = new Date("2026-12-01T10:00:00.000Z");
  const justification = "The support rotation needs to diagnose the operations bot integration during the scheduled release.";
  const submitted = portal.createReadRequest(state, "team-reader", "bot-internal-ops", justification, now);

  assert.equal(submitted.error, undefined);
  const request = submitted.state.readRequests[0];
  assert.equal(request.status, "Pending");
  assert.equal(request.durationDays, 30);
  assert.equal(portal.getAccessibleSecrets(submitted.state, "team-reader", now).some((secret) => secret.id === request.secretId), false);

  const wrongOwner = portal.decideReadRequest(submitted.state, request.id, "team-owner", "Approved", "Reviewed.", now);
  assert.match(wrongOwner.error, /bot's owner or a portal admin/i);

  const adminApproved = portal.decideReadRequest(submitted.state, request.id, "team-admin", "Approved", "Admin review complete.", now);
  assert.equal(adminApproved.state.readRequests[0].status, "Pending");
  assert.equal(adminApproved.state.grants.some((grant) => grant.approvalRequestId === request.id), false);

  const ownerApproved = portal.decideReadRequest(adminApproved.state, request.id, "team-bot-owner", "Approved", "Bot owner review complete.", now);
  const approvedRequest = ownerApproved.state.readRequests[0];
  const grant = ownerApproved.state.grants.find((item) => item.approvalRequestId === request.id);
  assert.equal(approvedRequest.status, "Approved");
  assert.equal(grant.userId, "team-reader");
  assert.equal(new Date(grant.expiresAt).getTime() - now.getTime(), 30 * 86_400_000);
  assert.ok(portal.getAccessibleSecrets(ownerApproved.state, "team-reader", now).some((secret) => secret.id === request.secretId));
});

test("cross-team read requests reject short justifications and bot owners cannot self-request", () => {
  const state = createVaultPortalDemo();
  const shortReason = portal.createReadRequest(state, "team-reader", "bot-internal-ops", "Need access.");
  assert.match(shortReason.error, /50 characters/i);

  const selfRequest = portal.createReadRequest(
    state,
    "team-bot-owner",
    "bot-internal-ops",
    "The owner must not request access to the credential they own.",
  );
  assert.match(selfRequest.error, /own team's bot credential/i);
});

test("a denied cross-team read request never creates a grant", () => {
  const state = createVaultPortalDemo();
  const submitted = portal.createReadRequest(
    state,
    "team-reader",
    "bot-internal-ops",
    "The support rotation needs temporary access to validate the bot integration.",
  );
  const denied = portal.decideReadRequest(
    submitted.state,
    submitted.state.readRequests[0].id,
    "team-bot-owner",
    "Denied",
    "The request does not meet the bot team's access requirements.",
  );

  assert.equal(denied.state.readRequests[0].status, "Denied");
  assert.equal(denied.state.grants.some((grant) => grant.approvalRequestId === submitted.state.readRequests[0].id), false);
  assert.match(portal.decideReadRequest(denied.state, submitted.state.readRequests[0].id, "team-admin", "Approved", "Admin review.").error, /already been resolved/i);
});

test("saved version-one demo data gains the synthetic bot and read-request fields", () => {
  const legacyState = createVaultPortalDemo();
  delete legacyState.bots;
  delete legacyState.readRequests;
  legacyState.users = legacyState.users.filter((user) => user.id !== "team-bot-owner");
  legacyState.secrets = legacyState.secrets.filter((secret) => secret.id !== "secret-ops-bot-token");

  const previousWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: () => JSON.stringify({ version: 1, state: legacyState }),
    },
  };
  try {
    const migrated = persistence.loadVaultPortalState().state;
    assert.ok(migrated.bots.some((bot) => bot.id === "bot-internal-ops"));
    assert.ok(migrated.users.some((user) => user.id === "team-bot-owner"));
    assert.ok(migrated.secrets.some((secret) => secret.id === "secret-ops-bot-token"));
    assert.deepEqual(migrated.readRequests, []);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("write requests validate justification and only persist metadata", () => {
  const state = createVaultPortalDemo();
  const input = {
    secretId: "secret-payments-api",
    operation: "Update",
    category: "API Key",
    justification: "Rotate the demo API reference after a scheduled team review and validate the dependent application.",
    incidentReference: "CHG-DEMO-2043",
    valueProvided: true,
  };
  const shortReason = portal.createWriteRequest(state, "team-writer", { ...input, justification: "Too short." });
  assert.match(shortReason.error, /50 characters/i);

  const submitted = portal.createWriteRequest(state, "team-writer", input);
  assert.equal(submitted.state.requests[0].status, "Pending");
  assert.equal(submitted.state.requests[0].valueProvided, true);
  assert.equal("value" in submitted.state.requests[0], false);
  assert.ok(submitted.state.activity[0].details.includes("value was discarded"));
});

test("only admins can decide requests and approved demo writes do not change secrets", () => {
  const state = createVaultPortalDemo();
  const request = state.requests.find((item) => item.status === "Pending");
  const beforeSecrets = JSON.stringify(state.secrets);
  const deniedRole = portal.decideWriteRequest(state, request.id, "team-writer", "Approved", "Looks good.");
  assert.match(deniedRole.error, /team admin/i);

  const noComment = portal.decideWriteRequest(state, request.id, "team-admin", "Approved", "");
  assert.match(noComment.error, /comment/i);

  const approved = portal.decideWriteRequest(state, request.id, "team-admin", "Approved", "Approved for the team demo.");
  assert.equal(approved.state.requests.find((item) => item.id === request.id).status, "Approved");
  const completed = portal.markWriteComplete(approved.state, request.id, "team-admin");
  assert.equal(completed.state.requests.find((item) => item.id === request.id).status, "Executed");
  assert.equal(JSON.stringify(completed.state.secrets), beforeSecrets);
});

test("grant creation, renewal and revocation are admin-only and auditable", () => {
  const state = createVaultPortalDemo();
  const denied = portal.createGrant(state, "team-writer", "team-reader", "secret-gateway-cert");
  assert.match(denied.error, /team admin/i);

  const created = portal.createGrant(state, "team-admin", "team-reader", "secret-gateway-cert", 90);
  assert.equal(created.error, undefined);
  const grant = created.state.grants[0];
  assert.equal(portal.createGrant(created.state, "team-admin", "team-reader", "secret-gateway-cert").error.includes("already exists"), true);

  const renewed = portal.updateGrant(created.state, grant.id, "team-admin", "Renew", 180);
  assert.equal(renewed.error, undefined);
  assert.ok(new Date(renewed.state.grants[0].expiresAt) > new Date(grant.expiresAt));

  const revoked = portal.updateGrant(renewed.state, grant.id, "team-admin", "Revoke");
  assert.ok(revoked.state.grants.find((item) => item.id === grant.id).revokedAt);
  assert.ok(revoked.state.activity.some((event) => event.action === "Grant revoked"));
});
