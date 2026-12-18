# Pre-build parity checklist
Source inspected before implementation, Manideeppolepally/vyora main = 5cf0ee1a7d644e3fe6120c87455794c02d3a401d, clean, no other remote branch. No study guide supplied. New directory and isolated deployment. See RELEASE.md for actual outcomes.

|Reference behaviour to preserve|New source|Verification|
|---|---|---|
|3000adc unified Google button, 24h proof, pending review at /?review=members#settings. Password fallback absent in rendered Google outage despite guidance. Restore it.|ui/Entry, ui/Settings, worker|signed test identity and two browsers, owner controls|
|33271a7 adds Dawn, 5cf0ee1 starts visibly, resumes after 1s away, network-first navigation. Planner image, Manrope/Inter, logo, lemon, split login. Avoid interruption.|public/dawn.js, app/style.css, scripts/shell|375/768/1366 reference screenshots vs viewport suite, motion and focus|
|serve.mjs maps /gym-owner and /, build.mjs patches generated code. Replace pipeline entirely. 19 POSTs, header, 30d cookie, role gates, alerts, native code.|app, worker, drizzle, wrangler.jsonc|Wrangler, migration, revocation, error and concurrency tests|
|#overview, planner/0–6, today, progress, steps, calories, history, settings, mobile. Week, library, rest, custom, history repeat, reminder, units.|ui, core|deep links, editing, backups, first-run walkthrough|
|72 names, cues, primary muscles, matches for variations, AI start/end/both, covers, login, icons|core/catalog.json, public|asset audit incl 144 poses|
|3 sets, Working/Warm-up/Drop, notes, failure/RIR, 90s rest, +30, pause, skip, targets, review, rating|ui/Train|reload, finish once, filter and repeat|
|kg internally, 7D through All, estimate, PR ties, local noon dates, synced steps/energy priority, overlaps, pulse, CSV|core, ui/Insights|bench, date, records, empty and activity fixtures|
|vyora.member.ID in keyval-store/keyval or localStorage, base64 iv/cipher, raw v1 owner-only, plaintext v1 backup, stale tab, quota, corrupt data|device|import, conflict, recovery and encrypted round trip|
|VyoraHealth status/connect/sync/disconnect/enableBackground, native HTTP. Reference mobile availability false. No native sources.|android, ios, device|sync/build and hardware matrix|
|standalone manifest, offline shell, login expiry, logout, updates, notifications|scripts, public, ui|offline browser, session and old cache tests|

Reviewed app/page-v5.js as behavioural evidence only, google-entry.js, dawn.js/css, profile styles, dist/client CSS, sw.js, manifest and inventory, tests and original SQL/Worker. Old .openai metadata and hardcoded host are excluded. The sample draft is intentionally replaced by an empty week. Original owner suite provisions a Google owner directly in SQLite. New bootstrap uses a password owner, preserving existing linked owners.
