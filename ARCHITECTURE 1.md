# Azure Key Vault Just-in-Time (JIT) Brokered Access — Solution Architecture

> **Scope:** End-to-end architecture replacing manual local PowerShell access ([AutomateKeyVault.ps1](./AutomateKeyVault.ps1)) with a governed, role-scoped, just-in-time secret management solution for a 12-member engineering and support/monitoring team.
>
> **Core Stack:** Power Apps Code App (React + Vite + TypeScript) · Microsoft Dataverse (Standard + Elastic Tables + Column-Level Security) · Power Automate Approvals Connector · Power Platform Custom Connector (Entra ID OAuth 2.0) · Azure Function App (.NET 8 Isolated + Managed Identity) · Azure Key Vault (`dev` / `qa` / `prod`).

---

## 0. Plain-English Overview (For Non-Technical Readers)

> **Visual Walkthroughs:**
> - **Technical Architecture Diagram (`eakv` 3-Division Governance):** [KeyVault-Technical-Architecture.png](./KeyVault-Technical-Architecture.png) (`2400×1350` 16:9 PNG)
> - **End-to-End Request, Approval & Execution Flow Diagram:** [KeyVault-EndToEnd-Flow.png](./KeyVault-EndToEnd-Flow.png) (`2400×1350` 16:9 PNG)
> - **End-to-End Requirements & Build Checklist:** [REQUIREMENTS.md](./REQUIREMENTS.md)
> - **Simple 5-Step Picture (Best for Non-Technical Slides/Teams):** [KeyVault-Simple-Picture.png](./KeyVault-Simple-Picture.png) (`2400×1350` 16:9 PNG)
> - **Interactive Meeting Storyboard:** Open [KeyVault-Visual-Story.html](./KeyVault-Visual-Story.html) in any browser to click through animated steps and *"What If?"* security demos.
> - **Detailed Swimlane Diagram:** [KeyVault-Architecture-Simple.svg](./KeyVault-Architecture-Simple.svg)

### What Problem Does This Solve?
Software systems use digital passwords and API keys (called **"Secrets"**) stored in a Microsoft cloud safe called **Azure Key Vault**. Giving 12 team members direct keys to that safe—and running scripts on laptops—makes it hard to control who can see or change sensitive passwords.

**Think of the new system like a Hotel Safe-Deposit Box with a Robot Security Guard:**
1. **No Master Keys:** None of the 12 team members can walk into the vault room anymore.
2. **Fill Out a Slip at the Front Desk:** A team member opens a simple internal web app, picks the password name they are allowed to ask for (Support only sees Support items), and writes *why* they need it.
3. **Manager Stamps the Slip:** A Vault Manager gets an instant **Approve / Reject** card in Microsoft Teams & Outlook. Once approved, the pass is valid for **15 minutes and ONE single click**.
4. **Robot Guard Fetches & Seals It:** When the user clicks **Fetch** (or **Update**), an automated middleman checks their ID badge, checks the manager's stamp, marks the pass **USED**, grabs just that one password from the safe, and seals it inside a **scrambled digital envelope** that only the requester's screen can open.
5. **30-Second Self-Destruct & Permanent Logbook:** The user has **30 seconds** to copy the password before it wipes itself off the screen, while a tamper-proof logbook records *Who, What, When, and Why* (never the password itself).

```mermaid
flowchart LR
    U["👤 1. Team Member<br/>Fills out request reason<br/>(Only sees their team's items)"] --> F["📝 2. Front-Desk App<br/>Creates locked request slip<br/>(No password stored here)"]
    F -.->|"Popup in Teams & Email"| M["👔 3. Vault Manager<br/>Clicks Approve or Reject<br/>(Valid 15 mins · 1 use)"]
    M -->|"Stamps Approved"| F
    F -->|"User clicks Fetch / Update"| G["🤖 4. Robot Security Guard<br/>Checks ID + Stamp + Role<br/>Marks pass 'USED'"]
    G <-->|"Reads or Updates<br/>(Cannot Delete!)"| V["🏦 5. Digital Bank Vault<br/>DEV · QA · PROD Safes<br/>(Keeps version backups)"]
    G -->|"Scrambled Digital Envelope"| S["⏱️ 6. 30-Second Screen<br/>Shows password for 30s<br/>then auto-erases!"]
    G -->|"Records Who & When<br/>(Never the password)"| L["📖 Permanent Diary<br/>Unchangeable Audit Log"]
```

### Jargon Translator (Tech Name ↔ Plain English)

| What Engineers Call It | What It Actually Does in Plain English |
| :--- | :--- |
| **Azure Key Vault (`dev` / `qa` / `prod`)** | The three locked digital bank safes holding passwords for Test, Quality Check, and Live systems |
| **Power Apps Code App** | The Front-Desk web screen where team members ask for access and view/update approved items |
| **Microsoft Dataverse + Column Security** | The filing cabinet holding request slips—with a padlock on the `"Approved"` stamp so nobody can approve themselves |
| **Power Automate Approvals** | The messenger that sends **Approve / Reject** buttons to Managers inside Microsoft Teams and Outlook |
| **Custom Connector + Envelope Encryption** | The armored courier tube carrying a scrambled digital envelope that nobody on the network can read |
| **Azure Function App + Managed Identity** | The Robot Security Guard—the **only** thing in the company holding a badge to open the vault (and it has **no Delete permission**) |
| **Dataverse Elastic Table** | The permanent, unchangeable security diary that logs every action and auto-archives old entries after 1 year |

---

## 1. Architectural Principles & Security Guarantees

1. **Zero Standing Privileges on Key Vault:** None of the 12 team members hold direct data-plane read/write roles on Azure Key Vault. Only the Azure Function App's **System-Assigned Managed Identity** has data-plane access (`getSecret`, `setSecret`, `listProperties`).
2. **Delete Strictly Excluded from App Surface:** The application supports **`Read`**, **`Update`**, and **`Create`** only. Neither the UI, Custom Connector, nor the Azure Function's custom Key Vault RBAC role includes `delete` or `purge` permissions—secret deletion remains an out-of-band Key Vault Admin operation.
3. **100% Secretless Service-to-Service Auth:**
   - **Code App → Custom Connector → Function App:** Delegated per-user **Microsoft Entra ID OAuth 2.0** bearer token (`oid`, `upn`, `scp`).
   - **Function App → Dataverse:** Managed Identity registered as a **Dataverse Application User**.
   - **Function App → Azure Key Vault:** Managed Identity with a least-privilege custom Azure RBAC role.
