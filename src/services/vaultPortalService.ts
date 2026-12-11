import type { AccessRequest, AuditEvent, Division, Environment, Operation, Policy, PortalState, RequestStatus, Secret, User } from "../models/vaultPortal";

export const CLAIM_WINDOW_MS = 15 * 60 * 1000;
export const REVEAL_WINDOW_MS = 30 * 1000;
type Result = { state: PortalState; error?: string; request?: AccessRequest; secret?: Secret };

export function effectiveStatus(request: AccessRequest, now = new Date()): RequestStatus {
  if (request.status === "Approved") {
    const expiresAt = request.claimExpiresAt ? Date.parse(request.claimExpiresAt) : NaN;
    if (!Number.isFinite(expiresAt) || now.getTime() >= expiresAt) return "Expired";
  }
  return request.status;
}

export function matchingPolicy(state: PortalState, userId: string, scope: string, environment: Environment, operation: Operation): Policy | undefined {
  const user = state.users.find((item) => item.id === userId);
  return state.policies.find((policy) => user && policy.team === user.team && policy.scope === scope
    && policy.environments.includes(environment) && policy.operations.includes(operation));
}

export function canViewSecret(state: PortalState, userId: string, secret: Secret): boolean {
  const user = state.users.find((item) => item.id === userId);
  if (!user) return false;
  if (user.admin) return true;
  if (user.role === "Team Manager" || user.role === "Solution Architect" || user.role === "Product Owner") return true;
  if (user.role === "AME Monitor") return secret.botIds.some((botId) => user.monitoredBotIds?.includes(botId));
  return (user.role === "Division Lead" || user.role === "Tower Developer" || user.role === "Lead Developer") && user.division === secret.division;
}

function approversFor(state: PortalState, requester: User, secret: Secret): string[] {
  const approverIds = new Set<string>();
  if (requester.role !== "Division Lead") {
    const linkedDivisions = new Set<Division>([
      secret.division,
      ...secret.botIds.flatMap((botId) => {
        const division = state.bots.find((bot) => bot.id === botId)?.division;
        return division ? [division] : [];
      }),
    ]);
    for (const lead of state.users) {
      if (lead.role === "Division Lead" && lead.division && linkedDivisions.has(lead.division)) approverIds.add(lead.id);
    }
  }
  for (const id of ["kv-admin", "team-manager", "product-owner"]) approverIds.add(id);
  approverIds.delete(requester.id);
  return [...approverIds].filter((id) => state.users.some((user) => user.id === id));
}

function log(state: PortalState, actorId: string, request: AccessRequest | undefined, action: string, outcome: string, detail: string, now: Date, secret?: Secret): PortalState {
  const event: AuditEvent = {
    id: crypto.randomUUID(),
    time: now.toISOString(),
    actorId,
    ...(request ? { requestId: request.id } : {}),
    action,
    environment: secret?.environment ?? request?.environment ?? "All",
    secretName: secret?.name ?? request?.secretName ?? "—",
    outcome,
    detail,
  };
  return { ...state, audit: [event, ...state.audit] };
}

