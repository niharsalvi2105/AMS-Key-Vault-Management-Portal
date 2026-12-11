# Prototype limitations

- Every identity, credential, bot, value, policy, and event is fictional. Never enter real secrets, tickets, or tenant information.
- The sign-in and password-reset screens imitate Microsoft Entra UX for demo purposes. They perform no real Microsoft authentication, password reset, MFA, consent, or account operation.
- The persona selector is not Entra authentication. Users, assignments, division scoping, bot scoping, approvals, and authorization checks are simulated in client-side code and browser storage; they can be edited or bypassed.
- The demo models three divisions (CF, SC, CNO), one lead per division, tower and lead developers, bot-scoped AME monitoring, and a team-specific first-responder approval pool. The requester is excluded from their own approval pool. These are demonstrations only, not Dataverse security roles or Power Automate approvals.
- Division Lead Instant Read is modeled for credentials mapped to that lead's division. It skips the request/approval path and writes a local `LeadDirectRead` event. Lead Create/Update still use the standard simulated approval path.
- AME visibility and Read requests are modeled through explicit user-to-bot and bot-to-credential links. AME does not receive broad division membership and cannot request Create/Update in the demo.
- Claim expiry and single-use behavior are browser-local, not an atomic Dataverse transaction. The 15-minute window and approval outcome can be modified in local storage.
- Read displays a deterministic synthetic placeholder, never a secret. The display clears on timeout, tab hiding, window blur, persona switch, or close; clipboard history may retain copied content. JavaScript cannot guarantee memory zeroization.
- Write inputs are collected after simulated approval and discarded on submission, dialog close, tab hiding, or window blur. They are never stored, sent, encrypted, or written to Key Vault. Simulated writes update only catalog/version metadata.
- Audit entries, policy changes, credential mappings, and AME bot assignments are local and editable, not immutable evidence. The admin controls demonstrate mapping behavior only; metadata sync and cloud administration are not connected.
- Azure Key Vault, Dataverse, Power Automate, the custom connector, envelope encryption, managed identity, and Azure Functions are not implemented. Do not use this prototype to access or change real credentials.
- This prototype uses its own `kone-jit-portal.demo.v5` browser storage key; previous demo data under older keys is not migrated or removed.

## Production integration boundary

The supplied technical design is a draft and requires architecture, security, and platform-owner review. The browser-side models and checks are not a production API contract or authorization implementation.

1. Confirm tenant/environment access, licensing, division leads, approvers, user and bot assignments, production isolation, audit retention, networking, and security approval. Finalize the Dataverse schema and protected decision fields.
2. Implement identity stamping, immutable request scope, division/bot authorization, independent approval routing, server-calculated expiry, revocation, and emergency controls in trusted services. Never rely on the demo persona selector or browser storage.
3. Implement environment-isolated broker APIs and delegated connector authentication. Resolve vault targets server-side from an allowlist and use conditional Dataverse claims before any Key Vault operation.
4. Review and implement the approved envelope encryption/key-management design. For uncertain writes, persist execution intent and reconcile against Key Vault version evidence; do not blindly retry.
5. Test synthetic identities and values for cross-division and unassigned-bot denial, self-approval denial, duplicate concurrent claims, expiry/revocation, production isolation, uncertain-write recovery, and sensitive-data absence from logs before any real-secret pilot.