4. **Zero Secret Persistence Outside Key Vault:** Secret values (current or new) are **never** stored in Dataverse tables, Elastic audit logs, Power Automate flow run history, Application Insights telemetry, or browser `localStorage`/`sessionStorage`.
5. **Zero-Knowledge Wire Transit (Envelope Encryption):** Even though requests traverse the Power Platform Custom Connector proxy (Azure API Management), secret values are encrypted end-to-end between the browser's `Web Crypto API` (`SubtleCrypto`) and the `.NET 8` Function's in-memory crypto engine (`RSA-OAEP-256` + `AES-256-GCM`).
6. **Dual-Timer Exposure Control:**
   - **Server Claim Window (15 minutes, single-use):** Once approved via Power Automate Approvals, the requester has 15 minutes to execute the operation **once** (`Approved` → `Consumed` guarded by Dataverse `ETag` optimistic concurrency).
   - **Client Reveal Timer (30 seconds):** Fetched secrets live in React memory for at most **30 seconds** (or until tab blur/close), then are cryptographically dereferenced.
7. **Defense-in-Depth RBAC:** Division/scope authorization (`CF`, `SC`, `CO`, plus `AME Monitoring`) is enforced in **Dataverse UI queries**, **Approval routing**, and **re-verified server-side inside the Azure Function Broker** before touching Key Vault.
8. **Three-Division Operating Model, Manual Secret Mapping & 4-Role Approval Pool (`EA Credential Broker` / `eakv_`):**
   - **3 Automation Divisions (`eakv_tower`) across ~80–100 Bots & ~12 Operational Users:**
     1. **`CF` — Corporate Functions:** Finance, HR, and Corporate automations
     2. **`SC` — Supply Chain:** Factory and Supply Chain automations
     3. **`CO` — Commercial & Operations:** Operations, Maintenance, and Part Delivery automations
     *(All 80–100 bots continue executing independently via their own Bot Runtime Identities—unaffected by human JIT approvals or human claim suspension.)*
   - **Manual Secret Categorization in Dataverse (No Key Vault Filter Required Today):** Because secrets in Azure Key Vault currently have no tags or naming filters categorizing them by division, Key Vault / Governance Admins import raw secret names (`POST /api/v1/catalog/sync` — metadata only, never values) alongside the bot inventory into Dataverse (`eakv_credential`, `eakv_bot`, `eakv_botcredential`) and **manually map each secret to `CF`, `SC`, or `CO`**. Unmapped secrets remain hidden from requesters until assigned.
   - **4-Role Approval Pool (`First to Respond` + `4-Eyes`):** Once a secret is mapped to a Division in Dataverse, raising a request automatically routes a Power Automate Approval (`First to respond` in Teams + Outlook, excluding the requester so nobody can self-approve) to:
     1. **Mapped Division Lead** (`CF Lead`, `SC Lead`, or `CO Lead`)
     2. **Key Vault Admin**
     3. **Team Manager**
     4. **Solution Architect**
9. **Division Lead Instant `Read` (3 Single Leads Total — Zero Bypass on `Write`):**
   - Each of the 3 divisions (`CF`, `SC`, `CO`) has **1 designated Division Lead** (`eakv_tower.eakv_leadoid` + `EA Division Lead` Security Role + Division Owner Team `Team-CF` / `Team-SC` / `Team-CO`).
   - **Direct `Read` on Own Division:** A Division Lead can click **`⚡ Instant Read`** on secrets mapped to **their own division** without raising an approval request. The request still traverses the Custom Connector + Azure Function Broker (`WebCrypto` encrypted envelope + **30-second auto-wipe** + immutable **`LeadDirectRead`** row in `eakv_auditevent`), preserving division isolation inside the shared Key Vaults and full timestamped auditability.
   - **Mandatory Approval on `Create` / `Update`:** `POST /api/v1/secrets/write` has **zero Lead bypass**—if a Division Lead needs to create or update a secret, they must submit a standard Request, which routes (`First to respond`, `4-Eyes` excluding the Lead) to **`{Key Vault Admin, Team Manager, Solution Architect}`**.
10. **Bot-Scoped Cross-Functional AME Monitoring (Strict Least-Privilege Across Multiple Divisions):**
   - Cross-functional **AME Monitoring** members who monitor bots across 2 or all 3 divisions are **never** added to broad Division Owner Teams (`Team-CF`/`SC`/`CO`), which would over-expose every secret in those divisions.
   - Instead, AME members are assigned at the **Bot level** (`eakv_botassignment`: `User → Monitored Bots`). Through `eakv_botcredential` and a **Dataverse Access Team Template** on `eakv_credential`, an AME user sees and can request `Read` **strictly on the exact secrets used by the specific bots they monitor** (including shared cross-division secrets), while unmonitored bots' secrets in the same divisions stay 100% hidden and blocked (`403 NotAssignedToMonitoredBot`).

---

## 2. High-Level System Architecture (`EA Credential Broker` — `eakv`)

