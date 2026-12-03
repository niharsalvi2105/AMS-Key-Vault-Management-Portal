export type PortalRole = "Reader" | "Writer" | "Admin" | "Bot Owner";
export type PortalPage = "Home" | "Request a read" | "Request a write" | "My Requests" | "Approvals" | "Manage Grants" | "Activity Log";
export type SecretCategory = "Database" | "API Key" | "Connection String" | "Certificate" | "OAuth Client";
export type WriteOperation = "Create" | "Update";
export type WriteStatus = "Pending" | "Approved" | "Denied" | "Executed";
export type ReadRequestStatus = "Pending" | "Approved" | "Denied";
export type ReadDecision = "Approved" | "Denied";

export type PortalUser = {
  id: string;
  name: string;
  email: string;
  role: PortalRole;
};

export type SecretMetadata = {
  id: string;
  name: string;
  reference: string;
  category: SecretCategory;
  ownerId: string;
  expiresAt: string;
  teamName?: string;
};

export type InternalBot = {
  id: string;
  name: string;
  teamName: string;
  ownerId: string;
  secretId: string;
};

export type SecretGrant = {
  id: string;
  userId: string;
  secretId: string;
  grantedBy: string;
  grantedAt: string;
  expiresAt: string;
  lastFetchedAt?: string;
  revokedAt?: string;
  approvalRequestId?: string;
};

export type ReadRequest = {
  id: string;
  userId: string;
  botId: string;
  secretId: string;
  submittedAt: string;
  justification: string;
  durationDays: number;
  status: ReadRequestStatus;
  ownerDecision?: ReadDecision;
  ownerDecidedBy?: string;
  ownerDecidedAt?: string;
  ownerDecisionComment?: string;
  adminDecision?: ReadDecision;
  adminDecidedBy?: string;
  adminDecidedAt?: string;
  adminDecisionComment?: string;
};

export type WriteRequest = {
  id: string;
  userId: string;
  secretId: string;
  operation: WriteOperation;
  category: SecretCategory;
  submittedAt: string;
  status: WriteStatus;
  justification: string;
  incidentReference?: string;
  valueProvided: boolean;
  decidedBy?: string;
  decidedAt?: string;
  decisionComment?: string;
};

export type PortalActivity = {
  id: string;
  timestamp: string;
  userId: string;
  action: "Fetched" | "Read requested" | "Read approved" | "Read denied" | "Write requested" | "Write approved" | "Write denied" | "Write marked complete" | "Grant created" | "Grant renewed" | "Grant revoked";
  secretId: string;
  requestId?: string;
  result: "Success" | "Pending" | "Denied";
  details: string;
};

export type PortalState = {
  teamVault: string;
  users: PortalUser[];
  secrets: SecretMetadata[];
  bots: InternalBot[];
  grants: SecretGrant[];
  readRequests: ReadRequest[];
  requests: WriteRequest[];
  activity: PortalActivity[];
};