export function submitRequest(state: PortalState, userId: string, input: {
  operation: Operation; environment: Environment; scope: string; secretName: string; incident: string; justification: string;
}, now = new Date()): Result {
  const user = state.users.find((item) => item.id === userId);
  if (!user) return { state, error: "Select a valid demo user." };
  if (!["Division Lead", "Tower Developer", "Lead Developer", "AME Monitor"].includes(user.role)) {
    return { state, error: "This demo persona cannot submit credential requests." };
  }
  if (user.role === "Division Lead" && input.operation === "Read") {
    return { state, error: "Division Leads use Instant Read for their own division; reads do not create approval requests." };
  }
  if (user.role === "AME Monitor" && input.operation !== "Read") {
    return { state, error: "AME monitoring is read-only and limited to assigned bots." };
  }
  const policy = matchingPolicy(state, userId, input.scope, input.environment, input.operation);
  if (!policy) return { state, error: "The demo policy does not allow this operation in the selected scope and environment." };
  const secretName = input.secretName.trim();
  if (!input.incident.trim() || !input.justification.trim()) return { state, error: "An incident or change reference and a business justification are required." };
  if (!/^[a-zA-Z0-9-]{1,127}$/.test(secretName)) return { state, error: "Secret names must contain 1–127 letters, digits or hyphens." };
  const existing = state.secrets.find((secret) => secret.environment === input.environment && secret.name.toLowerCase() === secretName.toLowerCase());
  if (input.operation === "Create") {
    if (!user.division) return { state, error: "A division assignment is required to create a credential." };
    if (!secretName.toLowerCase().startsWith(policy.prefix.toLowerCase())) return { state, error: `The secret name must start with ${policy.prefix}.` };
    if (existing) return { state, error: "A secret with that name already exists in this environment." };
  } else if (!existing || existing.scope !== input.scope || !canViewSecret(state, userId, existing)) {
    return { state, error: "Select an existing credential in your authorized division or monitored-bot scope." };
  }
  if (user.role === "Division Lead" && (!existing && user.division !== state.secrets.find((secret) => secret.scope === input.scope)?.division
    || existing && existing.division !== user.division)) {
    return { state, error: "Division Leads can request writes only for credentials mapped to their own division." };
  }
  const division = existing?.division ?? user.division;
  if (!division) return { state, error: "The credential must be mapped to a division before it can be requested." };
  const sequence = state.requests.reduce((max, request) => Math.max(max, Number(request.id.match(/\d+$/)?.[0] ?? 1000)), 1000) + 1;
  const request: AccessRequest = {
    id: `KVR-${sequence}`,
    requesterId: userId,
    operation: input.operation,
    environment: input.environment,
    scope: input.scope,
    secretName,
    incident: input.incident.trim(),
    justification: input.justification.trim(),
    submittedAt: now.toISOString(),
    status: "Pending",
    eligibleApproverIds: approversFor(state, user, existing ?? {
      id: "new-credential",
      name: secretName,
      environment: input.environment,
      scope: input.scope,
      division,
      botIds: [],
      description: "New demo credential",
      version: "pending",
    }),
  };
  const next = { ...state, requests: [request, ...state.requests] };
  return {
    state: log(next, userId, request, "Request submitted", "Pending", "Synthetic request created; no secret value was collected.", now),
    request,
  };
}

export function decideRequest(state: PortalState, requestId: string, userId: string, decision: "Approved" | "Rejected", comment: string, now = new Date()): Result {
  const request = state.requests.find((item) => item.id === requestId);
  if (!request || request.status !== "Pending") return { state, error: "Only pending requests can be reviewed." };
  if (!request.eligibleApproverIds.includes(userId) || request.requesterId === userId) {
    return { state, error: "Only an eligible, different first responder can decide this request." };
  }
  if (!comment.trim()) return { state, error: "A decision comment is required." };
  if (decision === "Approved") {
    if (!matchingPolicy(state, request.requesterId, request.scope, request.environment, request.operation)) {
      return { state, error: "The requester is no longer authorized by the demo policy." };
    }
    const target = state.secrets.find((secret) => secret.environment === request.environment && secret.name.toLowerCase() === request.secretName.toLowerCase());
    if (request.operation === "Create" ? Boolean(target) : !target || target.scope !== request.scope || !canViewSecret(state, request.requesterId, target)) {
      return { state, error: "The credential mapping changed. Review the current catalog and ask the requester to submit again." };
    }
  }
  const updated: AccessRequest = {
    ...request,
    status: decision,
    approvedBy: userId,
    decisionComment: comment.trim(),
    decidedAt: now.toISOString(),
    ...(decision === "Approved" ? { claimExpiresAt: new Date(now.getTime() + CLAIM_WINDOW_MS).toISOString() } : {}),
  };
  const next = { ...state, requests: state.requests.map((item) => item.id === requestId ? updated : item) };
  return { state: log(next, userId, updated, `Request ${decision.toLowerCase()}`, decision, "Simulated first-responder decision.", now), request: updated };
}