```mermaid
flowchart TB
    subgraph Org["3 Automation Divisions (~12 Human Users · ~80–100 Bots)"]
        Divs["Personas & Granular Scoping:<br/>• 3 Single Division Leads (CF, SC, CO): ⚡ Instant Read own Div; Request Write<br/>• Tower Developers (CF, SC, CO): Division-scoped Read/Create/Update via Request<br/>• Cross-Functional AME Monitoring: Bot-scoped Read ONLY (Monitored Bots)"]
        UI["Power Apps Code App (React + TypeScript)<br/>• Division / Monitored-Bot Catalog & Manual Admin Mapping<br/>• ⚡ Lead Instant Read + Standard Request Form · 30s Auto-Wipe"]
        Divs --> UI
    end

    subgraph PP["Power Platform — Solution: EA Credential Broker (eakv)"]
        CC["Custom Connector (conRef_BrokerApi)<br/>Delegated Entra OAuth 2.0"]
        Flow["Power Automate (EA – Route credential approval)<br/>4-Eyes Filter (Requester != Approver)"]
        Appr["Approvals Pool (First to Respond — Teams & Outlook):<br/>1. Mapped Division Lead(s) (CF / SC / CO)<br/>2. Key Vault Admin · 3. Team Manager · 4. Solution Architect"]

        subgraph DV["Microsoft Dataverse (eakv_*)"]
            T1[("Catalog & Bot Dependency<br/>eakv_tower (CF/SC/CO + LeadOid)<br/>eakv_bot · eakv_botcredential<br/>eakv_credential (Owner Team + Access Team)")]
            T2[("Granular Assignments & Policy<br/>eakv_assignment (Div Role)<br/>eakv_botassignment (AME -> Bot)<br/>eakv_accesspolicy")]
            T3[("Request, Approval & Execution<br/>eakv_accessrequest (Frozen)<br/>eakv_approval (CLS +15m)<br/>eakv_execution (1:1 ETag Lock)")]
            T4[("Audit Evidence<br/>eakv_auditevent<br/>(Append-Only · Includes LeadDirectRead)")]
        end
    end

    subgraph Entra["Microsoft Entra ID"]
        Adm["Broker Admission Group +<br/>Delegated Scope (Secrets.Broker)"]
        MI["Isolated System Managed Identities<br/>(Separate Non-PROD & PROD Brokers)"]
        BotID["Bot Runtime Identities<br/>(~80–100 Bots — Independent Path)"]
    end

    subgraph Azure["Azure Execution & Data Plane (North Europe)"]
        Func["Azure Function Broker (.NET Isolated · Flex)<br/>• JWT Caller & Kill-Switch Check<br/>• Std ETag Claim OR Lead Read-Only Bypass<br/>• AME Bot-Link Verifier · Write Reconciliation · Envelope Crypto"]
        KVDev["kv-powerautomate-ne-dev<br/>(Uncategorized raw secrets)"]
        KVQa["kv-powerautomate-ne-qa<br/>(Uncategorized raw secrets)"]
        KVProd["kv-powerautomate-ne-prod<br/>(Uncategorized raw secrets)"]
        Logs["Azure Monitor / Log Analytics SIEM<br/>(KV AuditEvent + CorrelationId · No Body Logs)"]
    end

    UI <-->|"0. Admin Maps Div & AME Bots<br/>1. Submit Request (Dev/AME/Lead Write)"| T1 & T2 & T3
    T3 -->|"2. Pending Request"| Flow
    Flow <--> Appr
    Flow -->|"3. 1st Responder Stamps<br/>CLS Approval (+15m)"| T3 & T4
    UI <-->|"4/7. POST Claim OR ⚡ Lead Instant Read"| CC
    CC <-->|"Bearer User JWT"| Func
    Func <-->|"5. Verify Div/Bot Scope &<br/>ETag Claim (or LeadOid Read)"| T1 & T2 & T3
    Func -->|"7. Execution / LeadDirectRead Audit"| T4
    Func <-->|"6. MI Get/Set Secret<br/>(NO Delete / Purge)"| KVDev & KVQa & KVProd
    BotID -.->|"Independent Runtime Access"| KVDev & KVQa & KVProd
    Adm -.-> UI & CC & Func
    Func -.-> MI
    KVDev & KVQa & KVProd & Func -->|"AuditEvent"| Logs
```

---

## 3. End-to-End Sequence Flows

### 3.1 Phase A — Manual Mapping, Bot-Scoped AME Check & 4-Role Approval (`First to Respond`)

```mermaid
sequenceDiagram
    autonumber
    actor KVAdmin as Key Vault / Gov Admin
    actor Req as Requester (Dev, Bot-Scoped AME, or Div Lead Write)
    participant App as Power Apps Code App
    participant DV as Dataverse (eakv_*)
    participant PA as Power Automate (Route Approval)
    participant Pool as 4-Role Approver Pool (Teams/Outlook)<br/>[Div Lead + KV Admin + Manager + Architect]

    Note over KVAdmin,DV: Pre-Step (Manual Division & AME Bot Mapping)
    KVAdmin->>App: Sync raw KV secret names (/catalog/sync) & import 80–100 bots
    KVAdmin->>DV: Map eakv_credential & eakv_bot -> Division (CF | SC | CO) + LeadOid
    KVAdmin->>DV: Map cross-functional AME users -> specific Monitored Bots (eakv_botassignment + Access Team)

    Req->>App: Select authorized credential (Div-scoped for Dev/Lead; Monitored-Bot-scoped for AME),<br/>Operation (Read/Update/Create), Ticket #, Business Reason
    Note over Req,App: Zero secret value is entered at request time
    App->>DV: Create eakv_accessrequest (Pre-Op stamps RequesterOid & freezes scope)
    DV-->>PA: Trigger on Pending request
    PA->>DV: Check Scope: Dev/Lead matches Division OR AME matches User->Bot->BotCredential->Secret
    alt Unauthorized Division or Unmonitored Bot
        PA->>DV: Record Rejected + write Denied to eakv_auditevent
    else Authorized Scope
        PA->>PA: Approver List = [Mapped Division Lead(s), KV Admin, Team Manager, Architect]<br/>minus Requester (4-Eyes: Div Lead Write goes to KV Admin + Manager + Architect!)
        PA->>Pool: Start & wait for approval (First to respond)
        Pool-->>PA: First eligible responder clicks Approve or Reject
        PA->>DV: Write CLS eakv_approval (ResponderOid, PolicyVersion, ExpiresOn = +15m)<br/>+ append eakv_auditevent
        PA-->>Req: Notify outcome & unlock single-use Claim button for 15 minutes
    end
```

---

### 3.2 Phase B — `Read` (Fetch) Secret: Standard Approved Claim vs. Division Lead Instant Read

```mermaid
sequenceDiagram
    autonumber
    actor Caller as Requester OR Single Division Lead
    participant App as Code App (Browser WebCrypto)
    participant CC as Custom Connector (conRef_BrokerApi)
    participant Fn as Azure Function Broker
    participant DV as Dataverse (eakv_*)
    participant KV as Azure Key Vault

    Caller->>App: Click "Claim Approved Read" (Dev/AME) OR "⚡ Instant Read" (Division Lead)
    App->>App: Generate ephemeral RSA-OAEP-2048 keypair (extractable: false)
    App->>CC: POST /api/v1/secrets/fetch<br/>{ requestId OR credentialId (Lead Direct), clientPublicKeySpkiBase64 }
    CC->>Fn: Forward POST + Caller Entra Bearer JWT
    Fn->>Fn: Validate JWT signature, aud, scp, Kill-Switch & extract caller oid
    alt Path 1: Division Lead Instant Read (credentialId, no requestId)
        Fn->>DV: GET eakv_credential + owning eakv_tower + active eakv_assignment
        Fn->>Fn: Assert caller oid == eakv_tower.eakv_leadoid (Single Lead of CF, SC, or CO)<br/>AND Role == EA Division Lead (blocks cross-division reads!)
    else Path 2: Standard Approved Claim (requestId — Dev or Bot-Scoped AME)
        Fn->>DV: GET eakv_accessrequest + eakv_approval + @odata.etag
        Fn->>Fn: Assert caller oid == RequesterOid, Approved & UtcNow < ExpiresOn,<br/>AND (Dev matches Division OR AME matches eakv_botassignment -> eakv_botcredential)
        Fn->>DV: Conditional PATCH (If-Match: ETag) -> Create 1:1 eakv_execution = Claimed
    end
    Fn->>KV: GetSecretAsync(secretName) via Managed Identity
    KV-->>Fn: SecretBundle (Value, Version)
    Fn->>DV: Write eakv_auditevent (SecretFetched OR LeadDirectRead, Version, NO secret value)
    Fn->>Fn: Encrypt Secret with AES-256-GCM + wrap key with clientPublicKeySpki; ZeroMemory
    Fn-->>CC: 200 OK (Cache-Control: no-store) { ciphertext, wrappedKey, iv, tag, expiresInSeconds: 30 }
    CC-->>App: Return encrypted envelope
    App->>Caller: Decrypt in RAM -> Masked display + Copy + 30s countdown -> Auto-wipe at 0s / blur
```

