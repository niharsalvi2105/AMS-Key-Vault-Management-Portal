# Team portal demo limitations

- One fictional team vault and one bot owned by a second fictional internal team are represented. Sample names and secret references are synthetic.
- The Reader, Writer, Admin, and Bot Owner selector is a UI simulation, not identity verification or authorization.
- Cross-team read requests require simulated approval from both the bot owner and portal admin, then create a 30-day browser-local demo grant.
- Fetch, write approval/completion, grant creation, renewal, and revocation update only browser-local demo metadata. Fetch displays a synthetic placeholder for 30 seconds; no live secret or bot is contacted. The placeholder can remain in clipboard history after copying.
- Browser localStorage is user-editable and is not a trusted system of record.
- Azure Key Vault, Entra ID, and Power Platform are not connected. Do not enter real credentials or tenant data.
- A production version would require authenticated users, server-side role checks, a secure backend, audited Key Vault access, and security review.
