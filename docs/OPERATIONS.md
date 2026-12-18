# Deployment and operations

The web build is a same-origin static Next.js export plus a Cloudflare module Worker. There is no Next server. See README for local setup. This branch does not reconfigure the old site. These commands assume a POSIX shell at repository root, Node 24.22.3, npm 11.19.1, Wrangler 4.176.0 and a working curl installation.

## Configuration

|Name|Scope and source|Set it securely|
|---|---|---|
|DB|D1 binding for each target|Use the matching database UUID in wrangler.jsonc. Never point local at live storage.|
|ASSETS|Worker static assets|out after npm run build. Binding and worker-first routes are configured.|
|VYORA_PUBLIC_URL|Exact HTTPS web origin, no path or trailing slash|Set per environment in wrangler.jsonc. Local uses http://localhost:8787.|
|VYORA_SETUP_DIGEST|Worker secret, lowercase SHA-256 hex over the exact high-entropy code without a newline|Use the provisioning snippet below. It is not the code.|
|VYORA_LOCAL_SETUP|Optional local input to npm run setup only|Random 32 bytes in hex. Omit to generate automatically. The local code and digest are ignored by Git.|
|VYORA_GOOGLE_CLIENT_ID|Public Web OAuth client ID, digits followed by a hyphen and identifier ending in .apps.googleusercontent.com|Google Auth Platform → Clients. Set on Worker through dashboard or Wrangler secret. No client secret.|
|VYORA_OWNER_EMAIL|Externally verified owner address for a password owner|Managed Worker secret. Verify control out of band first. An existing verified Google owner takes priority.|
|VYORA_MAIL_FROM|Verified Resend sender including domain|Set in Worker secrets. Avoid using a member address.|
|RESEND_API_KEY|Restricted sending-only Resend API key|Managed Worker secret only. Configure with sender.|
|VYORA_MAIL_ENCRYPTION_KEY|32 secure random bytes as 64 lowercase hex digits|Independent secret for owner-entered Resend credentials. Back it up securely. Rotation requires reconnection.|
|VYORA_INITIAL_RESEND|Optional one-hour server import for a previously tested Google owner|JSON object with ownerId, email, key and acceptedAt (Unix seconds). Only for an approved owner with no preference. Remove promptly. Prefer direct managed settings.|
|NEXT_PUBLIC_GYM_ORIGIN|Public native HTTPS API origin|npm run mobile reads production by default. Override for a staging build. Never put credentials in NEXT_PUBLIC variables.|
|CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN|CI account ID and limited token|Set as environment variable and environment secret respectively. Keep local credentials in a credential manager. No tokens in .env.example.|

## Release process

1. Select the intended account in Cloudflare Dashboard. Under Workers & Pages compare existing Worker names, compatibility flags and the workers.dev subdomain. Under Storage & databases → D1 verify names and IDs. The supplied configuration targets the isolated deployment described in RELEASE.md. For any other account, replace the names, origins and database IDs first. CLI authentication and the ChatGPT connector are separate. Use a scoped token with Workers Scripts Write and D1 Write for only the intended account. No DNS or billing permissions are needed. Check identity with `npx wrangler whoami`.
2. For a new target only, create the two separate databases. For this release they already exist. In wrangler.jsonc put each returned id in the matching env block. Keep DB as the binding and drizzle as migrations_dir. Never reuse an unrelated database. Local migration commands operate on .wrangler/state only.

```sh
npm ci
npm run setup
npm run migrate
npm run typecheck
npm run lint
npm test
npm run audit:assets
npm run build
npx playwright install chromium
npm run e2e
npx wrangler d1 list
# Only if not already provisioned, with names matching the intended config
npx wrangler d1 create vyora-v2-staging
npx wrangler d1 create vyora-v2-production
```

3. For a new deployment only, dry-run, inspect the planned bindings, migrate and deploy. Without a setup digest activation fails closed. Do not rotate an existing provisioned code unless recovering an unclaimed installation. The release script repeats the dry run and pending migrations automatically, then deploys the revision and checks the URL. For an existing database record a backup and bookmark **before** applying migrations.

```sh
target=staging
npx wrangler deploy --dry-run --env "$target"
npx wrangler d1 migrations list DB --remote --env "$target"
npx wrangler d1 time-travel info DB --env "$target"
umask 077
mkdir -p .local
npx wrangler d1 export DB --remote --env "$target" --output ".local/$target-before.sql"
npm run staging
```

