import type {
  PortalActivity,
  PortalRole,
  PortalState,
  ReadDecision,
  ReadRequest,
  SecretCategory,
  SecretGrant,
  WriteOperation,
  WriteRequest,
} from "../models/vaultPortal";

type ActionResult = { state: PortalState; error?: string };
export const READ_GRANT_DURATION_DAYS = 30;

function activity(
  state: PortalState,
  userId: string,
  action: PortalActivity["action"],
  secretId: string,
  result: PortalActivity["result"],
  details: string,
  requestId?: string,
  now = new Date(),
): PortalActivity {
  const sequence = state.activity.reduce((max, event) => Math.max(max, Number(event.id.match(/\d+$/)?.[0] ?? 0)), 0) + 1;
  return {
    id: `ACT-${String(sequence).padStart(3, "0")}`,
    timestamp: now.toISOString(),
    userId,
    action,
    secretId,
    requestId,
    result,
    details,
  };
}

function withActivity(state: PortalState, event: PortalActivity): PortalState {
  return { ...state, activity: [event, ...state.activity] };
}

function activeGrant(state: PortalState, userId: string, secretId: string, now: Date): SecretGrant | undefined {
  return state.grants.find((grant) =>
    grant.userId === userId
    && grant.secretId === secretId
    && !grant.revokedAt
    && new Date(grant.expiresAt).getTime() > now.getTime(),
  );
}

export function getAccessibleSecrets(state: PortalState, userId: string, now = new Date()) {
  const user = state.users.find((item) => item.id === userId);
  if (!user) return [];
  return state.secrets.filter((secret) =>
    user.role === "Admin" || Boolean(activeGrant(state, userId, secret.id, now)),
  );
}

export function recordDemoFetch(
  state: PortalState,
  userId: string,
  secretId: string,
  now = new Date(),
): ActionResult {
  const user = state.users.find((item) => item.id === userId);
  const secret = state.secrets.find((item) => item.id === secretId);
  if (!user || !secret) return { state, error: "Team member or secret reference was not found." };
  if (user.role !== "Admin" && !activeGrant(state, userId, secretId, now)) {
    return { state, error: "An active team grant is required to fetch this reference." };
  }
  const grants = state.grants.map((grant) =>
    grant.userId === userId && grant.secretId === secretId && !grant.revokedAt
      ? { ...grant, lastFetchedAt: now.toISOString() }
      : grant,
  );
  const next = { ...state, grants };
  return {
    state: withActivity(
      next,
      activity(next, userId, "Fetched", secretId, "Success", "Synthetic demo value shown for 30 seconds; no live vault value was retrieved.", undefined, now),
    ),
  };
}

export function createReadRequest(
  state: PortalState,
  userId: string,
  botId: string,
  justification: string,
  now = new Date(),
): ActionResult {
  const user = state.users.find((item) => item.id === userId);
  const bot = state.bots.find((item) => item.id === botId);
  const secret = bot && state.secrets.find((item) => item.id === bot.secretId);
  if (!user || !bot || !secret) return { state, error: "Team member, bot, or bot credential was not found." };
  if (bot.ownerId === userId) return { state, error: "You cannot request access to your own team's bot credential." };
  if (!justification.trim() || justification.trim().length < 50) {
    return { state, error: "Justification must be at least 50 characters." };
  }
  if (activeGrant(state, userId, secret.id, now)) {
    return { state, error: "You already have active read access to this bot credential." };
  }
  if (state.readRequests.some((request) =>
    request.userId === userId && request.botId === botId && request.status === "Pending",
  )) {
    return { state, error: "You already have a pending read request for this bot." };
  }

  const sequence = state.readRequests.reduce((max, request) => Math.max(max, Number(request.id.match(/\d+$/)?.[0] ?? 1000)), 1000) + 1;
  const request: ReadRequest = {
    id: `READ-${sequence}`,
    userId,
    botId,
    secretId: secret.id,
    submittedAt: now.toISOString(),
    justification: justification.trim(),
    durationDays: READ_GRANT_DURATION_DAYS,
    status: "Pending",
  };
  const next = { ...state, readRequests: [request, ...state.readRequests] };
  return {
    state: withActivity(
      next,
      activity(next, userId, "Read requested", secret.id, "Pending", `Read access to ${bot.name} requested for ${READ_GRANT_DURATION_DAYS} days; requires both the bot owner and portal admin.`, request.id, now),
    ),
  };
}