---

### 3.3 Phase C — `Update` Existing Secret or `Create` New Secret

```mermaid
sequenceDiagram
    autonumber
    actor Req as Requester
    participant App as Code App (Browser WebCrypto)
    participant CC as Custom Connector (APIM)
    participant Fn as .NET 8 Function App
    participant DV as Dataverse (Standard + Elastic)
    participant KV as Azure Key Vault

    Req->>App: Click "Submit Secret" on Approved Update/Create Request
    App->>CC: GET /api/v1/crypto/public-key
    CC->>Fn: Forward GET + User Entra Bearer Token
    Fn-->>App: { keyId, serverPublicKeySpkiBase64 }
    Req->>App: Enter new secret value in modal & confirm
    App->>App: Hybrid-encrypt new secret value using serverPublicKeySpki
    App->>CC: POST /api/v1/secrets/write<br/>{ requestId, keyId, ciphertext, wrappedKey, iv, tag }
    App->>App: Immediately clear input state in browser
    CC->>Fn: Forward POST + User Entra Bearer Token
    Fn->>DV: GET Access Request (+ ETag), Secret Catalog & Access Policy
    Fn->>Fn: Verify: Caller oid == RequesterOid, Status == Approved,<br/>utcNow() < ClaimExpiresOn, Policy allows Update/Create
    alt Operation == Create
        Fn->>Fn: Validate SecretName regex ^[a-zA-Z0-9-]{1,127}$<br/>& matches Policy AllowedSecretPrefix (e.g. "mon-*")
        Fn->>KV: Check GetSecretAsync — FAIL with 409 Conflict if secret already exists
    else Operation == Update
        Fn->>KV: GetSecretProperties — record PreviousVersion & verify scopeGroup tag
    end
    Fn->>DV: PATCH Access Request (If-Match: ETag) -> Status = Consumed
    Fn->>Fn: Decrypt secret in memory & zero plaintext byte[] in finally block
    Fn->>KV: SetSecretAsync(name, value, tags: { scopeGroup, lastRequestId, updatedBy })
    KV-->>Fn: New SecretProperties (VersionId)
    opt Operation == Create
        Fn->>DV: Create row in Secret Catalog (assigned to ScopeGroup Owner Team)
    end
    Fn->>DV: Update Request.ResultSecretVersion + POST Elastic Audit Log<br/>(PreviousVersion, NewVersion, Outcome = Succeeded)
    Fn-->>App: 200 OK { status: "Completed", secretName, newVersion }
```

---

## 4. Dataverse Data Model & Schema Specification

> **Publisher Prefix Convention:** Replace `kv_` below with your environment's dedicated solution publisher prefix (e.g., `konekv_`) inside an unmanaged Dataverse solution `KeyVaultJitAccess`.

### 4.1 Entity-Relationship Overview

```mermaid
erDiagram
    DATAVERSE_TEAM ||--o{ SECRET_CATALOG : "owns (row-level visibility)"
    DATAVERSE_TEAM ||--o{ ACCESS_POLICY : "granted via"
    SECRET_CATALOG ||--o{ ACCESS_REQUEST : "targeted by (Read/Update)"
    SYSTEM_USER ||--o{ ACCESS_REQUEST : "raises"
    ACCESS_REQUEST ||--o{ SECRET_AUDIT_ELASTIC : "correlates via RequestGuid string"

    SECRET_CATALOG {
        guid kv_secretcatalogid PK
        string kv_name "vault/secret-name composite label"
        choice kv_vaultname "dev | qa | prod"
        string kv_secretname "Exact Azure Key Vault secret name"
        string kv_scopegroup "e.g. Support-Monitoring, Integration-Core"
        choice kv_environment "Dev | QA | Prod"
        string kv_description "Purpose & rotation notes"
        string kv_lastknownversion "Latest KV Version GUID"
        boolean kv_isactive "Active in KV"
        lookup ownerid "Dataverse Entra Group Team"
    }

    ACCESS_POLICY {
        guid kv_accesspolicyid PK
        string kv_policyname "e.g. Support Monitoring - Prod Read/Update"
        lookup kv_teamid "Lookup to Team (Entra Security Group Team)"
        string kv_entragroupoid "Entra Group Object ID (fast Function check)"
        string kv_scopegroup "Authorized ScopeGroup"
        multiselect kv_allowedenvironments "Dev, QA, Prod"
        multiselect kv_allowedactions "Read, Update, Create"
        string kv_allowedsecretprefix "Required prefix on Create (e.g. mon-)"
        int kv_claimwindowminutes "Default 15"
        boolean kv_requirefour_eyesprod "Block self-approval on Prod"
    }

    ACCESS_REQUEST {
        guid kv_accessrequestid PK
        autonumber kv_requestnumber "KVR-{SEQNUM:6}"
        lookup kv_secretcatalogid "Nullable on Create until provisioned"
        choice kv_operationtype "Read | Update | Create"
        choice kv_targetvault "kv-powerautomate-ne-dev | qa | prod"
        string kv_targetsecretname "Populated from Catalog or Create form"
        string kv_scopegroup "ScopeGroup being requested"
        string kv_requesteroid "Caller Entra Object ID (immutable)"
        string kv_incidentnumber "ServiceNow / Ticket ID"
        memo kv_justification "Business justification"
        choice kv_approvalstatus "CLS: Pending|Approved|Rejected|Consumed|Expired"
        string kv_approvedbyupn "CLS: Approver UPN"
        string kv_approvedbyoid "CLS: Approver Entra OID"
        datetime kv_approvedon "CLS: Approval timestamp"
        string kv_approvercomments "CLS: Approver notes"
        datetime kv_claimexpireson "CLS: ApprovedOn + 15m"
        datetime kv_consumedon "CLS: When Function served/wrote secret"
        string kv_resultsecretversion "CLS: KV Secret Version touched"
    }

    SECRET_AUDIT_ELASTIC {
        guid kv_secretauditid PK
        string kv_partitionid "Cosmos Partition Key: YYYY-MM or VaultName"
        string kv_eventtype "RequestApproved|SecretFetched|SecretUpdated|SecretCreated|Denied"
        string kv_requestguid "Denormalized AccessRequest GUID"
        string kv_requestnumber "Denormalized KVR-000123"
        string kv_actoroid "Caller Entra OID"
        string kv_actorupn "Caller UPN"
        string kv_approverupn "Approver UPN"
        string kv_vaultname "kv-powerautomate-ne-dev|qa|prod"
        string kv_secretname "Secret name (NEVER value)"
        string kv_scopegroup "ScopeGroup"
        string kv_previousversion "Prior KV Secret Version (on Update)"
        string kv_secretversion "Fetched or New KV Secret Version"
        string kv_outcome "Succeeded | Denied | Conflict | Expired | Error"
        json kv_contextjson "{ correlationId, clientIp, policyName, reason }"
        int ttlinseconds "e.g. 31536000 (365 days auto-purge)"
    }
```