export function claimRequest(state: PortalState, requestId: string, userId: string, now = new Date()): Result {
  const request = state.requests.find((item) => item.id === requestId);
  if (!request) return { state, error: "Request not found." };
  if (request.requesterId !== userId) return { state, error: "Only the requester can claim this request." };
  const status = effectiveStatus(request, now);
  if (status === "Expired" && request.status === "Approved") {
    const expired: AccessRequest = { ...request, status: "Expired" };
    const next = { ...state, requests: state.requests.map((item) => item.id === requestId ? expired : item) };
    return { state: log(next, userId, expired, "Claim expired", "Expired", "The claim deadline is missing, invalid, or elapsed.", now), error: "The claim window has expired. Submit a new request." };
  }
  if (status !== "Approved") return { state, error: "Only an unexpired approved request can be claimed once." };
  if (!request.approvedBy || request.approvedBy === request.requesterId || !request.eligibleApproverIds.includes(request.approvedBy)) {
    return { state, error: "This request needs a decision from an eligible, different approver. Submit a new request." };
  }
  if (!matchingPolicy(state, userId, request.scope, request.environment, request.operation)) return { state, error: "The demo policy no longer permits this operation." };
  const existing = state.secrets.find((secret) => secret.environment === request.environment && secret.name.toLowerCase() === request.secretName.toLowerCase());
  if (request.operation === "Create" && existing) return { state, error: "The credential now exists. Submit a new update request." };
  if (request.operation !== "Create" && (!existing || existing.scope !== request.scope || !canViewSecret(state, userId, existing))) {
    return { state, error: "The credential is no longer available in the requested division or bot scope." };
  }
  const policy = matchingPolicy(state, userId, request.scope, request.environment, request.operation);
  if (!policy) return { state, error: "The demo policy no longer permits this operation." };
  if (request.operation === "Create" && !request.secretName.toLowerCase().startsWith(policy.prefix.toLowerCase())) {
    return { state, error: "The current policy no longer allows this credential name." };
  }
  const version = request.operation === "Read" ? existing!.version : `demo-${crypto.randomUUID().slice(0, 8)}`;
  const division = existing?.division ?? state.users.find((user) => user.id === userId)?.division;
  if (!division) return { state, error: "The credential has no mapped division." };
  const secrets = request.operation === "Create"
    ? [...state.secrets, {
      id: crypto.randomUUID(),
      name: request.secretName,
      environment: request.environment,
      scope: request.scope,
      division,
      botIds: [],
      description: "Created in local demo",
      version,
    }]
    : request.operation === "Update" ? state.secrets.map((secret) => secret.id === existing!.id ? { ...secret, version } : secret) : state.secrets;
  const updated: AccessRequest = { ...request, status: "Consumed", consumedAt: now.toISOString(), resultVersion: version };
  const next = { ...state, secrets, requests: state.requests.map((item) => item.id === requestId ? updated : item) };
  return {
    state: log(next, userId, updated, `Credential ${request.operation === "Read" ? "fetched" : request.operation === "Create" ? "created" : "updated"}`, "Succeeded", "Simulated operation; no real secret was accessed or stored.", now),
    request: updated,
  };
}

export function leadDirectRead(state: PortalState, userId: string, secretId: string, now = new Date()): Result {
  const user = state.users.find((item) => item.id === userId);
  const secret = state.secrets.find((item) => item.id === secretId);
  if (!user || user.role !== "Division Lead" || !user.division) return { state, error: "Instant Read is available only to a Division Lead." };
  if (!secret || secret.division !== user.division) return { state, error: "A Division Lead can read only an active credential mapped to their own division." };
  return {
    state: log(state, userId, undefined, "LeadDirectRead", "Succeeded", "Simulated own-division read; no real secret was retrieved.", now, secret),
    secret,
  };
}