Keep exports encrypted outside the application and off shared runners. They contain account key material. Test an upgrade on a disposable copy first. The default SQL migrations are additive. A pre-existing ledger from another migration manager requires a schema comparison, not a reset.

4. Provision a fresh one-use code locally on an administrator's trusted workstation. Use a password manager for the raw code. This creates a private file and streams only its digest to managed secrets. Do not put the code in a URL, issue or command argument. Do not run it on this release if you have the original code.

```sh
target=staging
umask 077
mkdir -p .local
node -e "require('fs').writeFileSync('.local/'+process.argv[1]+'-owner-code',require('crypto').randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})" "$target"
node -e "process.stdout.write(require('crypto').createHash('sha256').update(require('fs').readFileSync('.local/'+process.argv[1]+'-owner-code')).digest('hex'))" "$target" | npx wrangler secret put VYORA_SETUP_DIGEST --env "$target"
npx wrangler secret list --env "$target"
```

At /gym-owner enter the code from the private file, choose a unique username and a long password. Check ordinary login, then check that setup is closed. Remove the digest after activation if desired. Changing a secret creates a new Worker version. Never reopen the bootstrap after account loss. A deployment administrator must verify the gym owner's identity, back up D1, test a recovery on a clone, then atomically replace salt, verifier and password_hash for the exact existing password owner and revoke sessions. Use worker/security.ts verifier with a new salt and version 2. Preserve id, vault and bootstrap. Provider-only owners recover with Google. Do not send credentials in support messages.

### Google configuration

In the intended Google Cloud project open Google Auth Platform. Complete Branding, verified support address and developer contact. Choose the appropriate Audience and add test users during testing. Use only basic identity scopes openid, email and profile. Under Clients create a **Web application** and add these exact authorized JavaScript origins for their corresponding environments. Prefer separate projects for staging and production.

|Environment|JavaScript origin|
|---|---|
|Local|http://localhost:8787|
|Staging|https://vyora-v2-staging.manideep-reviews.workers.dev|
|Production|https://vyora-v2-production.manideep-reviews.workers.dev|

There are **no authorized redirect URIs** for this GIS popup implementation. The JavaScript callback posts the signed credential to /api/gym/googleFinish on the current origin. Do not register that POST route as a redirect. If Google rejects a shared hosting suffix, configure an owned domain with approval before registering the final origin. For local GIS put its public ID in .dev.vars. For each target run `npx wrangler secret put VYORA_GOOGLE_CLIENT_ID --env staging` with the correct target or use Worker → Settings → Variables and Secrets → Add. Authorize no secrets in source. Android and iOS app identifiers are app.vyora.gym. Both use the external browser Web client, no embedded Google login and no native confidential secret. For future direct native SDKs create separate Android (package plus signing SHA-1) and iOS (bundle ID) clients and add independent audience validation first.

Verify cancellation, script blocking and a new test subject in a separate browser profile. Approve from Profile → Manage members. The waiting browser should enter automatically. Verify decline using a different disposable identity. Check disabling, logout and lost connectivity. Keep the owner queue available if email is off.

### Optional alerts

Only after explicit permission, verify the owner inbox and a sender domain in Resend. Copy the exact SPF, DKIM and return-path records from Domains into the approved DNS zone, reconciling existing SPF. Wait for provider verification. Do not guess DNS values. Put RESEND_API_KEY, VYORA_MAIL_FROM and VYORA_OWNER_EMAIL in Worker secrets. The alternative owner-managed key needs VYORA_MAIL_ENCRYPTION_KEY. FormSubmit needs opt-in and confirmation of its activation email. Use Profile → Manage members → Email alerts to consent. These controls send real mail. Check provider acceptance, delivery events and inbox separately. Stop retries if rate limited. Disconnect if unwanted. No real test email is part of the automated suite.

### Promotion

- Check the staging URL with the smoke command below, verify TLS in a clean browser, deep links, at least one complete workout, encrypted refresh, backup download, restoration and cached offline shell. Compare the staged D1 schema and a disposable upgrade. Rehearse switching back to a known compatible staging version and forward again. See release evidence for tests still open.
- In GitHub Settings → Environments configure separate staging and production secrets. Restrict deploy branches and require a production reviewer. Enable branch protection and review changes to release code. Untrusted PRs only run the verification workflow without deployment credentials. Manual release dispatch needs the workflow present on the default branch. Do not merge merely to enable it. Until then use the authenticated release scripts. Verify the commit hash, retain the deployment and version IDs, and avoid deploying over changes made externally.
- For an approved new production target, repeat the backup, dry-run and database checks above with target=production, then run the following. Never clone the staging test accounts into production. Existing installations must first rehearse the origin migration in DATA.md.

