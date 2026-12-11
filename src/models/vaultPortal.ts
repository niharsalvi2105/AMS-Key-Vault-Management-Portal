export type Environment = "Dev" | "QA" | "Prod";
export type Operation = "Read" | "Update" | "Create";
export type Division = "CF" | "SC" | "CNO";
export type UserRole = "Division Lead" | "Tower Developer" | "Lead Developer" | "AME Monitor" | "Key Vault Admin" | "Team Manager" | "Solution Architect" | "Product Owner";
export type Team =
  | "CF Developers" | "SC Developers" | "CNO Developers" | "CNO Lead Developers"
  | "CF Division Leads" | "SC Division Leads" | "CNO Division Leads"
  | "AME Monitoring" | "Administrators";
export type RequestStatus = "Pending" | "Approved" | "Rejected" | "Consumed" | "Expired";

export type User = {
  id: string;
  name: string;
  email?: string;
  team: Team;
  role: UserRole;
  division?: Division;
  monitoredBotIds?: string[];
  admin: boolean;
};
export type Bot = { id: string; name: string; division: Division };
export type Secret = {
  id: string;
  name: string;
  environment: Environment;
  scope: string;
  division: Division;
  botIds: string[];
  description: string;
  version: string;
};
export type Policy = {
  id: string;
  team: Team;
  scope: string;
  environments: Environment[];
  operations: Operation[];
  prefix: string;
};
export type AccessRequest = {
  id: string;
  requesterId: string;
  operation: Operation;
  environment: Environment;
  scope: string;
  secretName: string;
  incident: string;
  justification: string;
  submittedAt: string;
  status: RequestStatus;
  eligibleApproverIds: string[];
  approvedBy?: string;
  decisionComment?: string;
  decidedAt?: string;
  claimExpiresAt?: string;
  consumedAt?: string;
  resultVersion?: string;
};
export type AuditEvent = {
  id: string;
  time: string;
  actorId: string;
  requestId?: string;
  action: string;
  environment: Environment | "All";
  secretName: string;
  outcome: string;
  detail: string;
};
export type PortalState = {
  users: User[];
  bots: Bot[];
  secrets: Secret[];
  policies: Policy[];
  requests: AccessRequest[];
  audit: AuditEvent[];
};