export function decideReadRequest(
  state: PortalState,
  requestId: string,
  approverId: string,
  decision: ReadDecision,
  comment: string,
  now = new Date(),
): ActionResult {
  const approver = state.users.find((item) => item.id === approverId);
  const request = state.readRequests.find((item) => item.id === requestId);
  if (!approver) return { state, error: "Approver was not found." };
  if (!request) return { state, error: "Read request was not found." };
  if (request.status !== "Pending") return { state, error: "This read request has already been resolved." };
  if (!comment.trim()) return { state, error: "A decision comment is required." };
  const bot = state.bots.find((item) => item.id === request.botId);
  if (!bot) return { state, error: "The requested bot was not found." };

  const isAdminApproval = approver.role === "Admin";
  const isOwnerApproval = approver.role === "Bot Owner" && bot.ownerId === approverId;
  if (!isAdminApproval && !isOwnerApproval) {
    return { state, error: "Only this bot's owner or a portal admin can decide the read request." };
  }
  if (request.userId === approverId) return { state, error: "You cannot approve your own read request." };
  if (isAdminApproval && request.adminDecision) return { state, error: "The portal admin has already decided this request." };
  if (isOwnerApproval && request.ownerDecision) return { state, error: "The bot owner has already decided this request." };

  const updatedRequest: ReadRequest = isAdminApproval
    ? {
      ...request,
      adminDecision: decision,
      adminDecidedBy: approverId,
      adminDecidedAt: now.toISOString(),
      adminDecisionComment: comment.trim(),
    }
    : {
      ...request,
      ownerDecision: decision,
      ownerDecidedBy: approverId,
      ownerDecidedAt: now.toISOString(),
      ownerDecisionComment: comment.trim(),
    };
  const status: ReadRequest["status"] = decision === "Denied"
    ? "Denied"
    : updatedRequest.ownerDecision === "Approved" && updatedRequest.adminDecision === "Approved"
      ? "Approved"
      : "Pending";
  const readRequests = state.readRequests.map((item) => item.id === requestId
    ? { ...updatedRequest, status }
    : item,
  );
  const existingGrant = status === "Approved"
    ? activeGrant(state, request.userId, request.secretId, now)
    : undefined;
  let grants = state.grants;
  if (status === "Approved" && !existingGrant) {
    const sequence = state.grants.reduce((max, grant) => Math.max(max, Number(grant.id.match(/\d+$/)?.[0] ?? 0)), 0) + 1;
    const grant: SecretGrant = {
      id: `GRANT-${sequence}`,
      userId: request.userId,
      secretId: request.secretId,
      grantedBy: updatedRequest.adminDecidedBy ?? approverId,
      grantedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + request.durationDays * 86_400_000).toISOString(),
      approvalRequestId: request.id,
    };
    grants = [grant, ...state.grants];
  }
  const next = { ...state, readRequests, grants };
  const approvalLabel = isAdminApproval ? "Portal admin" : "Bot owner";
  const details = decision === "Denied"
    ? `${approvalLabel} denied cross-team read access.`
    : status === "Approved"
      ? existingGrant
        ? "Both approvals received; the existing active read grant was retained."
        : "Both approvals received; a 30-day demo read grant was issued."
      : `${approvalLabel} approved; waiting for the other required approval.`;
  return {
    state: withActivity(
      next,
      activity(next, approverId, decision === "Denied" ? "Read denied" : "Read approved", request.secretId, status === "Denied" ? "Denied" : status === "Approved" ? "Success" : "Pending", details, request.id, now),
    ),
  };
}

export function createWriteRequest(
  state: PortalState,
  userId: string,
  input: {
    secretId: string;
    operation: WriteOperation;
    category: SecretCategory;
    justification: string;
    incidentReference: string;
    valueProvided: boolean;
  },
  now = new Date(),
): ActionResult {
  const user = state.users.find((item) => item.id === userId);
  const secret = state.secrets.find((item) => item.id === input.secretId);
  if (!user || !secret) return { state, error: "Team member or secret reference was not found." };
  if (user.role !== "Writer" && user.role !== "Admin") return { state, error: "Only a Writer or Admin can submit write requests." };
  if (!input.justification.trim() || input.justification.trim().length < 50) {
    return { state, error: "Justification must be at least 50 characters." };
  }
  if (!input.valueProvided) return { state, error: "Enter the value in the form before submitting." };

  const sequence = state.requests.reduce((max, request) => Math.max(max, Number(request.id.match(/\d+$/)?.[0] ?? 0)), 1000) + 1;
  const request: WriteRequest = {
    id: `REQ-${sequence}`,
    userId,
    secretId: input.secretId,
    operation: input.operation,
    category: input.category,
    submittedAt: now.toISOString(),
    status: "Pending",
    justification: input.justification.trim(),
    incidentReference: input.incidentReference.trim() || undefined,
    valueProvided: true,
  };
  const next = { ...state, requests: [request, ...state.requests] };
  return {
    state: withActivity(
      next,
      activity(next, userId, "Write requested", input.secretId, "Pending", "Write request submitted; the entered value was discarded and is not stored.", request.id, now),
    ),
  };
}

