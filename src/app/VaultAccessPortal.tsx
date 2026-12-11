import { useEffect, useState, type FormEvent } from "react";
import type { AccessRequest, Division, Environment, Operation, PortalState, Secret, UserRole } from "../models/vaultPortal";
import { createVaultPortalDemo } from "../data/vaultPortalDemo";
import { canViewSecret, claimRequest, decideRequest, effectiveStatus, leadDirectRead, matchingPolicy, REVEAL_WINDOW_MS, setCredentialMapping, setMonitoredBots, setPolicyOperation, submitRequest } from "../services/vaultPortalService";
import { loadVaultPortalState, persistVaultPortalState, resetVaultPortalState } from "../services/vaultPortalPersistence";
import "./vaultPortal.css";

type Page = "Overview" | "New request" | "My requests" | "Approvals" | "Catalog" | "Policies" | "Audit log";
type Result = { state: PortalState; error?: string; request?: AccessRequest };
const environments: Environment[] = ["Dev", "QA", "Prod"];
const operations: Operation[] = ["Read", "Update", "Create"];
const pages: Page[] = ["Overview", "New request", "My requests", "Approvals", "Catalog", "Policies", "Audit log"];
const pageIcons: Record<Page, string> = { Overview: "⌂", "New request": "+", "My requests": "☷", Approvals: "✓", Catalog: "▦", Policies: "⚙", "Audit log": "⌁" };
const date = (value: string) => new Date(value).toLocaleString();
const person = (state: PortalState, id?: string) => state.users.find((user) => user.id === id)?.name ?? "Unknown";
const syntheticValue = (target: Pick<Secret, "environment" | "name">) => `DEMO-ONLY:${target.environment}:${target.name}:NOT-A-REAL-SECRET`;
const approverRoles: UserRole[] = ["Division Lead", "Key Vault Admin", "Team Manager", "Product Owner", "Solution Architect"];

