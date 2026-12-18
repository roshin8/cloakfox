# IP preconnection gate implementation plan

**Goal:** Check container public-IP lookup results before a protected top-level website request can connect, retaining the original method/body until a clear result or explicit user choice.

**Architecture:** A parent-process `http-on-modify-request` observer suspends eligible document channels before `OnBeforeConnect`. A separate native warning window keeps the original channel intact. Diagnostic tabs and background lookup channels cannot recurse. In strict warning mode, speculative connections/prefetch are disabled through temporary default-pref locks, restored when the mode is disabled. Existing notification mode remains report-only.

**Scope and constraints:** Firefox 159 active checkout; native container origin attributes; no page injection; no automatic continuation on lookup failure; exact held-request continuation; new-route continuation must redirect/rebind the same request and preserve POST. Private windows retain their existing exclusion. Public-IP echo results still do not prove destination-specific proxy routing.

- [x] Reproduce first destination TCP connection before the warning using a local counted server.
- [x] Add isolated channel-gate tests: suspend/clear/conflict/unknown, exclusions, cancellation, route changes, exact continuation and speculation preference restoration.
- [x] Implement gate module and integrate held warning contexts with existing warning UI.
- [x] Verify actual zero target sockets/HTTP requests before conflict decision, and native GET/POST continuation, redirects, changed routes, unknown checks and speculation with local fixtures in both lookup modes.
- [x] Review the scoped diff, install only tested Cloakfox resources, refresh startup caches, and verify the installed app in a disposable profile.
