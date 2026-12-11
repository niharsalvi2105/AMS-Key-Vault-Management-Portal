# EA Credential Broker — local flow prototype

This React/Vite prototype demonstrates the proposed Key Vault JIT request and approval flow with fictional users and metadata. It has no Azure, Dataverse, Power Automate, connector, or Key Vault integration. All role switching and authorization checks are local demo behavior, not a security boundary.

## Run locally

Requires Node.js 24 and npm.

```powershell
npm install
npm run dev
npm test
npm run lint
npm run build
```

## Walk through the demo

1. Start on the Microsoft-style sign-in screen. Choose **Ashutosh Gawade (`ashutosh.gawade@kone.com`) · Tower Developer · CF** and select **Sign-in with Microsoft**. The demo uses the Nihar AME account as `niharjanardan.salvi@kone.com` and Ashwini as `ashwini.agadiramachandra@kone.com`. This is a fictional Entra sign-in experience; no password or tenant is accepted.
2. The seeded `KVR-1001` update is waiting in the approval pool. Submit a read request to see the normal request path.
3. Switch to **Rohan Kunjir · Division Lead · CF**, **Sushmita Talukdar · Division Lead · SC**, or **Kirthika S · Division Lead · CNO**. Open **Catalog** and use **Instant Read** on an own-division credential; it skips the approval request, records `LeadDirectRead`, and displays a synthetic placeholder for 30 seconds.
4. Switch to **Senthilkumar S · Key Vault Admin**, **Ashwini Agadi · Team Manager**, **Gul Ansari · Product Owner**, or an eligible Division Lead. In **Approvals**, the request appears only for eligible responders. The first valid decision wins; the requester cannot approve their own request.
4. Switch back to the requester and claim an approved action within 15 minutes. Reads show only a deterministic `DEMO-ONLY` value. Update/Create collect a fictional value after approval, discard it immediately, and change only simulated version/catalog metadata.
5. Switch to the **AME Monitor** persona. The catalog shows only credentials linked to its assigned bots across CF and SC; AME requests are read-only.
6. As the demo Key Vault Admin, use the local **Catalog** mapping controls to change a credential's division/bot links or Taylor's monitored-bot assignments, then switch personas to see visibility change. Inspect **Policies** and **Audit log**, or reset the local demo.

The overview screen summarizes the manual division/bot mapping, scoped request, four-role first-responder approval, one-time claim, 30-second display, and audit stages.

## Safety and limitations

Use fictional values only. See [Prototype limitations](docs/limitations.md) for what the prototype simulates and the production integration boundary. The architecture references are design inputs; this demo does not provision resources or authorize real access.