### 4.2 Critical Dataverse Implementation Rules

1. **Column-Level Security (Field Security Profile: `KV Approval Authority`):**
   - Secured columns on `Access Request`: `kv_approvalstatus`, `kv_approvedbyupn`, `kv_approvedbyoid`, `kv_approvedon`, `kv_approvercomments`, `kv_claimexpireson`, `kv_consumedon`, `kv_resultsecretversion`, `kv_powerautomateapprovalid`.
   - **Requesters (All 12 users):** `Read = Allowed`, `Create = Not Allowed`, `Update = Not Allowed`.
     - *Important:* When the Code App calls `AccessRequestsService.create(...)`, **omit** all CLS-secured fields from the JSON payload. Configure a synchronous **Dataverse Pre-Operation Plug-in** (or server default where supported) that sets `kv_approvalstatus = Pending` and stamps `kv_requesteroid` from the initiating user's `systemuser.azureactivedirectoryobjectid` so a user cannot spoof `kv_requesteroid` on creation either!
   - **Privileged Writers in `KV Approval Authority` Profile:**
     1. **Power Automate Flow Connection Owner** (Service Principal / Dedicated Admin account) — sets `Approved` / `Rejected` + `ClaimExpiresOn`.
     2. **Azure Function Managed Identity (Dataverse App User)** — sets `Consumed`, `ConsumedOn`, `ResultSecretVersion`.
2. **Elastic Table Design (`Secret Audit Log`):**
   - Table Type: **Elastic** (`OwnershipType = OrganizationOwned`).
   - Partition Key (`PartitionId`): Set to **`kv_vaultname`** (or `YYYY-MM` month bucket) for balanced Cosmos DB partitions and fast per-vault compliance queries.
   - Denormalization: Because Elastic tables do not support `$filter` across related lookup entities, all queryable fields (`kv_requestnumber`, `kv_actorupn`, `kv_vaultname`, `kv_secretname`, `kv_outcome`) are stored directly as string columns on the Elastic table.
   - Immutability: Custom Security Roles grant **zero `Write` (Update) and zero `Delete` privileges** on `kv_secretaudit` to every role, including Key Vault Admins. Only the Azure Function App User and Flow Service Principal have `Create`.

---

## 5. Role-Based Access Control (RBAC) Matrix

### 5.1 Division Operating Model, Persona Scoping & Approval Matrix (~12 Users · ~80–100 Bots)

| Persona / Role | Scoping Level in Dataverse | Catalog Visibility | `Read` Secret Behavior | `Create` / `Update` Secret Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Division Lead** *(1 per Division = 3 total: `CF`, `SC`, `CO`)* | **Single Division** (`eakv_tower.eakv_leadoid` + `Team-CF`/`SC`/`CO` + `EA Division Lead` role) | All secrets mapped to **their 1 Division only** | **⚡ Instant Read** *(No approval request needed; still E2E encrypted, `30s` wipe & logged as `LeadDirectRead`)* | **Must Request** → Approved (`First to Respond`, `4-Eyes`) by **`{KV Admin, Team Manager, Solution Architect}`** |
| **Tower Developer** | **Division Level** (`eakv_assignment` + `Team-CF`/`SC`/`CO` + `EA Tower Developer` role) | All secrets mapped to their assigned Division(s) | **Must Request** → Approved (`First to Respond`) by **`{Mapped Div Lead, KV Admin, Manager, Architect}`** | **Must Request** → Approved (`First to Respond`, `4-Eyes`) by **`{Mapped Div Lead, KV Admin, Manager, Architect}`** |
| **AME Monitoring** *(Single or Cross-Functional across 2–3 Divisions)* | **Bot Level** (`eakv_botassignment`: `User → Monitored Bots` + **Dataverse Access Team** on linked `eakv_credential` rows; *NOT* added to broad Division Teams) | **ONLY** secrets linked (`eakv_botcredential`) to the **exact Bots they monitor** (unmonitored bots in the same divisions stay hidden!) | **Must Request** → Approved (`First to Respond`) by **`{Mapped Div Lead(s), KV Admin, Manager, Architect}`** | **Not Permitted** (`403` in UI, Flow & Broker) |
| **KV Admin / Manager / Architect** | **Governance Plane** (`EA Governance / Reviewer` roles) | Metadata & Audit across `CF`, `SC`, `CO` (no automatic secret reveal) | Must follow assigned operational role (no silent backdoor) | Approvers in 4-role pool (`Requester != Approver`); Admin curates Division & Bot mappings |

### 5.2 Dataverse Security Role Privileges

