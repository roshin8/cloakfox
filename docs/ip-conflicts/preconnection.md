# Check before the website connects

When IP conflict checking is enabled and the response is Warning, Cloakfox holds
eligible top-level HTTP(S) requests before their transport starts. The observer
runs at `http-on-modify-request`; Firefox 159's `ContinuePrepareToConnect` calls
`CallOrWaitForResume(OnBeforeConnect)` immediately afterward. Native connection
and cache handling cannot continue while the channel is suspended.

The original native channel stays alive under a separate chrome warning window.
This preserves its method, upload stream, referrer, container and history handling.
A complete clear IPv4/IPv6 comparison resumes it; a conflict or unknown/partial
lookup keeps it paused. Continue once approves only that channel. Closing the
warning cancels the request and balances the suspension. A changed route uses
`redirectTo` to create a native same-URI replacement with method preservation;
its grant checks the old channel, replacement URI/method and current route epoch.
Other redirects are independently checked.

More options also offers **Temporarily allow**, with a duration of 0.25–168 hours
in 15-minute increments (one hour by default). The allowance covers the warning
hostname and its subdomains only in that container. It stores the hostname,
container ID and absolute expiry locally, so restarting does not extend it.
Expired or malformed allowances are removed when checking the next navigation;
after expiry the normal preconnection gate applies again. Existing connections
are not disconnected. Permanent website/container/IP exceptions remain separate.

Normal speculation is suppressed with a temporary locked default of zero for
`network.http.speculative-parallel-limit`. Early Hints preconnect, prefetch,
predictor and DNS prefetch are also disabled while strict warning mode is active.
The guard preserves user values and prior lock states. Notification mode remains
report-only. Existing private-window exclusions and explicit exceptions remain.
Network link/offline changes invalidate lookups and the gate's route epoch.

Validation uses disposable profiles and local servers. The socket-counting probe
observes zero destination TCP accepts and zero requests before the warning for
HTTP, TLS and a redirected hostname. It verifies a single original GET/POST after
approval, original POST body after a route change, blocked unknown lookups,
hidden-tab lookup exclusion, and automatic continuation after clear results.
It also checks the actual timed-allow button, invalid duration rejection,
original POST preservation, subsequent navigation, expiry blocking and persistence
across a real restart.
Unit coverage also checks cancelled/stale navigations, exact-channel auth retries,
redirect-verifier delegation and restoration of speculation preferences.

These checks compare echo-service measurements with recorded same-host visits.
They still do not establish the destination-specific egress of arbitrary proxy
rules. This is a navigation gate, not a firewall for already-running pages,
workers or unrelated background requests. Native runtime validation is macOS
arm64 with HTTP/1.1/TLS fixtures; HTTP/2 and HTTP/3 were not separately exercised.
