# vyora

A single-gym planner, workout log and progress tracker. The browser downloads a static Next.js app. A Cloudflare Worker handles accounts on the same origin. A member's workouts, plans and readings are encrypted locally.

[Release evidence](docs/RELEASE.md) · [Setup and rollback](docs/OPERATIONS.md) · [API](docs/API.md) · [Architecture and recovery](docs/DATA.md) · [Parity checklist](docs/PARITY.md) · [Asset inventory](docs/assets.csv) · [Mobile](docs/MOBILE.md)

[Open production](https://vyora-v2-production.manideep-reviews.workers.dev/#today) · [Claim an unprovisioned gym](https://vyora-v2-production.manideep-reviews.workers.dev/gym-owner) · [Staging](https://vyora-v2-staging.manideep-reviews.workers.dev/)

The deployed gym has a private setup credential. The local instructions below create a separate test gym. A local code cannot activate production. Existing users changing origins should [back up first](docs/DATA.md#origin-migration).

## First run

Use Node 24.22.3 and npm 11.19.1. Local SQLite fixtures need Node 24. Run these commands inside a new directory.

```sh
git clone --branch rebuild-v2 https://github.com/Manideeppolepally/vyora.git vyora-rebuild
cd vyora-rebuild
npm ci
npm run dev
```

The first run generates a private local code, migrates a local D1 database and exports the production frontend. Open http://localhost:8787/gym-owner in a modern browser. Read the local code from .local/owner-code on your computer. Enter it in the form and choose your own username and password. Never share the code. The setup closes permanently. Use localhost consistently, including the port. For subsequent source edits stop the server and rerun dev. Preview serves the last export. Use separate accounts for testing.

### Five minutes in the app

1. In Profile choose Manage members. Create a password account, or review a pending Google request after configuring Google. Only the owner can decide. Sign out and log in with the new account.
2. From Today choose Plan workout. Give it a name, add Barbell Bench Press and choose Keep in draft. Fill remaining days with rest if appropriate. Save week. Templates are separate copies. Use Train for an unscheduled session.
3. Start your workout. Enter weights in your selected unit and reps. Tap the check beside each completed set. Edit set exposes warm-up, drop, failure, reps in reserve and copy weight. Pause, refresh and resume. Finish requires at least one completed set you haven't skipped. Confirm the review and check History.
4. In Progress choose the exercise and range. Active calories and one-rep max are estimates. Search Exercises for coaching cues and both positions. The AI images may be wrong. Get a qualified coach to check unfamiliar lifts.
5. In Profile set units, goals, body details and reminders. In Activity select a date, enter readings or import a CSV. Save a protected backup before moving devices, clearing browser data or switching domains. Use a password manager for its independent recovery secret.

### How four things work

* **Google login.** In ui/Entry.tsx the button obtains a one-use nonce from googleStart. The Google popup signs that nonce into an ID token. worker/security.ts checks Google's signatures and claims. worker/index.ts consumes the challenge and looks up the stable subject. A matching email cannot link a password account.
* **Approval.** ui/Settings.tsx posts the pending request ID and decision. The Worker uses a D1 batch to create a member and link the request only while pending. A second decision gets 409. The waiting tab polls with its private cookie, consumes that proof once and receives a new session without typing a password.
* **Encrypted save.** ui/Train.tsx records a completed set. app/page.tsx copies the latest state and queues a save in device/vault.ts. That code checks the previous revision, encrypts with a fresh IV, verifies the stored copy, then tells other tabs. Profile changes go to the server. Workout data does not.
* **Progress.** core/stats.ts discards incomplete sets and skipped exercises. For 60 × 10, 65 × 8 and 70 × 6, volume is 600 + 520 + 420 = 1,540 kg. The highest eligible one-rep estimate is 70 × (1 + 6/30) = 84 kg. The first session sets a baseline. ui/Insights.tsx computes records again after edits.

### Local verification

```sh
npm run typecheck
npm run lint
npm test
npm run audit:assets
npm run build
npm run migrate
npx playwright install chromium
npm run e2e
npx wrangler deploy --dry-run --env staging
npm run preview
# In another terminal
node scripts/smoke.mjs http://localhost:8787
```

The browser suite routes test identities into a Node SQLite test harness with temporary RSA keys. Real Worker and D1 checks are recorded separately. No test provider, mock route or sample workout is bundled. Builds include no old compiled chunks. The 72 exercise descriptions, muscle mappings, labels, logo and generated photos come from the supplied Vyora source at 5cf0ee1. See public/photos/CREDITS.md. Inter and Manrope are self-hosted from Fontsource with OFL files in public/fonts. Lucide supplies the interface icons.

### Troubleshooting

- **Cannot log in** — check the exact origin and cookie support. Reconnect and reload if offline. After ten unsuccessful attempts wait ten minutes. A disabled user needs owner reactivation. A Google user recovers through Google.
- **Setup pending** — use a password account until the gym administrator configures the Google Web client. A missing key, blocked popup or expired challenge never grants access.
- **Vault unreadable** — keep the browser profile intact. Check the origin and original account ID and key. Never clear a damaged copy to make an empty screen appear. Follow the recovery guide.
- **Failed save or stale tab** — keep the tab open, export pending edits where possible, free space and retry. For conflicts compare separate backups before reloading. An active offline session can keep logging. A fresh launch needs an online session check.
- **Missing reminder** — browser alerts require permission and an open, running app. Import the calendar export into a calendar that honors alarms for background reminders.
