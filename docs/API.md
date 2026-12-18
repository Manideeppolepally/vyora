# Account API

All paths are POST /api/gym/{action}. Send a JSON object up to 185,000 bytes with Content-Type application/json and X-Vyora-Client set to 1. The browser uses same-origin credentials. The Worker compares the request URL and Origin with VYORA_PUBLIC_URL, rejects cross-site requests, requires a custom header and does not answer CORS preflights. The only accepted originless requests are non-browser-style requests with the explicit header. Native HTTP omits Origin and cookies and adds X-Vyora-Native set to 1 and X-Vyora-Session with its in-memory bearer. TLS is required outside localhost.

Protected requests include account, the exact ID from the current session. Owner includes the owner role check. A user response is private to the authenticated principal. It contains id, username, role, name, photo, google and a 64-hex-character vault key. Never log it. No account list includes this key. The web response sets a Secure, HttpOnly, SameSite=Lax, Path=/ __Host-vyora cookie. Only native success responses additionally return token. Session duration is 2,592,000 seconds. Waiting cookies have a separate purpose and last 86,400 seconds.

|Action|Caller and additional input|Success (200 unless noted)|
|---|---|---|
|activate|Public once. code, username, password|user and new session. Wrong code 403, sealed 409|
|login|Public. username, password|user and session, incorrect or disabled 403|
|logout|Current session or proof. Empty object|ok true, revoke and clear cookie, repeatable|
|session|Public. Empty object|user or null, activated and google booleans|
|check|Signed in|ok true or 401|
|googleStart|Browser. intent continue (default), login, join, nativeJoin or nativeLogin|clientId, nonce for ten minutes. 503 if unconfigured|
|googleFinish|Browser. credential issued by GIS|user or stage pending with sent flag, denied, unknown, paused, or device with code|
|googleCode|Native only. code from approved browser nativeLogin|user and token. Single-use, 120 seconds|
|membershipStatus|Waiting browser. Empty object|stage idle, pending, denied or paused, or user and session once. A racing tab checks session again|
|joinRequests|Owner|requests (oldest 100 pending request_id, email, created_at, notified), inbox, delivery, provider, configured, senderSetup, detail|
|reviewRequest|Owner. id is request_id, decision approve or decline|ok true. Duplicate or conflicting review 409|
|create|Owner. username and password|201 ok true. Duplicate 409|
|members|Owner|members containing id, username, name or Google email, enabled, google|
|reset|Owner. member id, password|ok true. Revoke sessions. Google accounts rejected|
|access|Owner. member id, enabled boolean|ok true. Revoke sessions and waiting credentials. Cannot target owner|
|profile|Signed in. name up to 35 chars, photo as empty string or base64 JPEG data URL at 320 × 320, at most 180,000 characters|name, photo|
|password|Signed in password account. current, password|ok true. Rotate verifier and revoke other sessions|
|ownerAlerts|Owner. operation off, setup, test or connectResend. Consent required below|ok and provider result accepted, confirm or failed where relevant|
|requestInbox|Owner. email matching the verified address|ok true. No arbitrary recipients|

Safe request examples for session, start and review follow. Replace symbolic IDs only inside an authenticated client.

```json
{}
```
```json
{"intent":"continue"}
```
```json
{"account":"owner-id","id":"request-id","decision":"approve"}
```

Use 3–32 lowercase letters, digits, dots, underscores or hyphens starting with an alphanumeric character. Usernames are case insensitive. Passwords use 10–128 characters. The Google subject is authoritative even if the inbox changes. A denied subject stays denied. The legacy login intent checks existing identity, continue requests access when new. Join variants use the unified flow. Popup ID-token login uses no authorization-code redirect or client secret. Phone codes are separate one-use handoffs, never Google authorization codes.

Consent values are formsubmit-owner-alerts-v1 or resend-owner-alerts-v1 according to provider. connectResend additionally requires sendingKey and Resend consent. Use a sending-only key. A managed sender is configured on the Worker. Provider calls time out after 6.5 s. Tests and setup are limited to one per minute. Failed pending alerts can retry on new verified sign-ins, at most three submissions spaced ten minutes apart. Resend uses an idempotency key. FormSubmit can still duplicate an uncertain delivery. No applicant identity goes to the transport. The in-app queue remains authoritative.

Every API response is private and no-store. Failures return an error string and null user. 400 means invalid fields or payload, 401 means lock and sign in, 403 means wrong identity, permissions or origin, 404 means invalid operation or member, 405 means method or header mismatch, 409 means reload authoritative state, 429 means wait for the rate window, 503 means service or configuration unavailable. Do not blindly retry credential exchange or writes. Check session or queue after a lost response. Pending polls begin at 2.5 seconds and back off to 30 seconds, suspend while hidden and stop on decision or unmount.