export function setCredentialMapping(state: PortalState, userId: string, secretId: string, division: Division, botIds: string[], now = new Date()): Result {
  if (!state.users.find((user) => user.id === userId)?.admin) return { state, error: "Only the demo Key Vault Admin can manage credential mappings." };
  const secret = state.secrets.find((item) => item.id === secretId);
  if (!secret) return { state, error: "Credential not found." };
  if (botIds.some((botId) => !state.bots.some((bot) => bot.id === botId))) return { state, error: "Select only bots in the demo inventory." };
  const scopeByDivision: Record<Division, string> = { CF: "CF-Finance", SC: "SC-Factory", CNO: "CNO-Operations" };
  const updated = { ...secret, division, scope: scopeByDivision[division], botIds: [...new Set(botIds)] };
  const next = { ...state, secrets: state.secrets.map((item) => item.id === secretId ? updated : item) };
  const event: AuditEvent = {
    id: crypto.randomUUID(), time: now.toISOString(), actorId: userId, action: "Credential mapping changed",
    environment: secret.environment, secretName: secret.name, outcome: "Succeeded",
    detail: `Mapped to ${division} / ${updated.scope}; bot dependencies: ${updated.botIds.length ? updated.botIds.join(", ") : "none"}.`,
  };
  return { state: { ...next, audit: [event, ...state.audit] }, secret: updated };
}

export function setMonitoredBots(state: PortalState, userId: string, monitoredUserId: string, botIds: string[], now = new Date()): Result {
  if (!state.users.find((user) => user.id === userId)?.admin) return { state, error: "Only the demo Key Vault Admin can manage bot assignments." };
  const monitoredUser = state.users.find((user) => user.id === monitoredUserId);
  if (!monitoredUser || monitoredUser.role !== "AME Monitor") return { state, error: "Assignments can only be changed for an AME Monitor persona." };
  if (botIds.some((botId) => !state.bots.some((bot) => bot.id === botId))) return { state, error: "Select only bots in the demo inventory." };
  const updatedUser = { ...monitoredUser, monitoredBotIds: [...new Set(botIds)] };
  const next = { ...state, users: state.users.map((user) => user.id === monitoredUserId ? updatedUser : user) };
  const event: AuditEvent = {
    id: crypto.randomUUID(), time: now.toISOString(), actorId: userId, action: "AME bot assignment changed",
    environment: "All", secretName: "—", outcome: "Succeeded",
    detail: `Updated ${monitoredUser.name}'s monitored bot set to ${updatedUser.monitoredBotIds?.length ? updatedUser.monitoredBotIds.join(", ") : "none"}.`,
  };
  return { state: { ...next, audit: [event, ...state.audit] } };
}

export function setPolicyOperation(state: PortalState, userId: string, policyId: string, operation: Operation, enabled: boolean, now = new Date()): Result {
  if (!state.users.find((user) => user.id === userId)?.admin) return { state, error: "Only the demo Key Vault Admin can manage policies." };
  const policy = state.policies.find((item) => item.id === policyId);
  if (!policy) return { state, error: "Policy not found." };
  const operations = enabled ? [...new Set([...policy.operations, operation])] : policy.operations.filter((item) => item !== operation);
  const next = { ...state, policies: state.policies.map((item) => item.id === policyId ? { ...item, operations } : item) };
  const event: AuditEvent = {
    id: crypto.randomUUID(), time: now.toISOString(), actorId: userId, action: "Policy changed",
    environment: "All", secretName: "—", outcome: "Succeeded",
    detail: `${policy.team} / ${policy.scope}: ${operation} ${enabled ? "enabled" : "disabled"} for all configured environments.`,
  };
  return { state: { ...next, audit: [event, ...state.audit] } };
}
