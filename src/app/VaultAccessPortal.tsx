import { useEffect, useMemo, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import type {
  PortalPage,
  PortalRole,
  PortalState,
  ReadRequestStatus,
  SecretCategory,
  WriteOperation,
  WriteStatus,
} from "../models/vaultPortal";
import { createVaultPortalDemo } from "../data/vaultPortalDemo";
import {
  canManagePortal,
  createGrant,
  createReadRequest,
  createWriteRequest,
  decideReadRequest,
  decideWriteRequest,
  getAccessibleSecrets,
  markWriteComplete,
  recordDemoFetch,
  READ_GRANT_DURATION_DAYS,
  updateGrant,
} from "../services/vaultPortalService";
import { loadVaultPortalState, persistVaultPortalState, resetVaultPortalState } from "../services/vaultPortalPersistence";
import "./vaultPortal.css";

type Toast = { text: string; tone: "success" | "error" };
type SecretReveal = { secretId: string; expiresAt: number };

const navigation: { page: PortalPage; icon: string; roles: PortalRole[]; section: "Workspace" | "Administration" }[] = [
  { page: "Home", icon: "⌂", roles: ["Reader", "Writer", "Admin", "Bot Owner"], section: "Workspace" },
  { page: "Request a read", icon: "↧", roles: ["Reader", "Writer", "Admin", "Bot Owner"], section: "Workspace" },
  { page: "Request a write", icon: "✎", roles: ["Writer", "Admin"], section: "Workspace" },
  { page: "My Requests", icon: "☷", roles: ["Reader", "Writer", "Admin", "Bot Owner"], section: "Workspace" },
  { page: "Approvals", icon: "⊙", roles: ["Admin", "Bot Owner"], section: "Administration" },
  { page: "Manage Grants", icon: "▦", roles: ["Admin"], section: "Administration" },
  { page: "Activity Log", icon: "⌁", roles: ["Admin"], section: "Administration" },
];

const roleUser: Record<PortalRole, string> = {
  Reader: "team-reader",
  Writer: "team-writer",
  Admin: "team-admin",
  "Bot Owner": "team-bot-owner",
};

const formatDate = (value: string) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const formatTime = (value: string) => new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const dayAge = (value: string, now = Date.now()) => Math.floor((now - new Date(value).getTime()) / 86_400_000);
const remainingDays = (value: string, now = Date.now()) => Math.ceil((new Date(value).getTime() - now) / 86_400_000);

function isActive(grant: PortalState["grants"][number], now = Date.now()) {
  return !grant.revokedAt && new Date(grant.expiresAt).getTime() > now;
}

function isStale(grant: PortalState["grants"][number], now = Date.now()) {
  return isActive(grant, now) && dayAge(grant.lastFetchedAt ?? grant.grantedAt, now) >= 60;
}

function getMember(state: PortalState, userId: string) {
  return state.users.find((user) => user.id === userId)?.name ?? "Team member";
}

function getSecret(state: PortalState, secretId: string) {
  return state.secrets.find((secret) => secret.id === secretId);
}

function getBot(state: PortalState, botId: string) {
  return state.bots.find((bot) => bot.id === botId);
}

function getDemoCredential(secretId: string, state: PortalState) {
  const secret = getSecret(state, secretId);
  return `DEMO-ONLY:${secret?.reference ?? secretId}:NOT-A-REAL-CREDENTIAL`;
}

function statusClass(status: WriteStatus | ReadRequestStatus) {
  return `portal-status portal-status-${status.toLowerCase()}`;
}

export default function VaultAccessPortal() {
  const [initial] = useState(loadVaultPortalState);
  const [state, setState] = useState(initial.state);
  const [warning, setWarning] = useState(initial.warning);
  const [storageError, setStorageError] = useState("");
  const [role, setRole] = useState<PortalRole>("Reader");
  const [page, setPage] = useState<PortalPage>("Home");
  const [toast, setToast] = useState<Toast>();
  const [secretReveal, setSecretReveal] = useState<SecretReveal>();
  const [revealSeconds, setRevealSeconds] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [secretSearch, setSecretSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [requestFilter, setRequestFilter] = useState<"All" | WriteStatus>("All");
  const [activityFilter, setActivityFilter] = useState("All events");
  const [activityUser, setActivityUser] = useState("All users");
  const [activitySearch, setActivitySearch] = useState("");
  const [grantView, setGrantView] = useState<"Per-user" | "Per-secret">("Per-user");
  const [grantUser, setGrantUser] = useState("team-reader");
  const [grantSecret, setGrantSecret] = useState("secret-gateway-cert");
  const [grantDuration, setGrantDuration] = useState(180);
  const [writeSecret, setWriteSecret] = useState("secret-payments-api");
  const [writeOperation, setWriteOperation] = useState<WriteOperation>("Update");
  const [writeCategory, setWriteCategory] = useState<SecretCategory>("API Key");
  const [writeValue, setWriteValue] = useState("");
  const [writeJustification, setWriteJustification] = useState("");
  const [writeIncident, setWriteIncident] = useState("");
  const [writeError, setWriteError] = useState("");
  const [readBot, setReadBot] = useState("bot-internal-ops");
  const [readJustification, setReadJustification] = useState("");
  const [readError, setReadError] = useState("");
  const [decisionComments, setDecisionComments] = useState<Record<string, string>>({});
  const [readDecisionComments, setReadDecisionComments] = useState<Record<string, string>>({});

  const userId = roleUser[role];
  const currentUser = state.users.find((user) => user.id === userId) ?? state.users[0];
  const isAdmin = canManagePortal(role);
  const notify = (text: string, tone: Toast["tone"] = "success") => setToast({ text, tone });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!secretReveal) return;
    const updateCountdown = () => {
      const seconds = Math.max(0, Math.ceil((secretReveal.expiresAt - performance.now()) / 1000));
      setRevealSeconds(seconds);
      if (seconds === 0) setSecretReveal(undefined);
    };
    const interval = window.setInterval(updateCountdown, 1000);
    const expiry = window.setTimeout(() => setSecretReveal(undefined), Math.max(0, secretReveal.expiresAt - performance.now()));
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") updateCountdown();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSecretReveal(undefined);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [secretReveal]);
  const updateState = (next: PortalState) => {
    try {
      persistVaultPortalState(next);
      setStorageError("");
    } catch (error) {
      const message = error instanceof DOMException
        ? "Browser storage is unavailable or full. Demo changes may not persist after refresh."
        : "Demo changes could not be saved.";
      console.error(message, error);
      setStorageError(message);
    }
    setState(next);
  };
  const applyAction = (result: { state: PortalState; error?: string }) => {
    if (result.error) {
      notify(result.error, "error");
      return false;
    }
    updateState(result.state);
    return true;
  };
  const accessibleSecrets = useMemo(() => getAccessibleSecrets(state, currentUser.id), [state, currentUser.id]);
  const openGrants = state.grants.filter((grant) => isActive(grant));
  const staleGrants = openGrants.filter((grant) => isStale(grant));
  const expiringGrants = openGrants.filter((grant) => remainingDays(grant.expiresAt) <= 30);
  const pendingRequests = state.requests.filter((request) => request.status === "Pending");
  const pendingReadRequests = state.readRequests.filter((request) => request.status === "Pending");
  const readRequestsToReview = pendingReadRequests.filter((request) => {
    if (role === "Admin") return true;
    return role === "Bot Owner" && getBot(state, request.botId)?.ownerId === currentUser.id;
  });
  const myPendingReadRequests = pendingReadRequests.filter((request) => request.userId === currentUser.id);
  const readBannerCount = role === "Admin" || role === "Bot Owner" ? readRequestsToReview.length : myPendingReadRequests.length;
  const visibleReadRequests = state.readRequests.filter((request) => role === "Admin" || request.userId === currentUser.id);
  const filteredReadRequests = visibleReadRequests.filter((request) => requestFilter === "All" || request.status === requestFilter);
  const pendingApprovalCount = (isAdmin ? pendingRequests.length : 0) + readRequestsToReview.length;
  const fetchesToday = state.activity.filter((event) =>
    event.action === "Fetched" && new Date(event.timestamp).toDateString() === new Date().toDateString(),
  ).length;

  const doFetch = (secretId: string, startedAt: number) => {
    if (!applyAction(recordDemoFetch(state, currentUser.id, secretId))) return;
    setSecretReveal({ secretId, expiresAt: startedAt + 30_000 });
    setRevealSeconds(30);
  };

  const copyDemoCredential = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!secretReveal) return;
    if (event.timeStamp >= secretReveal.expiresAt) {
      setSecretReveal(undefined);
      notify("The 30-second reveal has expired.", "error");
      return;
    }
    try {
      await navigator.clipboard.writeText(getDemoCredential(secretReveal.secretId, state));
      notify("Synthetic demo value copied. It is not a real credential.");
    } catch (error) {
      console.error("Could not copy the synthetic demo value to the clipboard.", error);
      notify("Clipboard access failed. Check this browser's clipboard permission.", "error");
    }
  };

  const submitWrite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createWriteRequest(state, currentUser.id, {
      secretId: writeSecret,
      operation: writeOperation,
      category: writeCategory,
      justification: writeJustification,
      incidentReference: writeIncident,
      valueProvided: Boolean(writeValue),
    });
    if (!applyAction(result)) {
      setWriteError(result.error ?? "");
      return;
    }
    setWriteValue("");
    setWriteJustification("");
    setWriteIncident("");
    setWriteError("");
    setPage("My Requests");
    notify("Write request submitted. The value was discarded and was not stored.");
  };

  const submitRead = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = createReadRequest(state, currentUser.id, readBot, readJustification);
    if (!applyAction(result)) {
      setReadError(result.error ?? "");
      return;
    }
    setReadJustification("");
    setReadError("");
    setPage("My Requests");
    notify("Read request submitted. Both the bot owner and portal admin must approve.");
  };

  const decideRead = (requestId: string, decision: "Approved" | "Denied") => {
    const key = `${requestId}:${role}`;
    const result = decideReadRequest(
      state,
      requestId,
      currentUser.id,
      decision,
      readDecisionComments[key] ?? "",
    );
    if (!applyAction(result)) return;
    setReadDecisionComments((current) => ({ ...current, [key]: "" }));
    const updatedRequest = result.state.readRequests.find((request) => request.id === requestId);
    notify(updatedRequest?.status === "Approved"
      ? "Both approvals received. A 30-day demo read grant is active."
      : decision === "Denied"
        ? "Read request denied."
        : "Approval recorded. The other required approver is still needed.");
  };

  const submitGrant = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (applyAction(createGrant(state, currentUser.id, grantUser, grantSecret, grantDuration))) {
      notify("Demo read grant created.");
    }
  };

  const decide = (requestId: string, decision: "Approved" | "Denied") => {
    const result = decideWriteRequest(
      state,
      requestId,
      currentUser.id,
      decision,
      decisionComments[requestId] ?? "",
    );
    if (applyAction(result)) {
      setDecisionComments((current) => ({ ...current, [requestId]: "" }));
      notify(`Request ${decision.toLowerCase()}. No vault value was changed.`);
    }
  };

  const completeWrite = (requestId: string) => {
    if (applyAction(markWriteComplete(state, requestId, currentUser.id))) {
      notify("Demo completion recorded. No secret value was written.");
    }
  };

  const manageGrant = (grantId: string, action: "Renew" | "Revoke") => {
    if (action === "Revoke" && !window.confirm("Revoke this team demo grant?")) return;
    const result = updateGrant(state, grantId, currentUser.id, action, 180);
    if (applyAction(result)) notify(action === "Renew" ? "Grant renewed for 180 days." : "Grant revoked.");
  };

  const resetDemo = () => {
    if (!window.confirm("Reset this team's fictional portal data to the original sample?")) return;
    resetVaultPortalState();
    const next = createVaultPortalDemo();
    setWarning(undefined);
    setRole("Reader");
    setPage("Home");
    updateState(next);
    notify("Team demo data reset.");
  };

  const pageItems = navigation.filter((item) => item.roles.includes(role));
  const workspaceItems = pageItems.filter((item) => item.section === "Workspace");
  const administrationItems = pageItems.filter((item) => item.section === "Administration");
  const filteredSecrets = accessibleSecrets.filter((secret) =>
    (categoryFilter === "All categories" || secret.category === categoryFilter)
    && `${secret.name} ${secret.reference}`.toLowerCase().includes(secretSearch.toLowerCase()),
  );
  const visibleRequests = state.requests
    .filter((request) => role === "Admin" || request.userId === currentUser.id)
    .filter((request) => requestFilter === "All" || request.status === requestFilter)
    .sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));
  const filteredGrants = state.grants
    .filter((grant) => !grant.revokedAt)
    .filter((grant) => grantView === "Per-user" ? grant.userId === grantUser : grant.secretId === grantSecret)
    .sort((left, right) => left.expiresAt.localeCompare(right.expiresAt));
  const filteredActivity = state.activity
    .filter((event) => activityFilter === "All events" || event.action === activityFilter)
    .filter((event) => activityUser === "All users" || event.userId === activityUser)
    .filter((event) => {
      const secret = getSecret(state, event.secretId);
      return `${secret?.name ?? ""} ${secret?.reference ?? ""} ${event.details}`.toLowerCase().includes(activitySearch.toLowerCase());
    })
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp));

  return (
    <div className={`portal-shell${collapsed ? " portal-shell-collapsed" : ""}`}>
      <aside className="portal-sidebar">
        <div className="portal-brand">
          <img src="/kone-logo.jpg" alt="KONE" />
          <div><strong>Key Vault Access Portal</strong><small>Secrets Management</small></div>
        </div>
        <nav className="portal-navigation" aria-label="Portal navigation">
          <span className="portal-section-label">Workspace</span>
          {workspaceItems.map((item) => (
            <button key={item.page} className={`portal-nav-item${page === item.page ? " active" : ""}`} type="button" onClick={() => { setWriteValue(""); setPage(item.page); }} title={item.page}>
              <span aria-hidden="true">{item.icon}</span>{!collapsed && <span className="portal-nav-label">{item.page}</span>}
            </button>
          ))}
          {administrationItems.length > 0 && <>
            <span className="portal-section-label portal-admin-label">{collapsed ? "A" : "Administration"}</span>
            {administrationItems.map((item) => (
              <button key={item.page} className={`portal-nav-item${page === item.page ? " active" : ""}`} type="button" onClick={() => { setWriteValue(""); setPage(item.page); }} title={item.page}>
                <span aria-hidden="true">{item.icon}</span>{!collapsed && <span className="portal-nav-label">{item.page}</span>}{!collapsed && item.page === "Approvals" && pendingApprovalCount > 0 && <b className="portal-nav-count">{pendingApprovalCount}</b>}
              </button>
            ))}
          </>}
        </nav>
        {!collapsed && <div className="portal-vault-status"><span className="portal-status-dot" /><strong>Demo vault connected</strong><small>{state.teamVault} · simulated only</small></div>}
      </aside>

      <div className="portal-workspace">
        <header className="portal-topbar">
          <button className="portal-menu-button" type="button" aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} onClick={() => setCollapsed((value) => !value)}>{collapsed ? "☰" : "☷"}</button>
          <div className="portal-heading"><strong>Key Vault Access Portal</strong><small>Secrets Management</small></div>
          <div className="portal-topbar-spacer" />
          <span className="portal-role-label">DEMO ROLE</span>
          <div className="portal-role-switch" role="group" aria-label="Simulated demo role">
            {(["Reader", "Writer", "Admin", "Bot Owner"] as const).map((item) => (
              <button key={item} type="button" className={role === item ? "selected" : ""} onClick={() => {
                setRole(item);
                setPage("Home");
                setWriteValue("");
                setSecretReveal(undefined);
                notify(`${item} demo role selected. This is not authorization.`);
              }}>{item}</button>
            ))}
          </div>
          <div className="portal-profile">
            <span>{currentUser.name.split(" ").map((part) => part[0]).join("")}</span>
            <div><strong>{currentUser.name}</strong><small>{currentUser.role}</small></div>
          </div>
        </header>

        <main className="portal-main">
          {warning && <div className="portal-message portal-warning" role="status">{warning}<button type="button" onClick={resetDemo}>Reset demo</button></div>}
          {storageError && <div className="portal-message portal-error" role="alert">{storageError}</div>}
          <div className="portal-demo-notice"><strong>TEAM DEMO</strong><span>Synthetic values only · 30-second reveal · No Azure calls</span></div>
          {page === "Home" && (
            <section>
              <div className="portal-stats">
                <Metric label="Fetches today" value={fetchesToday} />
                <Metric label="Active users" value={new Set(openGrants.map((grant) => grant.userId)).size} />
                <Metric label="Alerts open" value={staleGrants.length + expiringGrants.length} tone="danger" />
              </div>
              {staleGrants.length > 0 && <div className="portal-alert">
                <div className="portal-alert-title"><span>◷</span><strong>Stale grants — not fetched in 60+ days</strong></div>
                {staleGrants.slice(0, 3).map((grant) => <GrantAlert key={grant.id} state={state} grant={grant} admin={isAdmin} onRevoke={() => manageGrant(grant.id, "Revoke")} />)}
              </div>}
              {pendingRequests.length > 0 && <button className="portal-approval-banner" type="button" onClick={() => setPage(isAdmin ? "Approvals" : "My Requests")}>
                <span>✓</span><div><strong>Pending write approvals: {pendingRequests.length}</strong><small>{isAdmin ? "Requests waiting for your decision." : "Your team's write requests are waiting for an admin."}</small></div><b>Open queue →</b>
              </button>}
              {readBannerCount > 0 && <button className="portal-approval-banner" type="button" onClick={() => setPage(role === "Admin" || role === "Bot Owner" ? "Approvals" : "My Requests")}>
                <span>↧</span><div><strong>{role === "Admin" || role === "Bot Owner" ? "Read requests needing your approval" : "Your read requests awaiting approval"}: {readBannerCount}</strong><small>{role === "Admin" || role === "Bot Owner" ? "Both bot owner and portal admin approval are required." : "Cross-team access requires two approvals."}</small></div><b>View requests →</b>
              </button>}
              <div className="portal-panel">
                <div className="portal-panel-heading">
                  <div><h2>Secrets you can access</h2><p>Fetch a synthetic demo value. It is visible for 30 seconds and is not a real credential.</p></div>
                  <div className="portal-inline-filters">
                    <input aria-label="Search secrets" value={secretSearch} onChange={(event) => setSecretSearch(event.target.value)} placeholder="Search secrets" />
                    <select aria-label="Filter by category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                      <option>All categories</option>
                      {Array.from(new Set(state.secrets.map((secret) => secret.category))).map((category) => <option key={category}>{category}</option>)}
                    </select>
                  </div>
                </div>
                <div className="portal-secret-list">
                  {filteredSecrets.map((secret) => {
                    const grant = state.grants.find((item) => item.userId === currentUser.id && item.secretId === secret.id && isActive(item));
                    const days = remainingDays(secret.expiresAt);
                    return <div className="portal-secret-row" key={secret.id}>
                      <span className="portal-secret-icon">⌁</span>
                      <div className="portal-secret-name"><strong>{secret.name}</strong><small>{secret.reference}{secret.teamName ? ` · ${secret.teamName}` : ""}</small></div>
                      <span className="portal-category">{secret.category}</span>
                      <div className="portal-expiry"><small>Expires in</small><span className={days <= 30 ? "urgent" : ""}>{days < 0 ? "Expired" : `${days} days`}</span></div>
                      <div className="portal-expiry"><small>Last fetched</small><span>{grant?.lastFetchedAt ? `${dayAge(grant.lastFetchedAt)}d ago` : "Never"}</span></div>
                      <button className="portal-button portal-button-primary" type="button" disabled={!grant && !isAdmin} onClick={(event) => doFetch(secret.id, event.timeStamp)}>→ Reveal for 30 sec</button>
                    </div>;
                  })}
                  {filteredSecrets.length === 0 && <Empty text="No team secret references match these filters." />}
                </div>
              </div>
              <div className="portal-panel">
                <PanelHeading title="Recent activity" subtitle="Latest events from this team demo" action={<button className="portal-link" type="button" onClick={() => isAdmin ? setPage("Activity Log") : setPage("My Requests")}>View {isAdmin ? "activity log" : "my requests"} →</button>} />
                <ActivityRows state={state} events={state.activity.slice(0, 5)} />
              </div>
            </section>
          )}

          {page === "Request a read" && <section className="portal-write-section">
            <PageHeading title="Request a read" subtitle="Request temporary read access to a credential used by another internal team's bot." />
            <form className="portal-panel portal-write-form" onSubmit={submitRead}>
              <label className="portal-field"><span>Internal bot</span><select value={readBot} onChange={(event) => setReadBot(event.target.value)}>{state.bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name} — {bot.teamName}</option>)}</select></label>
              <p className="portal-read-note">Both the bot owner and this portal's admin must approve. If approved, access expires after {READ_GRANT_DURATION_DAYS} days. Demo workflow only; no live bot or vault is contacted.</p>
              <label className="portal-field"><span>Business justification <small>{readJustification.trim().length} / 50 minimum</small></span><textarea rows={4} value={readJustification} onChange={(event) => setReadJustification(event.target.value)} placeholder="Explain what work requires this bot credential and how you will use access..." /></label>
              {readError && <p className="portal-inline-error" role="alert">{readError}</p>}
              <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="submit" disabled={readJustification.trim().length < 50}>Request {READ_GRANT_DURATION_DAYS}-day read access</button><small>No credential value is included in the request.</small></div>
            </form>
          </section>}

          {page === "Request a write" && <section className="portal-write-section">
            <PageHeading title="Request a write" subtitle="Writes require approval from the team admin. The entered value is not saved or sent in this demo." />
            <form className="portal-panel portal-write-form" onSubmit={submitWrite}>
              <label className="portal-field"><span>Secret</span><select value={writeSecret} onChange={(event) => {
                setWriteSecret(event.target.value);
                const secret = getSecret(state, event.target.value);
                if (secret) setWriteCategory(secret.category);
              }}>{state.secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name}</option>)}</select></label>
              <div className="portal-form-grid">
                <fieldset className="portal-field"><legend>Operation</legend><div className="portal-segment">
                  {(["Create", "Update"] as const).map((operation) => <button key={operation} type="button" aria-pressed={writeOperation === operation} className={writeOperation === operation ? "selected" : ""} onClick={() => setWriteOperation(operation)}>{operation}</button>)}
                </div></fieldset>
                <label className="portal-field"><span>Category</span><select value={writeCategory} onChange={(event) => setWriteCategory(event.target.value as SecretCategory)}>{["Database", "API Key", "Connection String", "Certificate", "OAuth Client"].map((item) => <option key={item}>{item}</option>)}</select></label>
              </div>
              <label className="portal-field"><span>New value <small>masked and discarded on submit</small></span><input type="password" autoComplete="new-password" value={writeValue} onChange={(event) => setWriteValue(event.target.value)} placeholder="Enter a demo value" /></label>
              <label className="portal-field"><span>Justification <small>{writeJustification.trim().length} / 50 minimum</small></span><textarea rows={4} value={writeJustification} onChange={(event) => setWriteJustification(event.target.value)} placeholder="Explain why this change is needed, its scope, and any coordination..." /></label>
              <label className="portal-field"><span>Change / incident reference <small>optional</small></span><input value={writeIncident} onChange={(event) => setWriteIncident(event.target.value)} placeholder="e.g. CHG-DEMO-2043" /></label>
              {writeError && <p className="portal-inline-error" role="alert">{writeError}</p>}
              <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="submit" disabled={!writeValue || writeJustification.trim().length < 50}>Submit for approval</button><small>No vault value will be modified.</small></div>
            </form>
          </section>}

          {page === "My Requests" && <section>
            <PageHeading title="My Requests" subtitle={role === "Admin" ? "Team read and write requests and their approval status." : "Your submitted read and write requests and approval status."} />
            <div className="portal-filter-tabs" role="group" aria-label="Filter requests">
              {(["All", "Pending", "Approved", "Denied", "Executed"] as const).map((status) => <button key={status} type="button" className={requestFilter === status ? "selected" : ""} onClick={() => setRequestFilter(status)}>{status}</button>)}
            </div>
            <div className="portal-panel portal-table-wrap">
              <table className="portal-table"><thead><tr><th>Request</th><th>Secret</th><th>Operation</th><th>Category</th><th>Submitted</th><th>Status</th></tr></thead>
                <tbody>{visibleRequests.filter((request) => requestFilter === "All" || request.status === requestFilter).map((request) => {
                  const secret = getSecret(state, request.secretId);
                  return <tr key={request.id}><td>{request.id}<small>{getMember(state, request.userId)}</small></td><td><strong>{secret?.name}</strong></td><td>{request.operation}</td><td>{request.category}</td><td>{formatDate(request.submittedAt)}</td><td><span className={statusClass(request.status)}>{request.status}</span>{request.decisionComment && <small className="portal-decision-note">{request.decisionComment}</small>}{role === "Admin" && request.status === "Approved" && <button className="portal-link portal-complete-link" type="button" onClick={() => completeWrite(request.id)}>Mark demo complete</button>}</td></tr>;
                })}</tbody>
              </table>
              {visibleRequests.filter((request) => requestFilter === "All" || request.status === requestFilter).length === 0 && <Empty text="No requests in this status." />}
            </div>
            <PanelHeading title="Read access requests" subtitle="Cross-team requests need both bot-owner and portal-admin approval." />
            <div className="portal-panel portal-table-wrap">
              <table className="portal-table"><thead><tr><th>Request</th><th>Bot / team</th><th>Submitted</th><th>Bot owner</th><th>Portal admin</th><th>Status</th></tr></thead>
                <tbody>{filteredReadRequests.map((request) => {
                  const bot = getBot(state, request.botId);
                  return <tr key={request.id}>
                    <td>{request.id}<small>{getMember(state, request.userId)}</small></td>
                    <td><strong>{bot?.name}</strong><small>{bot?.teamName}</small></td>
                    <td>{formatDate(request.submittedAt)}</td>
                    <td><span className={statusClass(request.ownerDecision ?? "Pending")}>{request.ownerDecision ?? "Pending"}</span></td>
                    <td><span className={statusClass(request.adminDecision ?? "Pending")}>{request.adminDecision ?? "Pending"}</span></td>
                    <td><span className={statusClass(request.status)}>{request.status}</span></td>
                  </tr>;
                })}</tbody>
              </table>
              {filteredReadRequests.length === 0 && <Empty text="No read access requests in this status." />}
            </div>
          </section>}

          {page === "Approvals" && <section>
            <PageHeading title="Approvals queue" subtitle={role === "Bot Owner" ? "Review access to your team's bot credential." : "Review team write and cross-team read requests."} />
            {isAdmin && <div>
              <PanelHeading title="Write requests" subtitle="Write requests require portal-admin review." />
              {pendingRequests.length === 0 ? <Empty text="No write requests are waiting for approval." /> : pendingRequests.map((request) => {
                const secret = getSecret(state, request.secretId);
                return <article className="portal-panel portal-approval-card" key={request.id}>
                  <div className="portal-approval-person"><span>{getMember(state, request.userId).split(" ").map((part) => part[0]).join("")}</span><div><strong>{getMember(state, request.userId)}</strong><small>{request.operation} · {request.category} · {request.id}</small></div><b className="portal-category">{request.status}</b></div>
                  <p className="portal-request-title">Requesting to {request.operation.toLowerCase()} <strong>{secret?.name}</strong></p>
                  <div className="portal-justification">{request.justification}</div>
                  <div className="portal-approval-meta">Submitted {dayAge(request.submittedAt)}d ago{request.incidentReference && <> · Change: {request.incidentReference}</>}</div>
                  <label className="portal-field"><span>Decision comment</span><textarea rows={3} value={decisionComments[request.id] ?? ""} onChange={(event) => setDecisionComments((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Add a required decision comment..." /></label>
                  <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="button" onClick={() => decide(request.id, "Approved")}>✓ Approve</button><button className="portal-button portal-button-danger" type="button" onClick={() => decide(request.id, "Denied")}>× Deny</button></div>
                </article>;
              })}
            </div>}
            <div className="portal-read-approvals">
              <PanelHeading title="Cross-team read requests" subtitle="Both the destination bot owner and portal admin must approve." />
              {readRequestsToReview.length === 0 ? <Empty text="No cross-team read requests need your approval." /> : readRequestsToReview.map((request) => {
                const bot = getBot(state, request.botId);
                const commentKey = `${request.id}:${role}`;
                const currentDecision = role === "Admin" ? request.adminDecision : request.ownerDecision;
                return <article className="portal-panel portal-approval-card" key={request.id}>
                  <div className="portal-approval-person"><span>{getMember(state, request.userId).split(" ").map((part) => part[0]).join("")}</span><div><strong>{getMember(state, request.userId)}</strong><small>{request.id} · {request.durationDays}-day read request</small></div><b className="portal-category">{request.status}</b></div>
                  <p className="portal-request-title">Read access to <strong>{bot?.name}</strong> · {bot?.teamName}</p>
                  <div className="portal-read-approval-steps">
                    <div><span>Bot owner</span><b className={statusClass(request.ownerDecision ?? "Pending")}>{request.ownerDecision ?? "Pending"}</b></div>
                    <div><span>Portal admin</span><b className={statusClass(request.adminDecision ?? "Pending")}>{request.adminDecision ?? "Pending"}</b></div>
                  </div>
                  <div className="portal-justification">{request.justification}</div>
                  <div className="portal-approval-meta">Submitted {dayAge(request.submittedAt)}d ago</div>
                  {currentDecision
                    ? <p className="portal-read-already-decided">Your approval is recorded. Waiting for the other required approver.</p>
                    : <>
                      <label className="portal-field"><span>Decision comment</span><textarea rows={2} value={readDecisionComments[commentKey] ?? ""} onChange={(event) => setReadDecisionComments((current) => ({ ...current, [commentKey]: event.target.value }))} placeholder="Add a required decision comment..." /></label>
                      <div className="portal-form-actions"><button className="portal-button portal-button-primary" type="button" onClick={() => decideRead(request.id, "Approved")}>✓ Approve read</button><button className="portal-button portal-button-danger" type="button" onClick={() => decideRead(request.id, "Denied")}>× Deny</button></div>
                    </>}
                </article>;
              })}
            </div>
          </section>}

          {page === "Manage Grants" && <section>
            <PageHeading title="Manage Grants" subtitle="Manage read access for this team's vault and approved internal bot credentials." action={<button className="portal-button portal-button-primary" type="button" onClick={() => document.getElementById("create-grant-user")?.focus()}>＋ New grant</button>} />
            {expiringGrants.length > 0 && <div className="portal-message portal-warning"><strong>{expiringGrants.length} grants expiring within 30 days.</strong> Review access and renew only when needed.</div>}
            <div className="portal-grant-toolbar">
              <div className="portal-segment">
                {(["Per-user", "Per-secret"] as const).map((view) => <button key={view} type="button" className={grantView === view ? "selected" : ""} onClick={() => setGrantView(view)}>{view}</button>)}
              </div>
              {grantView === "Per-user"
                ? <label className="portal-field portal-toolbar-field"><span>Team member</span><select id="grant-user" value={grantUser} onChange={(event) => setGrantUser(event.target.value)}>{state.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
                : <label className="portal-field portal-toolbar-field"><span>Secret</span><select value={grantSecret} onChange={(event) => setGrantSecret(event.target.value)}>{state.secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name}</option>)}</select></label>}
            </div>
            <div className="portal-panel portal-table-wrap">
              <table className="portal-table"><thead><tr><th>Secret</th><th>Granted by</th><th>Granted</th><th>Expiry</th><th>Last fetched</th><th>Actions</th></tr></thead><tbody>
                {filteredGrants.map((grant) => {
                  const secret = getSecret(state, grant.secretId);
                  const days = remainingDays(grant.expiresAt);
                  return <tr key={grant.id}><td><strong>{secret?.name}</strong><small>{secret?.reference}</small></td><td>{getMember(state, grant.grantedBy)}</td><td>{formatDate(grant.grantedAt)}</td><td className={days <= 30 ? "portal-expiry-soon" : ""}>{formatDate(grant.expiresAt)}</td><td>{grant.lastFetchedAt ? `${dayAge(grant.lastFetchedAt)}d ago` : "Never"}</td><td><div className="portal-row-actions"><button className="portal-link" type="button" onClick={() => manageGrant(grant.id, "Renew")}>Renew</button><button className="portal-link portal-danger-link" type="button" onClick={() => manageGrant(grant.id, "Revoke")}>Revoke</button></div></td></tr>;
                })}
              </tbody></table>
              {filteredGrants.length === 0 && <Empty text="No active grants for this selection." />}
            </div>
            <form className="portal-panel portal-new-grant" onSubmit={submitGrant}>
              <PanelHeading title="Create a team read grant" subtitle="Admin-only demo action; no Azure permission is changed." />
              <div className="portal-grant-form-grid">
                <label className="portal-field"><span>Team member</span><select id="create-grant-user" value={grantUser} onChange={(event) => setGrantUser(event.target.value)}>{state.users.filter((user) => user.role !== "Admin").map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
                <label className="portal-field"><span>Secret</span><select value={grantSecret} onChange={(event) => setGrantSecret(event.target.value)}>{state.secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.name}</option>)}</select></label>
                <label className="portal-field"><span>Duration</span><select value={grantDuration} onChange={(event) => setGrantDuration(Number(event.target.value))}><option value={30}>30 days</option><option value={90}>90 days</option><option value={180}>180 days</option><option value={365}>365 days</option></select></label>
                <button className="portal-button portal-button-primary" type="submit">Create grant</button>
              </div>
            </form>
          </section>}

          {page === "Activity Log" && <section>
            <PageHeading title="Activity Log" subtitle="Team vault and cross-team bot access, approvals, and grant changes. No secret values are recorded." />
            {staleGrants.length > 0 && <div className="portal-alert">
              <div className="portal-alert-title"><span>◷</span><strong>Stale grants — not fetched in 60+ days</strong></div>
              {staleGrants.map((grant) => <GrantAlert key={grant.id} state={state} grant={grant} admin={isAdmin} onRevoke={() => manageGrant(grant.id, "Revoke")} />)}
            </div>}
            <div className="portal-filter-row">
              <select aria-label="Filter activity type" value={activityFilter} onChange={(event) => setActivityFilter(event.target.value)}><option>All events</option>{["Fetched", "Read requested", "Read approved", "Read denied", "Write requested", "Write approved", "Write denied", "Write marked complete", "Grant created", "Grant renewed", "Grant revoked"].map((action) => <option key={action}>{action}</option>)}</select>
              <select aria-label="Filter activity user" value={activityUser} onChange={(event) => setActivityUser(event.target.value)}><option>All users</option>{state.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select>
              <input aria-label="Filter by secret" value={activitySearch} onChange={(event) => setActivitySearch(event.target.value)} placeholder="⌕  Filter by secret" />
            </div>
            <div className="portal-panel"><ActivityRows state={state} events={filteredActivity} showResult /></div>
          </section>}
        </main>
      </div>
      {toast && <div className={`portal-toast portal-toast-${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>{toast.text}<button type="button" aria-label="Dismiss message" onClick={() => setToast(undefined)}>×</button></div>}
      {secretReveal && <div className="portal-reveal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setSecretReveal(undefined);
      }}>
        <section className="portal-reveal-dialog" role="dialog" aria-modal="true" aria-labelledby="portal-reveal-title">
          <header className="portal-reveal-heading">
            <div className="portal-reveal-icon" aria-hidden="true">⌁</div>
            <div><h2 id="portal-reveal-title">{getSecret(state, secretReveal.secretId)?.name ?? "Team credential"}</h2><p>{getSecret(state, secretReveal.secretId)?.reference}</p></div>
            <button type="button" className="portal-reveal-close" aria-label="Close credential" onClick={() => setSecretReveal(undefined)}>×</button>
          </header>
          <div className="portal-reveal-content">
            <div className="portal-reveal-label"><strong>SYNTHETIC DEMO VALUE</strong><span>Auto-clears in <b>{revealSeconds}</b>s</span></div>
            <div className="portal-reveal-value">
              <code>{getDemoCredential(secretReveal.secretId, state)}</code>
              <button type="button" className="portal-reveal-copy" autoFocus onClick={copyDemoCredential}>Copy now</button>
            </div>
            <div className="portal-reveal-progress" role="progressbar" aria-label="Time remaining to copy" aria-valuemin={0} aria-valuemax={30} aria-valuenow={revealSeconds}>
              <span style={{ width: `${(revealSeconds / 30) * 100}%` }} />
            </div>
            <p className="portal-reveal-notice">This is placeholder data only. Copying can leave the value in your clipboard history after this window closes.</p>
          </div>
        </section>
      </div>}
      {isAdmin && <button className="portal-reset" type="button" onClick={resetDemo} title="Reset fictional team data">Reset demo</button>}
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: "danger" }) {
  return <div className="portal-metric"><span>{label}</span><strong className={tone === "danger" ? "danger" : ""}>{value}</strong></div>;
}

function PageHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="portal-page-heading"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}

function PanelHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="portal-panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}

function Empty({ text }: { text: string }) {
  return <div className="portal-empty">{text}</div>;
}

function GrantAlert({
  state,
  grant,
  admin,
  onRevoke,
}: {
  state: PortalState;
  grant: PortalState["grants"][number];
  admin: boolean;
  onRevoke: () => void;
}) {
  const secret = getSecret(state, grant.secretId);
  return <div className="portal-alert-row"><div><strong>{getMember(state, grant.userId)}</strong><span> · {secret?.name}</span></div><strong className="portal-stale-age">{dayAge(grant.lastFetchedAt ?? grant.grantedAt)} days ago</strong>{admin && <button className="portal-button portal-button-danger" type="button" onClick={onRevoke}>Revoke</button>}</div>;
}

function ActivityRows({ state, events, showResult = false }: { state: PortalState; events: PortalState["activity"]; showResult?: boolean }) {
  if (!events.length) return <Empty text="No activity matches this filter." />;
  return <div className="portal-activity-list">{events.map((event) => {
    const secret = getSecret(state, event.secretId);
    return <div className="portal-activity-row" key={event.id}>
      <span className={`portal-activity-icon portal-activity-${event.result.toLowerCase()}`}>{event.action === "Fetched" ? "↓" : event.action.startsWith("Grant") ? "+" : "✎"}</span>
      <div className="portal-activity-user"><strong>{getMember(state, event.userId)}</strong><small>{formatTime(event.timestamp)}</small></div>
      <div className="portal-activity-description"><span>{event.action} {event.requestId && <>request {event.requestId} for </>}<strong>{secret?.name}</strong></span><small>{event.details}</small></div>
      {showResult && <span className={`portal-status portal-status-${event.result.toLowerCase()}`}>{event.result}</span>}
    </div>;
  })}</div>;
}
