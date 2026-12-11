import type { Bot, Division, Environment, PortalState, Secret, User } from "../models/vaultPortal";

const environments: Environment[] = ["Dev", "QA", "Prod"];

function makeSecrets(): Secret[] {
  const credentials = [
    { key: "cf-payroll", name: "cf-payroll-api", scope: "CF-Finance", division: "CF" as Division, botId: "bot-cf-payroll", description: "Synthetic payroll integration" },
    { key: "sc-line", name: "sc-line-control", scope: "SC-Factory", division: "SC" as Division, botId: "bot-sc-line", description: "Synthetic factory line integration" },
    { key: "cno-ops", name: "cno-ops-alert", scope: "CNO-Operations", division: "CNO" as Division, botId: "bot-cno-ops", description: "Synthetic CNO operations alert integration" },
    { key: "cf-shared", name: "cf-shared-monitor", scope: "CF-Finance", division: "CF" as Division, botId: "bot-cf-reports", description: "Synthetic reporting monitor credential" },
  ];
  return credentials.flatMap((credential) => environments.map((environment) => ({
    id: `${credential.key}-${environment.toLowerCase()}`,
    name: credential.name,
    environment,
    scope: credential.scope,
    division: credential.division,
    botIds: [credential.botId],
    description: credential.description,
    version: "demo-v1",
  })));
}

export function createVaultPortalDemo(now = new Date()): PortalState {
  const timestamp = now.toISOString();
  const bots: Bot[] = [
    { id: "bot-cf-payroll", name: "CF Payroll Sync", division: "CF" },
    { id: "bot-cf-reports", name: "CF Reporting Monitor", division: "CF" },
    { id: "bot-sc-line", name: "SC Factory Line Monitor", division: "SC" },
    { id: "bot-cno-ops", name: "CNO Operations Watcher", division: "CNO" },
  ];
  const users: User[] = [
    { id: "dev-cf", name: "Ashutosh Gawade", email: "ashutosh.gawade@kone.com", team: "CF Developers", role: "Tower Developer", division: "CF", admin: false },
    { id: "dev-sc-santosh", name: "Santosh M", team: "SC Developers", role: "Tower Developer", division: "SC", admin: false },
    { id: "dev-sc-himanshu", name: "Himanshu Y", team: "SC Developers", role: "Tower Developer", division: "SC", admin: false },
    { id: "dev-cno-bhuvanesh", name: "Bhuvanesh S", team: "CNO Lead Developers", role: "Lead Developer", division: "CNO", admin: false },
    { id: "dev-cno-tanvir", name: "Tanvir Nibir", team: "CNO Developers", role: "Tower Developer", division: "CNO", admin: false },
    { id: "lead-cf", name: "Rohan Kunjir", team: "CF Division Leads", role: "Division Lead", division: "CF", admin: false },
    { id: "lead-sc", name: "Sushmita Talukdar", team: "SC Division Leads", role: "Division Lead", division: "SC", admin: false },
    { id: "lead-cno", name: "Kirthika S", team: "CNO Division Leads", role: "Division Lead", division: "CNO", admin: false },
    { id: "ame-monitor", name: "Nihar Janardan Salvi", email: "niharjanardan.salvi@kone.com", team: "AME Monitoring", role: "AME Monitor", monitoredBotIds: ["bot-cf-reports", "bot-sc-line"], admin: false },
    { id: "kv-admin", name: "Senthilkumar S", team: "Administrators", role: "Key Vault Admin", admin: true },
    { id: "team-manager", name: "Ashwini Agadiramachandra", email: "ashwini.agadiramachandra@kone.com", team: "Administrators", role: "Team Manager", admin: false },
    { id: "product-owner", name: "Gul Ansari", team: "Administrators", role: "Product Owner", admin: false },
  ];
  const secrets = makeSecrets();
  const policies: PortalState["policies"] = [
    { id: "cf-dev", team: "CF Developers", scope: "CF-Finance", environments, operations: ["Read", "Update", "Create"], prefix: "cf-" },
    { id: "sc-dev", team: "SC Developers", scope: "SC-Factory", environments, operations: ["Read", "Update", "Create"], prefix: "sc-" },
    { id: "cno-dev", team: "CNO Developers", scope: "CNO-Operations", environments, operations: ["Read", "Update", "Create"], prefix: "cno-" },
    { id: "cno-lead-dev", team: "CNO Lead Developers", scope: "CNO-Operations", environments, operations: ["Read", "Update", "Create"], prefix: "cno-" },
    { id: "cf-lead", team: "CF Division Leads", scope: "CF-Finance", environments, operations: ["Update", "Create"], prefix: "cf-" },
    { id: "sc-lead", team: "SC Division Leads", scope: "SC-Factory", environments, operations: ["Update", "Create"], prefix: "sc-" },
    { id: "cno-lead", team: "CNO Division Leads", scope: "CNO-Operations", environments, operations: ["Update", "Create"], prefix: "cno-" },
    { id: "ame-cf", team: "AME Monitoring", scope: "CF-Finance", environments, operations: ["Read"], prefix: "cf-" },
    { id: "ame-sc", team: "AME Monitoring", scope: "SC-Factory", environments, operations: ["Read"], prefix: "sc-" },
  ];
  const seededRequest = {
    id: "KVR-1001",
    requesterId: "dev-cf",
    operation: "Update" as const,
    environment: "Dev" as const,
    scope: "CF-Finance",
    secretName: "cf-payroll-api",
    incident: "CHG-DEMO-1001",
    justification: "Rotate the synthetic payroll integration credential for the planned release.",
    submittedAt: timestamp,
    status: "Pending" as const,
    eligibleApproverIds: ["lead-cf", "kv-admin", "team-manager", "product-owner"],
  };
  return {
    users,
    bots,
    secrets,
    policies,
    requests: [seededRequest],
    audit: [{
      id: "audit-1001",
      time: timestamp,
      actorId: "dev-cf",
      requestId: seededRequest.id,
      action: "Request submitted",
      environment: "Dev",
      secretName: "cf-payroll-api",
      outcome: "Pending",
      detail: "Synthetic request routed to the CF lead, Key Vault Admin, Team Manager, and Product Owner; first response wins.",
    }],
  };
}
