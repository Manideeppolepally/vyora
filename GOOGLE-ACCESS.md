# Google membership in Vyora

### Rotating a sending key

In Membership requests → Email alerts → Replace Resend key, enter a new sending-only key and select Test and replace key. Vyora keeps the current sender if the new test fails. After a successful test, revoke the old key in Resend. Check the delivery event in Resend's Emails view if a message is missing.

### Optional first deployment

With explicit authorization from the verified gym owner, a site administrator can initialize the encrypted sender after Resend accepts a test to that same address. Use a temporary server secret named VYORA_INITIAL_RESEND containing a JSON object with ownerId, email, key and acceptedAt (Unix seconds of acceptance). It expires after one hour. The worker initializes only an empty preference for the matching approved Google owner. No values are read from the client. Verify the saved preference, then remove the temporary secret and redeploy. An existing preference, including a disconnection, is never overwritten by this initialization.

### Setup and access

Use a Web application client in Google Cloud. Set the exact public origin under Authorized JavaScript origins. Google Identity Services returns a signed ID token through a popup. Keep secrets out of source, browser storage and logs.

If FormSubmit does not respond, the signed-in owner can open Email alerts → Connect Resend. Register with the same address as the verified owner and use a sending-only key. Vyora uses the Resend test domain to send to that account’s own email address. A successful test enables alerts and stores the sending key encrypted with AES-GCM. The encryption key is a separate site secret named VYORA_MAIL_ENCRYPTION_KEY. Provision 32 random bytes as 64 hex digits. Changing this key requires reconnecting the sender. Disconnecting deletes the stored encrypted key. The recipient stays fixed to the verified owner. Provider acceptance does not guarantee inbox delivery.

Set VYORA_PUBLIC_URL and VYORA_GOOGLE_CLIENT_ID in the site environment. Public registration can only request membership. It cannot claim an owner account. No pending request receives a workout session. The owner uses Log in with Google and opens Profile → Membership requests, or visits /?review=members#settings. The review link alone never gives access. After approval, members use Log in with the same Google account. Vyora uses the verified Google subject to identify each account across sessions. An email match cannot implicitly link an existing password account.

Email alerts are off by default. In Profile → Membership requests, the signed-in Google owner can review the FormSubmit disclosure and explicitly opt in. The owner then confirms the activation email and can send a test. The server uses the verified owner address and ignores any recipient supplied by the browser. FormSubmit receives the owner address, generic message and review link. It can store submissions for up to 30 days. No applicant identifiers, session credentials or approval tokens are sent. Turn off alerts in the same screen.

The managed Resend option uses RESEND_API_KEY and VYORA_MAIL_FROM on the server. It takes precedence when configured. For a gym that uses password access, set an owner inbox or VYORA_OWNER_EMAIL as well. The dashboard works independently of email delivery. Messages include a link to the pending queue. Viewing it cannot grant membership. Only an authenticated owner can approve or reject a request. Delivery acceptance is distinct from inbox receipt.

Run npm test on Node 22.18+ for the login, membership and account tests. They use in-memory SQLite, a temporary signing key and a simulated sender. A Google origin check and a real browser sign-in are separate deployment checks.
