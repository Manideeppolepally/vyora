# Vyora web release • 18 December 2026

The web app was deployed to two new Cloudflare Workers. Each has its own D1 database. The original hosted site and the main branch at 5cf0ee1a7d644e3fe6120c87455794c02d3a401d remain in place. The release left production empty for a separate owner handover. There was no DNS change, live member transfer, mail send, billing change or store publication.

**Production owner setup is complete.** After the release, the deployment administrator provisioned the owner account with the one-time activation code. Verification included a fresh login, the owner-only member list and approval queue, and logout followed by a rejected session check. D1 confirmed one enabled owner and a closed bootstrap. Use [ordinary sign-in](https://vyora-v2-production.manideep-reviews.workers.dev/#today) for this deployment. The [provisioning procedure](OPERATIONS.md) applies to fresh installations. Preserve the existing identity and vault for recovery.

|Deployment|Live check and revision|
|---|---|
|[Production](https://vyora-v2-production.manideep-reviews.workers.dev/#today)|Cloudflare deployment 9fc76a79-d79c-410f-8dfb-75d72a8c375e at 18:59:53 UTC, 100% on version 8895b8c2-91e4-4812-88b0-ece27b6dc3af. DB, ASSETS, exact origin and managed setup digest confirmed.|
|[Staging](https://vyora-v2-staging.manideep-reviews.workers.dev/#today)|Deployment cb143f8a-6566-43a5-856d-7479c34f2eaa, version 2e9e5eb1-023e-48ef-87de-542eb553700a. Synthetic owner and one disabled synthetic member. Zero remaining sessions after checks.|
|[Deployed application](https://github.com/Manideeppolepally/vyora/commit/b4f85a106acd0e45f19d4c9c3cf527b07068e649)|b4f85a106acd0e45f19d4c9c3cf527b07068e649, also read back from production deployment metadata. A clean checkout supplied both sites. Later branch commits add verification and documentation without changing the app.|
|Build identity|Next 16.5.3 using Webpack, React 19.3.1, Node 24.22.3, npm 11.19.1, Wrangler 4.176.0, compatibility date 2026-12-16. Live shell vyora-shell-81bf5a21eeb96f23.|
|Visitor checks|HTTPS root, /#today, /gym-owner, /gym-owner/, /?review=members#settings, /?phone=1, application chunk, CSS, fonts, planner, sign-in photo, exercise imagery, service worker, manifest and anonymous API. The review and phone URLs opened sign-in. No Google credential callback was exercised on a live site.|
|Delivery checks|262 of 262 files matched the deployment directory byte for byte on **each** host, 6,088,550 bytes per host. This checks root, JavaScript, CSS, fonts, app manifest, icons and images. Worker dry run 38.19 KiB, 14.22 KiB gzip. Main page chunk 99,245 bytes before transport compression.|
|Database|Pre-migration recovery bookmark recorded for the new empty production D1. Applied 0000 through 0004 and verified migration ledgers in each environment. Production had zero members, requests and sessions after anonymous checks. No real records or legacy database were needed.|

## What the checks establish

Tested means the listed cases passed. Other controls in a group may still need manual review. Local identities and fake mail were confined to tests. Live D1 validation used password accounts on staging. Initial production checks were anonymous. The owner handover checks above followed activation.

|Area|Status|Evidence or remaining work|
|---|---|---|
|Launch, routing, phone and desktop|Tested in Chromium|Dawn delayed resume with focus protection, hash entry, 320 × 640, 375 × 812, 740 × 370 landscape, 768 × 1024, 1366 × 850 and enlarged root text. See [screenshots](evidence/).|
|Slow loading and keyboard|Tested sample|With planner blocked, 160 ms simulated latency and 190,000 bytes/s down, a 320 px Chromium page reached first contentful paint in 1.008 s and usable login after 3.209 s. Tab went from username to password. This test used the initial deployment. A single lab run cannot predict other networks.|
|Accounts, RBAC, migrations and expiry|Tested locally and on staging|SQLite fresh and v1 upgrade fixtures, activation race, legacy password upgrade, reset, expiry, limits, revocation, native-code reuse. Staging activation, login, member creation, search, disable and role visibility, logout then 401, password rotation with stable identity and vault.|
|Google request, approval, automatic entry|Implemented and fixture-tested. Live provider blocked|Temporary RSA signing key and simulated GIS in separate browser contexts. Nonce, bad claims, decline, repeated requests and competing decisions tested. The Google Cloud sign-in required for project access and origin registration is outstanding. Google is visibly unavailable until configured. No confidential OAuth secret belongs in the browser.|
|Owner alerts|Implemented and fixture-tested. Live delivery deferred|Fake provider failure, request preservation and inbox checks. No sending credentials, owner inbox or domain verification provisioned. In-app queue remains available.|
|Exercises and planning|Implemented, selected flows tested|72 IDs and descriptions, 144 position files, 238 audited media files. Bench search, both positions, editing, rest fill and saving the week exercised. Every illustration was checked for valid mapping and decoding, without medical or coaching certification.|
|Workout, history and progress|Tested|Bench at 60 × 10, 65 × 8, 70 × 6, pause, reload, resume, review, persist, history and chart. Three sets, 24 reps, 1,540 kg and 84 kg estimated max. Incomplete, 15-rep, 75 × 8, ties and running maxima covered. Hosted staging checked 60 × 10, recovery and 600 kg result.|
|Activity and settings|Implemented, selected flows tested|Daily entry, persistence, CSV validation, overlap, synced zero, unit handling and calendar tests. Browser manual readings work independently of health permission.|
|Device encryption, backup and recovery|Tested with synthetic data|Encrypted fallback, quota errors, corrupt copies, stale tabs, wrong account, wrong secret, invalid backup, confirmed import and reload. Hosted staging exported, cleared and restored a member reading. The final staging release also opened an original-format encrypted reading, saved an edit and verified the upgraded reading after reload. The stale fallback was gone.|
|Moving origins|Rehearsed, live transfer deferred|Disposable localhost and 127.0.0.1 origins shared the same test account database. An unlocked offline edit survived export, confirmed import into empty storage and both reloads. Existing users must retain the original identity and key. No live domain or member cutover.|
|Offline and reminders|Tested in part|Chromium service worker controlled staging and production and restored locked entry offline. Fresh login requires network. Cache cleanup and notification click to /#today ran in a simulated service worker. Calendar and notification delivery by operating systems remain unverified.|
|Android|Debug build verified|Capacitor sync, Kotlin and Health Connect plugin compiled. APK v2 signature verified with one debug signer. Production API origin confirmed inside the packaged assets. No hardware or distribution signing.|
|iOS|Source and sync complete, compilation blocked|Swift plugin, HealthKit entitlements and Xcode project supplied. Linux lacks Xcode. Both platforms still need [device acceptance](MOBILE.md), including safe areas, file sharing, real permissions and browser handoff. Background sync scheduling is deferred.|
|Deployment and CI|Live release and staging rollback tested|Connector API deployed the Wrangler-built Worker and assets. CI definitions supplied. The GitHub connector returned no workflow run for either application commit. Configure CI environment credentials and reviewer protection before relying on automated promotion.|

The [pre-build checklist](PARITY.md) maps findings to source. The redesign retains fitness imagery, typography, AI disclosures and core routes. It restores password access when Google is unavailable, starts new accounts with an empty week, adds protected exports and uses an explicit owner-only legacy import. No study guide was supplied. Visual equivalence on physical Safari and Android Chrome, a full screen-reader review and exhaustive testing of all secondary controls remain open.

## Commands and evidence

The [sanitized results](evidence/checks.txt) include the original clean checkout with 10 tests and 3 browser cases, then the expanded checks on 265e3b57f1578bac7369b41206e69daba4b0036a. The latter clean checkout passed 11 tests and 4 browser cases. A fifth case using an independently encrypted v1 record revealed an incompatibility in the initial version 4707fabe90f28dda86c1cc1865ce1f5ed0435989. Chromium rejected an explicitly undefined additionalData field. No corrupt or unreadable record was overwritten. The final fix leaves that field out for v1 and still authenticates account and revision for v2. A fast-forward of the clean checkout to b4f85a1 passed typecheck, lint, 11 tests, the photo audit, build, both dry runs and all five browser cases. The test also confirmed that legacy plaintext is offered only to the owner and removed after verified encryption. No old app directory, prebuilt web export or real Google credentials were used to compile either copy. The test harness uses the system Chromium when present. The development install reported a deprecated transitive node-domexception and allowScripts notices for esbuild and workerd. The production dependency audit returned zero known vulnerabilities at test time.

The commands below were run across the two clean checkouts and release directory. The locked install in the second checkout used the local npm download cache. To run the integrity comparison use the preserved out directory from the deployment. A fresh Next build gets a new build identifier and shell digest, so compare against the exact artifact sent to the provider.

```sh
npm ci --prefer-offline --no-audit --no-fund
npm run typecheck
npm run lint
npm test
npm run setup
npm run migrate
npm run audit:assets
git diff --exit-code docs/assets.csv
npm run build
npm run e2e
npx wrangler deploy --env staging --dry-run
npx wrangler deploy --env production --dry-run
npm audit --omit=dev --json
node scripts/smoke.mjs https://vyora-v2-staging.manideep-reviews.workers.dev
node scripts/smoke.mjs https://vyora-v2-production.manideep-reviews.workers.dev
node scripts/check-published.mjs https://vyora-v2-staging.manideep-reviews.workers.dev
node scripts/check-published.mjs https://vyora-v2-production.manideep-reviews.workers.dev
npm run mobile
cd android
./gradlew assembleDebug --no-daemon --max-workers=3
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose app/build/outputs/apk/debug/app-debug.apk
```

The final Android build completed in 41 seconds with 64 actionable tasks. Its SHA-256 was 43a6831a525b2a5d09f3abc778787ae2c84a83a21c3d367bd9eea47da8244108. Gradle reported deprecated features requiring attention before Gradle 10. The SDK terms were accepted for the build environment with authorization. Debug signing is local. No signing key or APK was added to source control.

### How this deployment was made

The authenticated Cloudflare connector provided the release access. Local Wrangler authentication was unavailable. Wrangler generated matching staging and production module bundles. After the D1 migration checks the release used the Cloudflare assets upload session, hash buckets, multipart Worker upload with managed bindings and headers, and workers.dev subdomain enablement with previews disabled. The final application payload included 273 paths. See [operations](OPERATIONS.md) for equivalent authenticated Wrangler commands and the CI workflow. Do not rerun migrations from scratch.

On staging, deployment 90616a6e-5ac2-4569-b2c0-44e31a2e9f2a rolled back to the earlier API verification version 53cc43d7-5418-42a3-94d5-72d39fb6c962. The root correctly returned 404 on that deliberately incomplete version while the existing D1 account could still log in, list members and log out. Restoring the full version succeeded. One immediate /gym-owner probe returned an empty response during propagation. The next and subsequent probes returned the full 6,290-byte page. The smoke script now suppresses proxy handshake headers, rejects failed statuses and rejects empty bodies. Production deployment followed successful recovery. Do not use that earlier API-only version as a live rollback target. The rollback rehearsal restored deployment 094d5db5-e0d8-4a90-8d48-33468b097295 on staging. The first production deployment was 2924608d-5783-4dad-930c-9a2a9aefc4a1 at 18:45:59 UTC on version a19f8568-517f-4c79-9cfc-2a014e6a28c9. It predates the original-vault fix. Avoid downgrading users who need that compatibility. No schema or credential change accompanied the fix. The previous hosted site still serves its own origin. Retain the latest full version as the preferred rollback point for the next release.

### First decisions after handover

1. Use the existing owner login to manage membership. Keep disposable accounts on staging. For a migrating gym, preserve the old identity database and device backups first.
2. Complete Google Cloud authentication with a project administrator. Enable Google first on staging and verify a real new subject, waiting browser, decision and callback before production. No redirect URI is used. The exact JavaScript origins are in [operations](OPERATIONS.md#google-configuration).
3. Treat provider delivery, native distribution, scheduled background sync, hardware QA and actual data transfer as separate open gates. Keep optional reminders and mail off until the relevant owner opts in.