export function decideWriteRequest(
  state: PortalState,
  requestId: string,
  adminId: string,
  decision: "Approved" | "Denied",
  comment: string,
  now = new Date(),
): ActionResult {
  const admin = state.users.find((item) => item.id === adminId);
  const request = state.requests.find((item) => item.id === requestId);
  if (!admin || admin.role !== "Admin") return { state, error: "Only a team admin can decide write requests." };
  if (!request) return { state, error: "Write request was not found." };
  if (request.status !== "Pending") return { state, error: "This request has already been resolved." };
  if (!comment.trim()) return { state, error: "A decision comment is required." };
  const status: WriteRequest["status"] = decision === "Approved" ? "Approved" : "Denied";
  const requests: WriteRequest[] = state.requests.map((item) => item.id === requestId
    ? { ...item, status, decidedBy: adminId, decidedAt: now.toISOString(), decisionComment: comment.trim() }
    : item,
  );
  const next = { ...state, requests };
  return {
    state: withActivity(
      next,
      activity(next, adminId, decision === "Approved" ? "Write approved" : "Write denied", request.secretId, decision === "Approved" ? "Success" : "Denied", `Demo request ${decision.toLowerCase()}; no vault value was changed.`, requestId, now),
    ),
  };
}

export function markWriteComplete(state: PortalState, requestId: string, adminId: string, now = new Date()): ActionResult {
  const admin = state.users.find((item) => item.id === adminId);
  const request = state.requests.find((item) => item.id === requestId);
  if (!admin || admin.role !== "Admin") return { state, error: "Only a team admin can mark a write complete." };
  if (!request || request.status !== "Approved") return { state, error: "Only an approved request can be marked complete." };
  const requests = state.requests.map((item) => item.id === requestId ? { ...item, status: "Executed" as const } : item);
  const next = { ...state, requests };
  return {
    state: withActivity(
      next,
      activity(next, adminId, "Write marked complete", request.secretId, "Success", "Demo completion recorded; no secret value was written.", requestId, now),
    ),
  };
}

export function createGrant(
  state: PortalState,
  adminId: string,
  userId: string,
  secretId: string,
  durationDays = 180,
  now = new Date(),
): ActionResult {
  const admin = state.users.find((item) => item.id === adminId);
  const user = state.users.find((item) => item.id === userId);
  const secret = state.secrets.find((item) => item.id === secretId);
  if (!admin || admin.role !== "Admin") return { state, error: "Only a team admin can manage grants." };
  if (!user || !secret) return { state, error: "Team member or secret reference was not found." };
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) {
    return { state, error: "Grant duration must be between 1 and 365 days." };
  }
  if (activeGrant(state, userId, secretId, now)) return { state, error: "An active grant already exists for this member and secret." };
  const sequence = state.grants.reduce((max, grant) => Math.max(max, Number(grant.id.match(/\d+$/)?.[0] ?? 0)), 0) + 1;
  const grant: SecretGrant = {
    id: `GRANT-${sequence}`,
    userId,
    secretId,
    grantedBy: adminId,
    grantedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + durationDays * 86_400_000).toISOString(),
  };
  const next = { ...state, grants: [grant, ...state.grants] };
  return {
    state: withActivity(next, activity(next, adminId, "Grant created", secretId, "Success", `Demo read grant created for ${durationDays} days.`, undefined, now)),
  };
}

export function updateGrant(
  state: PortalState,
  grantId: string,
  adminId: string,
  action: "Renew" | "Revoke",
  durationDays = 180,
  now = new Date(),
): ActionResult {
  const admin = state.users.find((item) => item.id === adminId);
  const grant = state.grants.find((item) => item.id === grantId);
  if (!admin || admin.role !== "Admin") return { state, error: "Only a team admin can manage grants." };
  if (!grant || grant.revokedAt) return { state, error: "Active grant was not found." };
  if (action === "Renew" && (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365)) {
    return { state, error: "Grant duration must be between 1 and 365 days." };
  }
  const grants = state.grants.map((item) => item.id === grantId
    ? action === "Renew"
      ? { ...item, expiresAt: new Date(now.getTime() + durationDays * 86_400_000).toISOString() }
      : { ...item, revokedAt: now.toISOString() }
    : item,
  );
  const next = { ...state, grants };
  return {
    state: withActivity(
      next,
      activity(next, adminId, action === "Renew" ? "Grant renewed" : "Grant revoked", grant.secretId, "Success", action === "Renew" ? `Demo grant renewed for ${durationDays} days.` : "Demo grant revoked.", undefined, now),
    ),
  };
}

export function canManagePortal(role: PortalRole): boolean {
  return role === "Admin";
}