| Table / Resource | Requester Role (`KV Requester`) | Admin Role (`KV Admin`) | Function App User (`KV Broker AppUser`) | Flow SPN (`KV Workflow Runner`) |
| :--- | :--- | :--- | :--- | :--- |
| **`Secret Catalog`** | **Read** (User/Team level — sees only own Team's secrets!) | **Create, Read, Write** (Org level) | **Create, Read, Write** (Org level — registers `Create` secrets) | **Read** (Org level) |
| **`Access Policy`** | **Read** (Org level — UI filters allowed actions) | **Create, Read, Write, Delete** (Org) | **Read** (Org level) | **Read** (Org level) |
| **`Access Request`** | **Create** (User), **Read** (User) — *No Write/Delete!* | **Read** (Org level) | **Read, Write** (Org level — marks `Consumed`) | **Read, Write** (Org level — marks `Approved`/`Rejected`) |
| **CLS: `KV Approval Authority`** | **Read Only** | **Read Only** *(approvals go via PA Approvals!)* | **Read, Create, Update** | **Read, Create, Update** |
| **`Secret Audit Log` (Elastic)** | **Read** *(optional: filter to own requests or None)* | **Read** (Org level — *No Update/Delete*) | **Create, Read** (*No Update/Delete*) | **Create** (*No Update/Delete*) |

> **Why Admins have `Read Only` on CLS in Dataverse:** Routing 100% of approvals through the **Power Automate Approvals Connector** means even a Key Vault Admin cannot silently flip a Dataverse field without generating an immutable Power Automate Approval record (`msdyn_flow_approval`) and Teams/Email trail—and Power Automate enforces **4-eyes approval** on `prod` by stripping `Requester` from the eligible approvers list.

### 5.3 Least-Privilege Azure Key Vault Custom RBAC Role

Assign the Azure Function App's **System-Assigned Managed Identity** a custom Azure RBAC role scoped to `kv-powerautomate-ne-dev`, `kv-powerautomate-ne-qa`, and `kv-powerautomate-ne-prod`:

```json
{
  "Name": "Key Vault JIT Broker Secrets Operator (No Delete)",
  "IsCustom": true,
  "Description": "Allows reading, creating, and updating secrets and metadata for JIT Broker Function, explicitly excluding secret deletion and purge.",
  "Actions": [],
  "NotActions": [],
  "DataActions": [
    "Microsoft.KeyVault/vaults/secrets/getSecret/action",
    "Microsoft.KeyVault/vaults/secrets/setSecret/action",
    "Microsoft.KeyVault/vaults/secrets/readMetadata/action"
  ],
  "NotDataActions": [
    "Microsoft.KeyVault/vaults/secrets/delete",
    "Microsoft.KeyVault/vaults/secrets/purge/action",
    "Microsoft.KeyVault/vaults/secrets/recover/action",
    "Microsoft.KeyVault/vaults/secrets/backup/action"
  ]
}
```

Ensure all three Key Vaults have:
- **Permission model:** Azure role-based access control (RBAC)
- **Soft-delete:** Enabled (90 days retention)
- **Purge protection:** Enabled
- **Diagnostic settings:** `AuditEvent` streamed to Log Analytics Workspace

---

## 6. Cryptographic Wire Protection (Custom Connector Transit Security)

Because Power Apps Code Apps execute inside the Power Platform sandboxed host, all calls to external APIs go through a **Power Platform Custom Connector** hosted on Microsoft's Azure API Management (APIM) infrastructure.

To prevent plaintext secrets from ever appearing in APIM memory, corporate TLS-inspection proxies, Power Apps Live Monitor, or browser `F12` Network HAR captures, the solution uses **Ephemeral Hybrid Envelope Encryption**:

### 6.1 `Fetch` Envelope (`Server → Browser`)
1. **Browser (`Web Crypto API`):**
   - Generates a fresh `RSA-OAEP` (2048-bit, `SHA-256`) keypair per click with `extractable: false` on `privateKey`.
   - Exports `publicKey` in `spki` format (Base64) and sends it in `POST /api/v1/secrets/fetch`.
2. **`.NET 8` Function (`System.Security.Cryptography`):**
   - Generates a cryptographically random 32-byte `AES-256` key and 12-byte `IV` (`RandomNumberGenerator.Fill`).
   - Encrypts the UTF-8 secret bytes using `AesGcm` (producing `ciphertext` + 16-byte authentication `tag`) — handles secrets of **any length** (passwords, connection strings, PEM certificates, JSON keys).
   - Imports `clientPublicKeySpkiBase64` into `RSA.Create()` and wraps the 32-byte AES key with `RSAEncryptionPadding.OaepSHA256`.
   - Explicitly zeroes `plaintextBytes` and `aesKey` in a `finally` block (`CryptographicOperations.ZeroMemory`).
3. **Browser Decryption & 30s Purge:**
   - Unwraps/decrypts using `window.crypto.subtle.decrypt`, renders masked (`••••••••`) with a 1-click **Copy** button and **30-second countdown**.
   - Listens to `setTimeout(..., 30_000)`, modal close, and `document.addEventListener("visibilitychange", ...)` to wipe React state and drop `keyPair`.

### 6.2 `Update` / `Create` Envelope (`Browser → Server`)
1. The `.NET 8` Function maintains a rotating in-memory (or Azure Key Vault–backed) 2048-bit RSA keypair and exposes `GET /api/v1/crypto/public-key` returning `{ keyId, publicKeySpkiBase64 }`.
2. Before calling `POST /api/v1/secrets/write`, the React Code App encrypts the user's new secret value in the browser with `AES-256-GCM` + `RSA-OAEP-SHA256` using `publicKeySpkiBase64`.
3. Only ciphertext crosses the Custom Connector into Azure Functions.

---

## 7. Component-by-Component Specifications

### 7.1 `.NET 8 Isolated` Azure Function App (`KeyVaultBroker.Functions`)

**Recommended Project Structure:**
```text
src/KeyVaultBroker.Functions/
├── Program.cs                        // DI, Microsoft.Identity.Web JWT auth, HttpClient, KeyVault clients
├── host.json                         // App Insights sampling; request/response body logging DISABLED
├── Functions/
│   ├── FetchSecretFunction.cs        // POST /api/v1/secrets/fetch
│   ├── WriteSecretFunction.cs        // POST /api/v1/secrets/write (Update & Create)
│   ├── GetPublicKeyFunction.cs       // GET  /api/v1/crypto/public-key
│   └── SyncCatalogFunction.cs        // POST /api/v1/catalog/sync (Admin metadata sync from KV -> DV)
├── Security/
│   ├── CallerIdentityValidator.cs    // Validates Entra JWT 'oid', 'upn', 'scp', group claims
│   └── EnvelopeCryptoService.cs      // RSA-OAEP-SHA256 + AES-256-GCM + ZeroMemory
├── Services/
│   ├── DataverseService.cs           // ManagedIdentity token -> OData v9.2 (ETag concurrency + Elastic insert)
│   ├── PolicyEvaluator.cs            // Re-verifies Team/Entra Group -> Access Policy -> Vault + Scope + Prefix
│   └── KeyVaultSecretBroker.cs       // Cached SecretClient per allowed Vault URI (strict allowlist!)
└── Models/
    ├── BrokerContracts.cs
    └── DataverseDtos.cs
```

**Mandatory 9-Step Server Validation Pipeline (Executed on Every `fetch` / `write`):**
1. **Authenticate JWT:** Validate Entra ID Bearer token (`iss`, `aud == api://<api-app-id>`, `scp == Secrets.Broker`) and extract `callerOid` + `callerUpn`.
2. **Allowlist Vault Name:** Confirm `TargetVault` is strictly one of the configured vaults (`kv-powerautomate-ne-dev`, `kv-powerautomate-ne-qa`, `kv-powerautomate-ne-prod`) — prevents SSRF to arbitrary `*.vault.azure.net` hosts.
3. **Load Request + ETag:** Retrieve `kv_accessrequests(<requestId>)` from Dataverse including `@odata.etag`.
4. **Caller Match:** Assert `request.kv_requesteroid == callerOid` (blocks IDOR/request hijacking).
5. **Approval & Claim TTL Check:** Assert `request.kv_approvalstatus == Approved` AND `DateTimeOffset.UtcNow <= request.kv_claimexpireson`. (If expired, PATCH `Status = Expired`, log to Elastic table, return `410 Gone`.)
6. **Operation Match:** Assert `fetch` endpoint is called only for `OperationType == Read`, and `write` endpoint only for `Update` or `Create`.
7. **Server-Side RBAC Re-Check:** Query user's Dataverse Teams / Entra Group memberships against `kv_accesspolicies` to confirm the user is genuinely authorized for `(ScopeGroup, Environment, OperationType, AllowedSecretPrefix)`.
8. **Atomic Consumption (`If-Match`):** Send `PATCH /api/data/v9.2/kv_accessrequests(<id>)` with header `If-Match: <etag>` setting `kv_approvalstatus = Consumed` and `kv_consumedon = UtcNow`. If Dataverse returns `412 Precondition Failed`, abort immediately (blocks concurrent double-click race conditions).
9. **Execute Key Vault + Elastic Audit:** Perform Key Vault call, verify/stamp Key Vault `scopeGroup` tag, insert denormalized row into `kv_secretaudits` Elastic table, and return `Cache-Control: no-store` encrypted payload.

---

### 7.2 Power Platform Custom Connector (`KeyVaultBrokerConnector`)

- **Host:** `<func-app-name>.azurewebsites.net` (`HTTPS` only)
- **Authentication Type:** `OAuth 2.0` → Identity Provider: `Azure Active Directory (Microsoft Entra ID)`
  - **Client ID / Secret:** From App Registration `kv-broker-connector` (use federated/certificate or rotated secret stored by Admin)
  - **Resource URL:** `api://<kv-broker-api-client-id>`
  - **Scope:** `api://<kv-broker-api-client-id>/Secrets.Broker`
  - **Enable on-behalf-of login:** `true`
  - **Redirect URI:** `https://global.consent.azure-apim.net/redirect/<connector-id>`
- **Operations (All sensitive payloads via `POST` JSON body — zero sensitive query/path params):**
  - `FetchSecret` (`POST /api/v1/secrets/fetch`)
  - `WriteSecret` (`POST /api/v1/secrets/write`)
  - `GetBrokerPublicKey` (`GET /api/v1/crypto/public-key`)
  - `SyncVaultCatalog` (`POST /api/v1/catalog/sync` — Admin-only metadata discovery that imports existing secret names + tags from the 3 Key Vaults into `Secret Catalog` without reading secret values)
- **ALM Portability:** Bind into the Code App via **Solution Connection References** (`pa app add data-source --connector <custom-connector-id> --connection-ref <logical-name> --solution-id <solution-id>`).

---

### 7.3 Power Automate Approval Cloud Flow

- **Flow Name:** `KV JIT - Access Request Approval Orchestrator`
- **Connection References:**
  1. `Dataverse (Privileged Workflow SPN)` — member of `KV Approval Authority` Field Security Profile
  2. `Approvals`
  3. `Microsoft Teams` / `Office 365 Outlook`
- **Flow Steps:**
  1. **Trigger:** Dataverse `When a row is added` on `Access Request` (`Filter rows: kv_approvalstatus eq 100000000` [Pending]).
  2. **Get Requester & Policy:** Validate the requester belongs to a Team with an active `Access Policy` matching `(kv_scopegroup, kv_targetvault, kv_operationtype)`. If invalid, immediately mark `Rejected` ("Unauthorized scope").
  3. **Resolve Approvers:** Fetch members of `SG-KV-Admins`. If `kv_targetvault == kv-powerautomate-ne-prod` and `kv_requirefour_eyesprod == true`, filter out the requester's email so admins cannot self-approve production changes.
  4. **Start and wait for an approval:**
     - Approval type: `Approve/Reject - First to respond`
     - Title: `[KV {{Environment}}] {{OperationType}} request for '{{TargetSecretName}}' ({{RequestNumber}})`
     - Details: Markdown summary with Requester, Scope Group, Vault, Incident #, Justification.
  5. **Condition (`Outcome is equal to 'Approve'`):**
     - **If Yes:** Update `Access Request` (`ApprovalStatus = Approved`, `ApprovedByUpn`, `ApprovedOn = utcNow()`, `ClaimExpiresOn = addMinutes(utcNow(), 15)`, `ApproverComments`); insert row into `Secret Audit Log` (Elastic); post Teams notification with deep link to the Power Apps Code App.
     - **If No / Timeout:** Update `Access Request` (`ApprovalStatus = Rejected / Expired`, `ApproverComments`); notify Requester.

---

### 7.4 Power Apps Code App (`keyvault-jit-portal`)

Built with **React + TypeScript + Vite + Fluent UI v9** (`@fluentui/react-components`) and deployed via `@microsoft/power-apps-cli` (`pa app push`).

**Screens & Core Components:**
1. **`NewRequestDrawer.tsx` (Raise Request Form):**
   - Mode toggle: `Read Secret` | `Update Secret` | `Create New Secret` (dynamically enabled based on user's `Access Policy`).
   - Searchable `Secret Catalog` Combobox (automatically scoped by Dataverse Team ownership; replaces the fuzzy search in [AutomateKeyVault.ps1](./AutomateKeyVault.ps1)).
   - For `Create`: Vault selector + Scope Group selector + live-validated Secret Name input enforcing policy prefix (e.g., `mon-`) and Azure Key Vault character rules (`[a-zA-Z0-9-]`).
   - Required `Incident / Ticket #` and `Business Justification`.
2. **`MyRequestsDashboard.tsx` (Active & Historical Requests):**
   - Live status badges (`Pending Approval`, `Approved — 12m 40s left to claim`, `Consumed`, `Rejected`, `Expired`).
   - Action button appears **only** when `Status == Approved && now < ClaimExpiresOn`:
     - **`Fetch Secret`** (for `Read`)
     - **`Provide New Value`** (for `Update` / `Create`)
3. **`SecretRevealModal.tsx` (30-Second Ephemeral Viewer):**
   - Executes `Web Crypto` key generation → `KeyVaultBrokerConnectorService.FetchSecret(...)` → local decryption.
   - Displays masked value (`••••••••••••••••`) with hold-to-peek toggle, **Copy to Clipboard** button, Key Vault Version ID, and a **30-second visual progress ring**.
   - Auto-destroys state on timer completion, modal close, or browser tab switch (`document.hidden`).
4. **`SecretWriteModal.tsx` (Encrypted Value Submitter for Update/Create):**
   - Password input + confirmation input (client-side match check, never persisted).
   - Encrypts with Function public key and calls `KeyVaultBrokerConnectorService.WriteSecret(...)`, displaying the newly created Key Vault Secret Version ID for rollback traceability.
5. **`AdminGovernanceView.tsx` (Visible to `SG-KV-Admins`):**
   - **Catalog Sync & Management:** One-click `Sync Metadata from Key Vaults` button + assign `ScopeGroup` / Owner Teams to newly discovered secrets.
   - **Access Policy Manager:** Configure which Entra Group Teams can `Read` / `Update` / `Create` per `ScopeGroup` and `Environment`.
   - **Audit Log Explorer:** Queries the Dataverse **Elastic Audit Table** (`SecretAuditLogsService.getAll`) with filters by Vault, Secret Name, Actor UPN, Outcome, and Date.

---

## 8. Entra ID & Licensing Checklist

### 8.1 Entra ID Registrations Required
1. **App Registration 1 — `kv-jit-broker-api` (Backend Azure Function):**
   - Expose an API: Application ID URI `api://<api-client-id>`, scope `Secrets.Broker` (Admin + User consent).
   - Token configuration: Emit `oid`, `upn`, and optional `groups` claims (v2.0 access tokens).
   - Authorize Client Application: Pre-authorize `kv-jit-broker-connector` Client ID to suppress redundant consent prompts.
2. **App Registration 2 — `kv-jit-broker-connector` (Power Platform Custom Connector):**
   - API Permissions: Delegated permission → `kv-jit-broker-api` → `Secrets.Broker` (Grant admin consent for tenant).
   - Web Redirect URI: `https://global.consent.azure-apim.net/redirect/<connector-name>` (copied from Custom Connector Security tab).
3. **Managed Identity Registration in Power Platform:**
   - Enable System-Assigned Managed Identity on the `.NET 8` Azure Function App.
   - In **Power Platform Admin Center → Environments → Users → App users**, add the Function Managed Identity's Enterprise Application (`Object ID` / `Application ID`) and assign the `KV Broker AppUser` Security Role + `KV Approval Authority` Field Security Profile.

### 8.2 Licensing Notes (12 Team Members)
- **Power Apps:** Power Apps Code Apps + Dataverse + Custom Connectors require **Power Apps Premium** or **Power Apps Per-App** licenses for the 12 users (Per-App plans are typically the lowest-cost option for a single dedicated internal app).
- **Power Automate:** Standard Approvals triggered on Dataverse rows run within seeded Power Apps / Power Automate Premium capacity (or a single Power Automate Process license if using an unattended Service Principal flow owner).
- **Azure:** Azure Function App on **Flex Consumption** (or existing App Service Plan) + existing Azure Key Vaults incurs negligible incremental Azure cost (< $5/month at 12-user volume).

---

## 9. Phased Implementation Roadmap

| Phase | Deliverable | Key Verification Milestone |
| :--- | :--- | :--- |
| **Phase 1: Azure & Entra Foundation** | Bicep template provisioning `.NET 8` Function App, Managed Identity, Custom KV RBAC Role (No Delete) on `dev`/`qa`/`prod` vaults, and the 2 Entra App Registrations | Managed Identity can `GetSecret`/`SetSecret` on `kv-powerautomate-ne-dev` and receives `403 Forbidden` on `DeleteSecret` |
| **Phase 2: Dataverse Solution & Security** | Unmanaged solution `KeyVaultJitAccess` with 3 Standard tables, 1 Elastic Audit table, Field Security Profile on `Status` fields, Pre-Op Plug-in, and Owner Teams | Requester can create `Pending` request, sees only their Team's secrets, and receives `403` attempting to PATCH `Status = Approved` via API |
| **Phase 3: .NET 8 Broker & Custom Connector** | Deploy `.NET 8 Isolated` Function endpoints + Envelope Crypto + register `KeyVaultBrokerConnector` in Power Platform | Test in Custom Connector tester returns encrypted envelope, flips `Approved → Consumed`, and writes denormalized Elastic Audit row |
| **Phase 4: Power Automate Approval Flow** | Cloud Flow wired to Dataverse `Access Request` + Approvals Connector + Teams/Outlook notifications + 4-eyes prod check | Raising a request delivers an Adaptive Card in Teams; clicking Approve sets `ClaimExpiresOn = +15m` |
| **Phase 5: Power Apps Code App** | Scaffold React/Vite Code App (`npx degit microsoft/PowerAppsCodeApps/templates/vite`), bind Dataverse + Custom Connector, implement 30s reveal modal & encrypted writer | End-to-end `Read`, `Update`, and `Create` verified in Dev; Network tab shows zero plaintext secrets; secret clears at `30s` |
| **Phase 6: Catalog Import & Cutover** | Run `SyncVaultCatalog` across `dev`/`qa`/`prod` vaults, map secrets to `Support-Monitoring` & Dev teams, retire direct user Key Vault RBAC & [AutomateKeyVault.ps1](./AutomateKeyVault.ps1) | All 12 users onboarded; Key Vault Diagnostic logs show 100% of data-plane calls originating solely from Function Managed Identity |
