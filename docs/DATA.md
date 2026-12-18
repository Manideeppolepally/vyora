# Architecture, privacy and recovery

```mermaid
flowchart LR
  A[Member browser or native WebView] -->|Same origin web POST or native HTTPS| W[Worker]
  W -->|Prepared SQL| D[(D1 accounts)]
  W -->|ASSETS| N[Next static export]
  W -->|Public verification keys| G[Google]
  W -->|Opt-in generic review link| M[Resend or FormSubmit]
  A --> S[Core calculations and snapshots]
  S --> V[Web Crypto AES-GCM]
  V --> I[(IndexedDB / encrypted fallback)]
  H[Health Connect or HealthKit] -->|Read only| S
  V --> B[Portable protected backup]
```

No workout data, notes, drafts, personal readings or backups are posted to the Worker, email provider or an AI service. Public static photography and the application shell may be cached. The avatar and chosen name are account data. Avoid putting private information into a display name. No advertising, analytics pixel or cloud workout sync is enabled.

```mermaid
erDiagram
  members ||--o{ sessions : owns
  members o|--o| gym_google : linked
  members o|--o{ gym_google : decides
  members o|--o{ gym_google_challenges : authorizes
  members ||--o| gym_approval_inbox : selects
  members ||--o| gym_mail_alerts : consents
  members ||--o| bootstrap : seals
```

The single-owner partial unique index and the permanent bootstrap row guard races. Review decisions use a batch with identical pending predicates. The unique Google subject, request ID and member ID prevent duplicate links. Waiting proofs refer to a request through the challenge kind. login_limits is a separate table of hashed rate-limit subjects. All SQL uses prepared statements. drizzle/0000 through 0003 are unchanged. 0004 adds verifier, bounded alert attempts, a challenge index and the durable setup seal. Times on the server are Unix seconds. Browser timers use milliseconds.

## Secrets and scope

A new vault is 32 random bytes encoded as lowercase hex. D1 supplies key material only to a signed-in account. The design is not zero-knowledge. A compromised backend, origin script or unlocked browser could read private data. Use trusted devices and full disk encryption. Logout revokes the session when connected, unmounts account screens and drops key references. If the server cannot be reached the next app launch attempts revocation before restoring a session. When away from the network a previously unlocked tab can keep working. Disablement takes effect on the next successful account check, normally within one visible online minute. Offline clients cannot receive instantaneous revocations.

Web sessions store a SHA-256 digest of a random 256-bit credential. The legacy verifier starts with UTF-8 password bytes, then six 256-bit PBKDF2-SHA256 derivations of 100,000 iterations each. Each round uses the last raw output and UTF-8 salt with a period and zero-based index. Version 2 domain-separates the salt with vyora2 and a colon. It preserves the work factor and platform limit per call. This chain is not interchangeable with a single 600,000-iteration PBKDF2 call. Legacy success upgrades under a compare-and-set condition. Password changes never rotate vault keys. Browser backup KDF uses a single 600,000-iteration call.

## Device storage

- The logical key is vyora.member. followed by the stable member ID. IndexedDB uses keyval-store / keyval. Each encrypted envelope stores iv and cipher in base64. Version 2 authenticates the account key name and monotonic revision as additional data. Version 1 envelopes have no revision or additional data. Every encryption gets a random 12-byte IV.
- Both stores are checked. The highest revision wins. Ties prefer localStorage for compatibility. The fallback is encrypted. After a verified primary write it is removed. With an unavailable primary and no existing fallback the app stops instead of treating an unknown vault as empty.
- Web Locks serializes supported tabs. The in-page promise queue orders edits. The IV check rejects a changed source. BroadcastChannel warns other tabs. On older browsers without Web Locks avoid simultaneous writers. A failed save leaves an explicit warning, and a failed restore keeps the previous view. Preserve both copies if verification is uncertain.
- On the first owner unlock with no per-member record, vyora.v1 can migrate after explicit confirmation. The old unencrypted entry is removed only after successful re-encryption and verification. Members never inherit it. The payload is validated by core/model.ts. No raw v1 backup carries a verifiable identity. Only explicitly import your own legacy file.
- Backups are JSON envelopes bound to the account ID. PBKDF2 with a random 16-byte salt derives an independent AES-GCM key. A round-trip decryption check precedes download. A different account or invalid secret is rejected before preview. Keep a separate safety backup. Losing the recovery secret prevents recovery from the file. Imported health readings and notification opt-in are omitted. Manual readings and CSV steps are included.
- Profile → Clear local data replaces this account's workout content with an encrypted empty vault and clears readings. It does not cancel membership, erase exports, revoke OS permissions or delete D1 data. For loss or suspected corruption do not clear, uninstall or delete browser storage. Copy the browser profile while closed before recovery attempts. Restore the original identity and key, retry on the same origin, then import a known-good backup. A destroyed vault plus lost backup cannot be recovered.

## Origin migration

1. Leave the original host, DNS, database and browser profile intact. Identical usernames on different databases are different accounts. New isolated databases do not inherit old memberships.
2. While still on the old origin, export from Profile / Settings for every member and device. Record private counts, most recent session, a planned day and one benchmark locally. Protect any legacy plaintext export.
3. For continuity, transfer the account database through an approved secure D1 export into an isolated clone. Preserve IDs, Google subjects and vault keys. Verify schema, migration ledger, foreign keys, unique owner and setup seal before use. Invalidate copied sessions and outstanding proofs in the isolated clone at controlled cutover. Do not run fresh 0000–0003 against existing tables. Reconcile historical migration records explicitly if their previous manager differed.
4. Stage the exact new HTTPS origin and Google settings. Sign in with the same account. Export a safety copy from the destination if it already has workouts. Preview and confirm import. Verify counts, sample, draft, chart, reload, and one more backup and restore. Reconnect health manually. Test a second account for isolation.
5. If any step fails, return to the previous origin in its original browser profile and compare backups. Keep the old host available until every affected user verifies migration. The API cannot read another origin's storage. Never migrate by copying cookies or pasting vault keys.

## Metrics

- The internal unit is kg. One pound is exactly 0.45359237 kg. Display rounding happens after calculation. Records use stable exercise IDs, falling back to a case-insensitive canonical name. Completed, non-skipped sets contribute to volume, total reps and single-set maxima. A single rep uses actual weight. Two to twelve reps use weight × (1 + reps / 30). Longer sets contribute volume only. First observations are baselines, equal observations are ties. A training streak counts consecutive local days ending today or yesterday.
- Weeks use local noon and calendar-day arithmetic. A one-off date overrides the repeating Monday-indexed template. Changing week start reorders display. Active time is prior elapsed milliseconds plus the current unpaused interval. Pausing shifts the rest deadline on resume.
- Distance in km is steps × height in cm × 0.00414 / 1000. Miles multiply by 0.621371. Walking kcal is the rounded product of 0.5, body mass in kg, distance in km and the fraction of steps outside a logged workout. Workout kcal is rounded from 8.75 × kg / 200 × minutes, stored at finish. Defaults are 170 cm and 70 kg. Other activity is added only once. These heuristics cannot measure individual energy expenditure.
- A synced step total replaces manual steps and ignores manual overlap, including a synced zero. Synced active energy replaces the entire calculated energy for the day. Do not add overlapping manual energy. Where only synced steps are available, walking and workout estimates may overlap. Weekly targets equal seven daily goals. Missing readings show a dash. Weekly sums count available days only. CSV takes date,steps with one ISO date and integer total per day, no future dates, max 200,000 steps, 10,000 rows or 500,000 bytes. Repeated dates in a file reject the batch. Existing totals are identified before replacement.
