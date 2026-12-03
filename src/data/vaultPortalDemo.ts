import type { PortalState } from "../models/vaultPortal";

const now = new Date();
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
const ahead = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();

export function createVaultPortalDemo(): PortalState {
  const users: PortalState["users"] = [
    { id: "team-reader", name: "Alex Morgan", email: "alex.morgan@example.test", role: "Reader" },
    { id: "team-writer", name: "Jamie Chen", email: "jamie.chen@example.test", role: "Writer" },
    { id: "team-ops", name: "Robin Patel", email: "robin.patel@example.test", role: "Writer" },
    { id: "team-owner", name: "Casey Lee", email: "casey.lee@example.test", role: "Reader" },
    { id: "team-admin", name: "Taylor Reed", email: "taylor.reed@example.test", role: "Admin" },
    { id: "team-bot-owner", name: "Morgan Diaz", email: "morgan.diaz@example.test", role: "Bot Owner" },
  ];
  const secrets: PortalState["secrets"] = [
    { id: "secret-db-primary", name: "Team PostgreSQL - Primary", reference: "team-postgres-primary", category: "Database", ownerId: "team-owner", expiresAt: ahead(8) },
    { id: "secret-payments-api", name: "Payments API Key (Demo)", reference: "payments-api-demo", category: "API Key", ownerId: "team-writer", expiresAt: ahead(22) },
    { id: "secret-cache-connection", name: "Cache Connection String (Demo)", reference: "cache-connection-demo", category: "Connection String", ownerId: "team-ops", expiresAt: ahead(140) },
    { id: "secret-gateway-cert", name: "Gateway TLS Certificate (Demo)", reference: "gateway-tls-demo", category: "Certificate", ownerId: "team-owner", expiresAt: ahead(21) },
    { id: "secret-portal-oauth", name: "Portal OAuth Client (Demo)", reference: "portal-oauth-demo", category: "OAuth Client", ownerId: "team-admin", expiresAt: ago(5) },
    { id: "secret-ops-bot-token", name: "Internal Operations Bot Token (Demo)", reference: "internal-ops-bot-token-demo", category: "API Key", ownerId: "team-bot-owner", expiresAt: ahead(120), teamName: "Internal Operations" },
  ];
  const bots: PortalState["bots"] = [
    { id: "bot-internal-ops", name: "Internal Operations Bot", teamName: "Internal Operations", ownerId: "team-bot-owner", secretId: "secret-ops-bot-token" },
  ];
  const grants: PortalState["grants"] = [
    { id: "grant-reader-db", userId: "team-reader", secretId: "secret-db-primary", grantedBy: "team-admin", grantedAt: ago(20), expiresAt: ahead(160), lastFetchedAt: ago(2) },
    { id: "grant-reader-cache", userId: "team-reader", secretId: "secret-cache-connection", grantedBy: "team-admin", grantedAt: ago(80), expiresAt: ahead(100), lastFetchedAt: ago(70) },
    { id: "grant-writer-api", userId: "team-writer", secretId: "secret-payments-api", grantedBy: "team-admin", grantedAt: ago(10), expiresAt: ahead(170), lastFetchedAt: ago(8) },
    { id: "grant-ops-db", userId: "team-ops", secretId: "secret-db-primary", grantedBy: "team-admin", grantedAt: ago(64), expiresAt: ahead(116), lastFetchedAt: ago(64) },
    { id: "grant-owner-cert", userId: "team-owner", secretId: "secret-gateway-cert", grantedBy: "team-admin", grantedAt: ago(140), expiresAt: ahead(18), lastFetchedAt: ago(1) },
    { id: "grant-admin-oauth", userId: "team-admin", secretId: "secret-portal-oauth", grantedBy: "team-admin", grantedAt: ago(30), expiresAt: ahead(150), lastFetchedAt: ago(3) },
  ];
  return {
    teamVault: "kv-team-demo-01",
    users,
    secrets,
    bots,
    grants,
    readRequests: [],
    requests: [
      {
        id: "REQ-1042",
        userId: "team-writer",
        secretId: "secret-payments-api",
        operation: "Update",
        category: "API Key",
        submittedAt: ago(1),
        status: "Pending",
        justification: "Rotate the demo API reference after a scheduled team review and validate the dependent application.",
        incidentReference: "CHG-DEMO-2043",
        valueProvided: true,
      },
      {
        id: "REQ-1038",
        userId: "team-ops",
        secretId: "secret-cache-connection",
        operation: "Create",
        category: "Connection String",
        submittedAt: ago(4),
        status: "Approved",
        justification: "Add a separate demo connection reference for the team's new test worker.",
        valueProvided: true,
        decidedBy: "team-admin",
        decidedAt: ago(3),
        decisionComment: "Approved for the team test environment.",
      },
      {
        id: "REQ-1031",
        userId: "team-owner",
        secretId: "secret-gateway-cert",
        operation: "Update",
        category: "Certificate",
        submittedAt: ago(5),
        status: "Executed",
        justification: "Renew the demo certificate reference following the planned gateway maintenance.",
        valueProvided: true,
        decidedBy: "team-admin",
        decidedAt: ago(4),
        decisionComment: "Approved and marked complete in the demo.",
      },
      {
        id: "REQ-1024",
        userId: "team-writer",
        secretId: "secret-portal-oauth",
        operation: "Update",
        category: "OAuth Client",
        submittedAt: ago(8),
        status: "Denied",
        justification: "Update the demo OAuth reference after a team application configuration change.",
        valueProvided: true,
        decidedBy: "team-admin",
        decidedAt: ago(7),
        decisionComment: "Please attach the approved change reference before resubmitting.",
      },
    ],
    activity: [
      { id: "ACT-001", timestamp: ago(0), userId: "team-reader", action: "Fetched", secretId: "secret-db-primary", result: "Success", details: "Synthetic demo value shown for 30 seconds; no live vault value was retrieved." },
      { id: "ACT-002", timestamp: ago(0), userId: "team-writer", action: "Write requested", secretId: "secret-payments-api", requestId: "REQ-1042", result: "Pending", details: "Update request submitted for team admin approval." },
      { id: "ACT-003", timestamp: ago(1), userId: "team-admin", action: "Write approved", secretId: "secret-cache-connection", requestId: "REQ-1038", result: "Success", details: "Demo request approved; no vault value was changed." },
      { id: "ACT-004", timestamp: ago(2), userId: "team-admin", action: "Grant created", secretId: "secret-gateway-cert", result: "Success", details: "Temporary demo access grant created." },
      { id: "ACT-005", timestamp: ago(3), userId: "team-admin", action: "Write denied", secretId: "secret-portal-oauth", requestId: "REQ-1024", result: "Denied", details: "Request needs an approved change reference." },
      { id: "ACT-006", timestamp: ago(4), userId: "team-owner", action: "Fetched", secretId: "secret-gateway-cert", result: "Success", details: "Synthetic demo value shown for 30 seconds; no live vault value was retrieved." },
    ],
  };
}