```sh
node scripts/smoke.mjs https://vyora-v2-staging.manideep-reviews.workers.dev
npm run production
node scripts/smoke.mjs https://vyora-v2-production.manideep-reviews.workers.dev
npx wrangler deployments list --env production
```

For a future approved domain, add it under Worker → Settings → Domains & Routes → Custom Domain. Review proposed DNS changes and TLS issuance before cutover. Record previous routes and TTLs. Register Google and set VYORA_PUBLIC_URL to the exact final origin. Rebuild mobile clients. Keep the prior host until member migration is confirmed. Do not redirect an origin before exporting its storage.

### Monitoring and rollback

Check Worker metrics daily during rollout. Investigate repeated 5xx, 1102, latency spikes and elevated 401/403/429 counts by route. Check D1 usage, provider delivery codes and reports of device save warnings. Use aggregate counts and timestamps only. Do not log POST bodies, identity headers, account objects, cookies, emails, Google claims, readings or backups. Worker request logging is not enabled by the app. Client storage failures stay visible locally. Manually escalate persistent incidents to the deployment administrator, pause promotion, retain sanitized incident notes for 14 days and revoke exposed keys. Remove expired challenges and sessions during normal login. Access records persist until authorized administration. Disabling does not erase history. Pending requests and decisions have no automatic deletion. Set a gym-specific deletion policy and verify identity before removal. Keep only required encrypted exports for a defined recovery period and destroy obsolete copies. FormSubmit may retain submissions up to 30 days.

```sh
npx wrangler deployments list --env staging
npx wrangler versions list --env staging
npx wrangler rollback "$GOOD_VERSION" --env staging --message "Restore last verified version"
node scripts/smoke.mjs https://vyora-v2-staging.manideep-reviews.workers.dev
```

Select the Worker **version ID**, not the deployment ID. The dashboard equivalent is Deployments → compatible version → Rollback. For production substitute the correct target and verified origin. A Worker rollback restores that version's assets and bindings but not D1 rows, DNS or external credentials. Prefer a forward fix for an additive migration. In a data incident stop writes, preserve a fresh export and bookmark, restore a disposable copy and check counts and foreign keys. A live restore requires explicit authorization and reconciliation of changes made since the bookmark. Never drop the database. Return to the old origin and DNS configuration only under approved change control. Close tabs after workouts finish to activate the new service worker. For cache trouble unregister the Vyora worker and remove only vyora- caches, then revisit online. Never clear IndexedDB or site data as a cache fix.

### Limits and sources checked

Free Workers include 100,000 dynamic requests daily and a 10 ms CPU budget per invocation. Password checks are the most important CPU risk. Static delivery through the assets router avoids charging a Worker invocation for every image. D1 Free allows ten databases, 500 MB each, 5 GB total, 5 million rows read and 100,000 written per day, and seven days of Time Travel. Polling, large lists and password verification can reach limits. Review usage before enabling paid plans. Email, custom domains, developer accounts, signing and store distribution may incur additional charges. No billing changes are needed for the current deployment.

- https://developers.cloudflare.com/workers/wrangler/configuration/index.md
- https://developers.cloudflare.com/workers/static-assets/index.md
- https://developers.cloudflare.com/workers/platform/limits/index.md
- https://developers.cloudflare.com/d1/platform/limits/index.md
- https://developers.cloudflare.com/d1/get-started/index.md
- https://developers.cloudflare.com/workers/platform/pricing/index.md
- https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/index.md
- https://developers.cloudflare.com/workers/authorization/workers/index.md
- https://developers.cloudflare.com/workers/wrangler/environments/index.md
- https://nextjs.org/docs/app/guides/static-exports
- https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
- https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid
- https://capacitorjs.com/docs/getting-started
- https://resend.com/docs/api-reference/emails/send-email
- https://formsubmit.co/documentation
- https://developers.cloudflare.com/workers/runtime-apis/web-crypto/index.md
- https://developer.android.com/health-and-fitness/health-connect/get-started
- https://developer.apple.com/documentation/healthkit
- https://developers.cloudflare.com/workers/static-assets/direct-upload/index.md