export default function VaultAccessPortal() {
  const [initial] = useState(loadVaultPortalState);
  const [state, setState] = useState(initial.state);
  const [warning, setWarning] = useState(initial.warning ?? "");
  const [signedIn, setSignedIn] = useState(false);
  const [loginPersonaId, setLoginPersonaId] = useState("dev-cf");
  const [passwordResetMode, setPasswordResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetSubmitted, setResetSubmitted] = useState(false);
  const [userId, setUserId] = useState("dev-cf");
  const [mappingSecretId, setMappingSecretId] = useState("cf-payroll-dev");
  const [page, setPage] = useState<Page>("Overview");
  const [now, setNow] = useState(Date.now);
  const [notice, setNotice] = useState("");
  const [environment, setEnvironment] = useState<Environment>("Dev");
  const [operation, setOperation] = useState<Operation>("Read");
  const [scope, setScope] = useState("Support-Monitoring");
  const [secretName, setSecretName] = useState("");
  const [incident, setIncident] = useState("");
  const [justification, setJustification] = useState("");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState<{ target: Pick<Secret, "name" | "environment" | "version">; expiresAt: number; source: string }>();
  const [writeRequest, setWriteRequest] = useState<AccessRequest>();
  const [writeValue, setWriteValue] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [writeError, setWriteError] = useState("");
  const [auditEnvironment, setAuditEnvironment] = useState("All environments");
  const [auditUser, setAuditUser] = useState("All users");
  const [auditSearch, setAuditSearch] = useState("");

  const user = state.users.find((item) => item.id === userId) ?? state.users[0];
  const admin = user.admin;
  const currentTime = new Date(now);
  const requestOperations: Operation[] = user.role === "Division Lead"
    ? ["Update", "Create"]
    : user.role === "AME Monitor" ? ["Read"] : user.role === "Tower Developer" || user.role === "Lead Developer" ? operations : [];
  const selectedOperation = requestOperations.includes(operation) ? operation : requestOperations[0] ?? "Read";
  const availablePolicies = state.policies.filter((policy) => policy.team === user.team && policy.environments.includes(environment) && policy.operations.includes(selectedOperation));
  const availableScopes = [...new Set(availablePolicies.map((policy) => policy.scope))];
  const selectedScope = availableScopes.includes(scope) ? scope : availableScopes[0] ?? "";
  const selectedPolicy = matchingPolicy(state, user.id, selectedScope, environment, selectedOperation);
  const eligibleSecrets = state.secrets.filter((secret) => secret.environment === environment && secret.scope === selectedScope && canViewSecret(state, user.id, secret));
  const selectedName = selectedOperation === "Create" ? secretName : eligibleSecrets.some((secret) => secret.name === secretName) ? secretName : eligibleSecrets[0]?.name ?? "";
  const ownRequests = state.requests.filter((request) => request.requesterId === user.id);
  const pending = state.requests.filter((request) => request.status === "Pending" && request.eligibleApproverIds.includes(user.id));
  const canReview = approverRoles.includes(user.role);
  const mappingSecret = state.secrets.find((secret) => secret.id === mappingSecretId) ?? state.secrets[0];

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const clearSensitiveInputs = () => {
      setReveal(undefined);
      setWriteRequest(undefined);
      setWriteValue("");
      setConfirmation("");
      setWriteError("");
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") clearSensitiveInputs();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", clearSensitiveInputs);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", clearSensitiveInputs);
    };
  }, []);

  useEffect(() => {
    if (!reveal) return;
    const timer = window.setTimeout(() => setReveal(undefined), Math.max(0, reveal.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [reveal]);

  useEffect(() => {
    if (!reveal && !writeRequest) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setReveal(undefined); setWriteRequest(undefined); setWriteValue(""); setConfirmation(""); setWriteError("");
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [reveal, writeRequest]);

  function save(next: PortalState) {
    setState(next);
    try {
      persistVaultPortalState(next);
      setWarning("");
    } catch (error) {
      console.error("Could not save local demo data.", error);
      setWarning("Browser storage is unavailable or full. Changes may not survive a refresh.");
    }
  }

  function apply(result: Result, success: string): boolean {
    if (result.state !== state) save(result.state);
    setNotice(result.error ?? success);
    return !result.error;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = submitRequest(state, user.id, { operation: selectedOperation, environment, scope: selectedScope, secretName: selectedName, incident, justification });
    if (apply(result, "Request submitted for simulated administrator approval.")) {
      setIncident(""); setJustification(""); setSecretName(""); setPage("My requests");
    }
  }

  function decide(requestId: string, decision: "Approved" | "Rejected") {
    const result = decideRequest(state, requestId, user.id, decision, comments[requestId] ?? "");
    if (apply(result, `Request ${decision.toLowerCase()}.`)) setComments((old) => ({ ...old, [requestId]: "" }));
  }

  function claim(request: AccessRequest) {
    const result = claimRequest(state, request.id, user.id);
    if (apply(result, request.operation === "Read" ? "Synthetic value ready." : "Simulated write completed. No real secret was written.") && result.request?.consumedAt && request.operation === "Read") {
      const claimedAt = Date.parse(result.request.consumedAt);
      setNow(claimedAt);
      setReveal({
        target: { name: result.request.secretName, environment: result.request.environment, version: result.request.resultVersion ?? "demo-v1" },
        expiresAt: claimedAt + REVEAL_WINDOW_MS,
        source: "Approved request",
      });
    }
  }

  function instantRead(secret: Secret) {
    const result = leadDirectRead(state, user.id, secret.id);
    if (apply(result, "Synthetic LeadDirectRead complete; no approval request was created.") && result.secret) {
      const readStartedAt = now;
      setReveal({
        target: { name: result.secret.name, environment: result.secret.environment, version: result.secret.version },
        expiresAt: readStartedAt + REVEAL_WINDOW_MS,
        source: "Division Lead Instant Read",
      });
    }
  }

  function submitWrite(event: FormEvent) {
    event.preventDefault();
    if (!writeRequest) return;
    if (!writeValue || writeValue !== confirmation) {
      setWriteError("Enter matching fictional demo values.");
      return;
    }
    claim(writeRequest);
    setWriteValue(""); setConfirmation(""); setWriteError(""); setWriteRequest(undefined);
  }

  function reset() {
    if (!window.confirm("Reset all JIT demo requests, policies, and activity?")) return;
    try {
      resetVaultPortalState();
      save(createVaultPortalDemo());
      setNotice("Fictional demo data reset.");
      setPage("Overview");
      setReveal(undefined);
      setWriteRequest(undefined);
      setWriteValue(""); setConfirmation("");
    } catch (error) {
      console.error("Could not reset local demo data.", error);
      setWarning("The demo could not be reset because browser storage is unavailable.");
    }
  }

  const visibleAudit = state.audit.filter((event) =>
    (auditEnvironment === "All environments" || event.environment === auditEnvironment)
    && (auditUser === "All users" || event.actorId === auditUser)
    && `${event.action} ${event.secretName} ${event.outcome} ${event.detail} ${event.requestId ?? ""}`.toLowerCase().includes(auditSearch.toLowerCase()));
  const revealSeconds = reveal ? Math.max(0, Math.ceil((reveal.expiresAt - now) / 1000)) : 0;

  if (!signedIn) {
    const loginPersona = state.users.find((item) => item.id === loginPersonaId) ?? state.users[0];
    return <div className="entra-login-page">
      <div className="entra-login-card">
        <div className="entra-login-brand">
          <img src="/kone-logo.jpg" alt="KONE" />
          <span>Enterprise Automation</span>
        </div>
        {passwordResetMode ? <div className="entra-reset-panel">
          <button type="button" className="entra-back-button" onClick={() => { setPasswordResetMode(false); setResetSubmitted(false); }}>← Back</button>
          <div className="entra-login-icon" aria-hidden="true">↻</div>
          <h1>Reset demo password</h1>
          <p>This prototype does not send email or reset an account. It demonstrates the Microsoft Entra reset experience.</p>
          {resetSubmitted ? <div className="entra-reset-success" role="status">
            <strong>Demo reset request recorded</strong>
            <span>{resetEmail || "No email entered"} · No real account was changed.</span>
            <button type="button" className="portal-button portal-button-primary" onClick={() => { setPasswordResetMode(false); setResetSubmitted(false); setResetEmail(""); }}>Return to sign-in</button>
          </div> : <form onSubmit={(event) => { event.preventDefault(); setResetSubmitted(true); }}>
            <label className="portal-field"><span>Microsoft work or demo email</span><input type="email" value={resetEmail} onChange={(event) => setResetEmail(event.target.value)} placeholder="name@company.test" required /></label>
            <button type="submit" className="entra-microsoft-button">Submit demo reset request</button>
          </form>}
        </div> : <>
          <div className="entra-login-icon" aria-hidden="true">K</div>
          <h1>Sign in</h1>
          <p>Key Vault JIT Access Portal</p>
          <label className="portal-field entra-persona-field"><span>Demo Microsoft account</span><select value={loginPersonaId} onChange={(event) => setLoginPersonaId(event.target.value)}>
            {state.users.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.email ?? "demo.account@kone.com"} · {item.role}{item.division ? ` · ${item.division}` : ""}</option>)}
          </select></label>
          <div className="entra-account-preview">
            <span>{loginPersona.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span>
            <div><strong>{loginPersona.name}</strong><small>{loginPersona.email ?? "demo.account@kone.com"} · {loginPersona.role}{loginPersona.division ? ` · ${loginPersona.division}` : ""}</small></div>
          </div>
          <button type="button" className="entra-microsoft-button" onClick={() => { setUserId(loginPersonaId); setSignedIn(true); setPage("Overview"); setNotice("Simulated Microsoft Entra sign-in complete."); }}>
            <span className="entra-microsoft-mark" aria-hidden="true">▦</span>
            Sign in with Microsoft
          </button>
          <button type="button" className="entra-reset-link" onClick={() => setPasswordResetMode(true)}>Forgot demo password?</button>
        </>}
        <div className="entra-demo-warning"><strong>DEMO ONLY</strong><span>No real Microsoft sign-in, password, tenant, or credential is used.</span></div>
      </div>
      <div className="entra-login-footer"><span>Privacy & cookies</span><span>Terms</span><span>· · ·</span></div>
    </div>;
  }

  return <div className="portal-shell">
    <aside className="portal-sidebar">
      <div className="portal-brand"><img src="/kone-logo.jpg" alt="KONE" /><div><strong>Key Vault Access Portal</strong><small>JIT access prototype</small></div></div>
      <nav className="portal-navigation" aria-label="Portal navigation">
        <span className="portal-section-label">Workspace</span>
        {pages.filter((item) => (item !== "Approvals" || canReview) && (admin || !["Policies", "Audit log"].includes(item))).map((item) =>
          <button key={item} type="button" aria-label={item} title={item} className={`portal-nav-item${page === item ? " active" : ""}`} onClick={() => { setPage(item); setNotice(""); }}>
            <span aria-hidden="true">{pageIcons[item]}</span><span className="portal-nav-label">{item}</span>
            {item === "Approvals" && pending.length > 0 && <b className="portal-nav-count">{pending.length}</b>}
          </button>)}
      </nav>
      <div className="portal-vault-status"><strong>Local simulation</strong><small>No Azure or Power Platform connection</small></div>
    </aside>
    <div className="portal-workspace">
      <header className="portal-topbar">
        <div className="portal-heading"><strong>Key Vault Access Portal</strong><small>Just-in-time access</small></div>
        <div className="portal-topbar-spacer" />
        <label className="portal-field jit-user-select"><span>Switch demo account</span><select value={user.id} onChange={(event) => {
          setUserId(event.target.value); setLoginPersonaId(event.target.value); setPage("Overview"); setReveal(undefined); setWriteRequest(undefined); setWriteValue(""); setConfirmation(""); setNotice("");
        }}>{state.users.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.email ?? "demo.account@kone.com"} · {item.role}{item.division ? ` · ${item.division}` : ""}</option>)}</select></label>
        <button type="button" className="portal-button" onClick={reset}>Reset demo</button>
        <button type="button" className="portal-button portal-button-danger" onClick={() => { setSignedIn(false); setReveal(undefined); setWriteRequest(undefined); setWriteValue(""); setConfirmation(""); setNotice(""); setPasswordResetMode(false); setResetSubmitted(false); }}>Sign out</button>
      </header>
      <main className="portal-main">
        <div className="portal-demo-notice"><strong>LOCAL PROTOTYPE</strong><span>Fictional data only · role switching is not authentication · never enter real secrets</span></div>
        {warning && <div className="portal-message portal-warning" role="alert">{warning}</div>}
        {notice && <div className="portal-message" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></div>}

        {page === "Overview" && <section>
          <Heading title={`Welcome, ${user.name}`} subtitle={`${user.role}${user.division ? ` · ${user.division} division` : ""} · Simulated just-in-time access`} />
          <div className="portal-stats">
            <Metric label="My pending requests" value={ownRequests.filter((item) => effectiveStatus(item, currentTime) === "Pending").length} />
            <Metric label="Ready to claim" value={ownRequests.filter((item) => effectiveStatus(item, currentTime) === "Approved").length} />
            <Metric label="My completed requests" value={ownRequests.filter((item) => item.status === "Consumed").length} />
          </div>
          <div className="portal-panel jit-panel">
            <h2>{user.role === "Division Lead" ? "Read instantly. Request every write." : user.role === "AME Monitor" ? "Monitor only your assigned bots." : "One request. One approved action."}</h2>
            <p>{user.role === "Division Lead"
              ? `You can instantly read catalog items mapped to ${user.division}; Create and Update still go through the approval pool.`
              : user.role === "AME Monitor"
                ? "Your catalog and read requests are limited to credentials linked to the bots assigned to you. AME cannot create or update credentials."
                : "Submit a scoped request with a ticket and reason. Eligible approvers receive the request; the first valid response decides it. Approved actions can be claimed once within 15 minutes."}</p>
            <p>The prototype records only fictional metadata in this browser. Approval, authorization, encryption, Key Vault operations, and audit protection are not connected to cloud services.</p>
            <div className="portal-form-actions"><button type="button" className="portal-button portal-button-primary" onClick={() => setPage("New request")}>New request</button><button type="button" className="portal-button" onClick={() => setPage("My requests")}>View my requests</button></div>
          </div>
          <div className="portal-panel jit-flow-panel">
            <h2>How the documented flow is represented</h2>
            <div className="jit-flow-steps">
              <div><b>0 · Map</b><span>Admins assign credentials to CF, SC, or CNO and link bots.</span></div>
              <div><b>1 · Request</b><span>Developer or AME submits an allowed action with ticket and reason.</span></div>
              <div><b>2 · Approve</b><span>Four-role pool; requester excluded; first eligible response wins.</span></div>
              <div><b>3 · Execute</b><span>Demo simulates a single claim within the 15-minute window.</span></div>
              <div><b>4 · Wipe & audit</b><span>Synthetic read display clears after 30 seconds; metadata event is logged.</span></div>
            </div>
            {user.role === "Division Lead" && <p className="jit-flow-note">Lead path: own-division Read skips approval and creates a <code>LeadDirectRead</code> audit event. Lead Create/Update never bypass approval.</p>}
            {user.role === "AME Monitor" && <p className="jit-flow-note">AME path: visibility and Read are restricted to your assigned bot links, not broad division membership.</p>}
          </div>
          {pending.length > 0 && canReview && <button type="button" className="portal-approval-banner" onClick={() => setPage("Approvals")}><span>✓</span><div><strong>{pending.length} eligible requests awaiting review</strong><small>Only your eligible first-responder requests appear in the queue.</small></div><b>Open queue →</b></button>}
        </section>}

        {page === "New request" && <section className="portal-write-section">
          <Heading title="New access request" subtitle="Only actions allowed for the selected demo persona can be submitted. No secret value is collected here." />
          <form className="portal-panel portal-write-form" onSubmit={submit}>
            <div className="portal-form-grid">
              <label className="portal-field"><span>Operation</span><select value={selectedOperation} onChange={(event) => { setOperation(event.target.value as Operation); setSecretName(""); }} disabled={!requestOperations.length}>{requestOperations.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label className="portal-field"><span>Environment</span><select value={environment} onChange={(event) => { setEnvironment(event.target.value as Environment); setSecretName(""); }}>{environments.map((item) => <option key={item}>{item}</option>)}</select></label>
            </div>
            <label className="portal-field"><span>Scope group</span><select value={selectedScope} onChange={(event) => { setScope(event.target.value); setSecretName(""); }} disabled={!availableScopes.length}>
              {!availableScopes.length && <option value="">No authorized scopes</option>}{availableScopes.map((item) => <option key={item}>{item}</option>)}
            </select></label>
            {selectedOperation === "Create"
              ? <label className="portal-field"><span>New secret name <small>Required prefix: {selectedPolicy?.prefix ?? "unavailable"}</small></span><input value={secretName} onChange={(event) => setSecretName(event.target.value)} placeholder="e.g. cf-demo-key" maxLength={127} required /></label>
              : <label className="portal-field"><span>Secret catalog</span><select value={selectedName} onChange={(event) => setSecretName(event.target.value)} disabled={!eligibleSecrets.length}>
                {!eligibleSecrets.length && <option value="">No matching secrets</option>}{eligibleSecrets.map((item) => <option key={item.id} value={item.name}>{item.name} · {item.description}</option>)}
              </select></label>}
            <label className="portal-field"><span>Incident / change reference</span><input value={incident} onChange={(event) => setIncident(event.target.value)} placeholder="e.g. INC-DEMO-123" required /></label>
            <label className="portal-field"><span>Business justification</span><textarea rows={4} value={justification} onChange={(event) => setJustification(event.target.value)} required placeholder="Explain why this access is needed." /></label>
            <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="submit" disabled={!selectedPolicy || !selectedName || !requestOperations.length}>Submit request</button><small>{selectedOperation === "Read" ? "The approval action returns synthetic metadata only." : "No secret value is included in this request."}</small></div>
          </form>
        </section>}

        {page === "My requests" && <section>
          <Heading title="My requests" subtitle="Approved requests can be claimed once within 15 minutes." />
          <div className="portal-panel portal-table-wrap"><table className="portal-table"><thead><tr><th>Request</th><th>Target</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>
            {ownRequests.map((request) => {
              const status = effectiveStatus(request, currentTime);
              const seconds = request.claimExpiresAt ? Math.max(0, Math.ceil((Date.parse(request.claimExpiresAt) - now) / 1000)) : 0;
              return <tr key={request.id}><td><strong>{request.id}</strong><small>{request.operation} · {request.incident}</small></td>
                <td>{request.secretName}<small>{request.environment} · {request.scope}</small></td><td>{date(request.submittedAt)}</td>
                <td><span className={`portal-status portal-status-${status.toLowerCase()}`}>{status}</span>
                  {status === "Approved" && <small>{Math.floor(seconds / 60)}m {String(seconds % 60).padStart(2, "0")}s to claim</small>}
                  {status === "Pending" && <small>First response from: {request.eligibleApproverIds.map((id) => state.users.find((item) => item.id === id)?.role ?? "Approver").join(", ")}</small>}
                  {request.resultVersion && <small>Version: {request.resultVersion}</small>}
                  {request.decisionComment && <small>{request.decisionComment}</small>}
                </td><td>{status === "Approved" && <button type="button" className="portal-button portal-button-primary" onClick={() => request.operation === "Read" ? claim(request) : (setWriteError(""), setWriteRequest(request))}>{request.operation === "Read" ? "Fetch secret" : "Provide demo value"}</button>}</td></tr>;
            })}
          </tbody></table>{ownRequests.length === 0 && <Empty text="No requests yet." />}</div>
        </section>}

        {page === "Approvals" && canReview && <section>
          <Heading title="Approvals" subtitle="Four-role pool · requester excluded · first eligible response wins." />
          {pending.length === 0 ? <Empty text="No requests assigned to this demo persona are waiting for a decision." /> : pending.map((request) => <article className="portal-panel portal-approval-card" key={request.id}>
            <div className="portal-approval-person"><div><strong>{person(state, request.requesterId)}</strong><small>{request.id} · {request.operation} · {request.environment}</small></div><b className="portal-category">Pending</b></div>
            <p className="portal-request-title">{request.secretName} · {request.scope}</p>
            <div className="portal-justification">{request.justification}</div>
            <div className="portal-approval-meta">Incident: {request.incident} · Submitted {date(request.submittedAt)}</div>
            <div className="jit-approver-pool"><strong>Eligible responders:</strong> {request.eligibleApproverIds.map((id) => `${person(state, id)} (${state.users.find((item) => item.id === id)?.role ?? "Approver"})`).join(" · ")}</div>
            <label className="portal-field"><span>Decision comment</span><textarea rows={2} value={comments[request.id] ?? ""} onChange={(event) => setComments({ ...comments, [request.id]: event.target.value })} /></label>
            <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="button" onClick={() => decide(request.id, "Approved")}>Approve as first responder</button><button className="portal-button portal-button-danger" type="button" onClick={() => decide(request.id, "Rejected")}>Reject</button></div>
          </article>)}
        </section>}

        {page === "Catalog" && <section>
          <Heading title="Credential catalog" subtitle="Synthetic metadata is manually mapped to a division and bot dependencies. No vault values are shown." />
          <div className="portal-panel portal-table-wrap"><table className="portal-table"><thead><tr><th>Credential</th><th>Environment</th><th>Division / scope</th><th>Linked bots</th><th>Version</th><th>Action</th></tr></thead><tbody>
            {state.secrets.filter((secret) => canViewSecret(state, user.id, secret)).map((secret) =>
              <tr key={secret.id}><td><strong>{secret.name}</strong><small>{secret.description}</small></td><td>{secret.environment}</td><td>{secret.division}<small>{secret.scope}</small></td>
                <td>{secret.botIds.length ? secret.botIds.map((id) => state.bots.find((bot) => bot.id === id)?.name ?? "Unmapped bot").join(", ") : "No bot mapping"}</td>
                <td>{secret.version}</td><td>{user.role === "Division Lead" && <button className="portal-button portal-button-primary" type="button" onClick={() => instantRead(secret)}>⚡ Instant Read</button>}</td></tr>)}
          </tbody></table>{state.secrets.filter((secret) => canViewSecret(state, user.id, secret)).length === 0 && <Empty text="No credentials are mapped to this demo persona." />}</div>
          {admin && mappingSecret && <div className="portal-panel jit-governance-panel">
            <h2>Manual division and bot mapping</h2>
            <p>These controls simulate the governance setup step. They change only local catalog metadata and AME assignments.</p>
            <label className="portal-field"><span>Credential record</span><select value={mappingSecret.id} onChange={(event) => setMappingSecretId(event.target.value)}>
              {state.secrets.map((secret) => <option value={secret.id} key={secret.id}>{secret.name} · {secret.environment} · {secret.division}</option>)}
            </select></label>
            <label className="portal-field"><span>Mapped division</span><select value={mappingSecret.division} onChange={(event) => apply(setCredentialMapping(state, user.id, mappingSecret.id, event.target.value as Division, mappingSecret.botIds), "Credential division mapping updated.")}>
              {(["CF", "SC", "CNO"] as Division[]).map((division) => <option key={division}>{division}</option>)}
            </select></label>
            <fieldset className="jit-mapping-fieldset"><legend>Credential bot dependencies</legend>{state.bots.map((bot) =>
              <label key={bot.id}><input type="checkbox" checked={mappingSecret.botIds.includes(bot.id)} onChange={(event) => {
                const botIds = event.target.checked ? [...mappingSecret.botIds, bot.id] : mappingSecret.botIds.filter((id) => id !== bot.id);
                apply(setCredentialMapping(state, user.id, mappingSecret.id, mappingSecret.division, botIds), "Credential bot mapping updated.");
              }} /> {bot.name} · {bot.division}</label>)}</fieldset>
            <fieldset className="jit-mapping-fieldset"><legend>AME monitored-bot assignment · {person(state, "ame-monitor")}</legend>{state.bots.map((bot) =>
              <label key={bot.id}><input type="checkbox" checked={state.users.find((item) => item.id === "ame-monitor")?.monitoredBotIds?.includes(bot.id) ?? false} onChange={(event) => {
                const currentIds = state.users.find((item) => item.id === "ame-monitor")?.monitoredBotIds ?? [];
                const monitoredBotIds = event.target.checked ? [...currentIds, bot.id] : currentIds.filter((id) => id !== bot.id);
                apply(setMonitoredBots(state, user.id, "ame-monitor", monitoredBotIds), "AME monitored-bot assignment updated.");
              }} /> {bot.name} · {bot.division}</label>)}</fieldset>
          </div>}
          <p className="jit-footnote">Metadata sync is not connected; simulated creates add catalog entries locally.</p>
        </section>}

        {page === "Policies" && admin && <section>
          <Heading title="Access policies" subtitle="Toggle simulated permissions; changes apply to all environments listed for each policy." />
          <div className="portal-panel portal-table-wrap"><table className="portal-table"><thead><tr><th>Team / scope</th><th>Environments</th><th>Prefix</th><th>Allowed operations</th></tr></thead><tbody>
            {state.policies.map((policy) => <tr key={policy.id}><td><strong>{policy.team}</strong><small>{policy.scope}</small></td><td>{policy.environments.join(", ")}</td><td>{policy.prefix}</td><td><div className="jit-policy-options">{operations.map((item) => {
              const fixedRoleRule = (policy.team === "AME Monitoring" && item !== "Read")
                || (policy.team.endsWith("Division Leads") && item === "Read");
              return <label key={item}><input type="checkbox" checked={policy.operations.includes(item)} disabled={fixedRoleRule} onChange={(event) => apply(setPolicyOperation(state, user.id, policy.id, item, event.target.checked), "Demo policy updated.")} /> {item}</label>;
            })}</div></td></tr>)}
          </tbody></table></div>
        </section>}

        {page === "Audit log" && admin && <section>
          <Heading title="Audit log" subtitle="Local simulation only; browser storage is editable and not an immutable audit trail." />
          <div className="portal-filter-row"><select aria-label="Filter environment" value={auditEnvironment} onChange={(event) => setAuditEnvironment(event.target.value)}><option>All environments</option>{environments.map((item) => <option key={item}>{item}</option>)}</select>
            <select aria-label="Filter actor" value={auditUser} onChange={(event) => setAuditUser(event.target.value)}><option>All users</option>{state.users.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>
            <input aria-label="Search audit events" value={auditSearch} onChange={(event) => setAuditSearch(event.target.value)} placeholder="Search events, outcome or secret" /></div>
          <div className="portal-panel portal-table-wrap"><table className="portal-table"><thead><tr><th>Time / actor</th><th>Event</th><th>Target</th><th>Outcome</th></tr></thead><tbody>
            {visibleAudit.map((event) => <tr key={event.id}><td>{date(event.time)}<small>{person(state, event.actorId)}</small></td><td><strong>{event.action}</strong><small>{event.requestId} {event.detail}</small></td><td>{event.secretName}<small>{event.environment}</small></td><td>{event.outcome}</td></tr>)}
          </tbody></table>{visibleAudit.length === 0 && <Empty text="No events match these filters." />}</div>
        </section>}
      </main>
    </div>

    {reveal && revealSeconds > 0 && <div className="portal-reveal-backdrop"><section className="portal-reveal-dialog" role="dialog" aria-modal="true" aria-labelledby="reveal-title">
      <header className="portal-reveal-heading"><div><h2 id="reveal-title">Synthetic value</h2><p>{reveal.target.name} · {reveal.target.environment} · {reveal.target.version}</p></div><button type="button" className="portal-reveal-close" aria-label="Close" onClick={() => setReveal(undefined)}>×</button></header>
      <div className="portal-reveal-content"><div className="portal-reveal-label"><strong>DEMO ONLY</strong><span>Clears in <b>{revealSeconds}</b>s</span></div>
        <div className="portal-reveal-value"><code>{syntheticValue(reveal.target)}</code><button type="button" className="portal-reveal-copy" onClick={async () => {
          if (Date.now() >= reveal.expiresAt) { setReveal(undefined); setNotice("The reveal has expired."); return; }
          try { await navigator.clipboard.writeText(syntheticValue(reveal.target)); setNotice("Synthetic value copied; clipboard history may retain it."); }
          catch (error) { console.error("Clipboard copy failed.", error); setNotice("Clipboard access failed."); }
        }}>Copy</button></div>
        <div className="portal-reveal-progress" role="progressbar" aria-label="Reveal time remaining" aria-valuemin={0} aria-valuemax={30} aria-valuenow={revealSeconds}><span style={{ width: `${revealSeconds / 30 * 100}%` }} /></div>
        <p className="portal-reveal-notice">{reveal.source} · Synthetic placeholder only; no real secret was retrieved. Closing this dialog cannot clear clipboard history.</p></div>
    </section></div>}
    {writeRequest && <div className="portal-reveal-backdrop"><section className="portal-reveal-dialog" role="dialog" aria-modal="true" aria-labelledby="write-title">
      <header className="portal-reveal-heading"><div><h2 id="write-title">Simulate {writeRequest.operation.toLowerCase()}</h2><p>{writeRequest.secretName} · {writeRequest.environment}</p></div><button type="button" className="portal-reveal-close" aria-label="Close" onClick={() => { setWriteRequest(undefined); setWriteValue(""); setConfirmation(""); setWriteError(""); }}>×</button></header>
      <form className="portal-reveal-content jit-modal-form" onSubmit={submitWrite}><p>Use a fictional value only. It is discarded immediately and never stored or sent.</p>
        <label className="portal-field"><span>Demo value</span><input type="password" autoComplete="off" value={writeValue} onChange={(event) => setWriteValue(event.target.value)} required /></label>
        <label className="portal-field"><span>Confirm demo value</span><input type="password" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required /></label>
        {writeError && <p className="portal-inline-error" role="alert">{writeError}</p>}
        <button className="portal-button portal-button-primary" type="submit">Complete simulated {writeRequest.operation.toLowerCase()}</button>
      </form>
    </section></div>}
  </div>;
}

function Heading({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="portal-page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div></div>;
}
function Metric({ label, value }: { label: string; value: number }) {
  return <div className="portal-metric"><span>{label}</span><strong>{value}</strong></div>;
}
function Empty({ text }: { text: string }) {
  return <div className="portal-empty">{text}</div>;
}
