# KONE Team Key Vault Access Portal

A small-team prototype modeled on the supplied portal screenshots. It covers Home, Request a read, Request a write, My Requests, Approvals, Manage Grants, and Activity Log for one fictional team vault and one synthetic bot from another internal team.

## Run and verify

Requires Node.js 24 and npm.

```powershell
npm install
npm run dev
npm test
npm run lint
npm run build
```

The Reader / Writer / Admin / Bot Owner selector is a demo role switch, not authentication. All users, bot references, secret references, grants, requests, and activity are fictional and stored in this browser only.

## Secret-value handling

This version makes no Azure or bot calls. Cross-team read requests need both the selected bot owner and portal admin to approve; approval creates a 30-day demo grant. Fetch actions show only a synthetic placeholder for up to 30 seconds; it can be copied during that window but is not a real credential. Closing the reveal removes it from the UI, but cannot clear browser or operating-system clipboard history. The write form's masked input is discarded on submit; its value is never placed in app state, localStorage, requests, or activity. Do not enter real credentials.

The existing Power Apps Code App/Vite setup is preserved, but no cloud connection, authorization, or deployment is configured.
