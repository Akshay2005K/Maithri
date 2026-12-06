# Maithri 

An intentional dating web application built for the **eLitmus Software Developer assignment ("Start up founder of a Dating App")**, designed for early-career Indian graduates (2020–2023 batches, ages ~22–28) in tech-hub cities.

### Watch the demo

Open the [live Maithri site](https://maithri-app.vercel.app/) while signed out and select **Try the demo**. The 24-second illustrated walkthrough shows daily curated picks, WavePair compatibility, and how photos become clearer as two people chat. It uses sample profiles and includes on-screen captions. You can pause, replay, or close the video without signing in.

### REST architecture

The browser discovers Maithri's HTTP resources through `GET /api`. Call and match representations advertise the state changes available to the viewer. A pending payment order advertises its verification collection, and a moderation report advertises the decisions available to the founder. The browser follows those controls. A payment-order read returns stored data, and creating a verification checks Cashfree and applies any confirmed payment.

- **Client and server:** React renders the interface. Route handlers enforce application rules and delegate to database and provider services.
- **Stateless requests:** Protected requests carry their own bearer token. Calls, orders and memberships persist as database resources between requests.
- **Cacheability:** The public API directory advertises five minutes of freshness. Member and payment API responses use a no-store policy.
- **Layered system:** The same HTTP contract works through Vercel and intermediaries. Storage and payment-provider calls sit behind their respective service interfaces.
- **Uniform interface:** Clients follow named controls, send HTTP methods and receive JSON and HTTP statuses. Order and call creation return `201 Created` with a `Location` header. Account deletion uses `DELETE /api/account`. Existing action URLs remain available to older clients.
- **Code on demand:** Code on demand is optional in REST. Maithri serves its browser application separately from JSON resource representations.

---

## 1. Product Thesis & Scope and Disclosures

### Problems Targeted
1. **Swipe fatigue & choice overload** → No swipe deck. Users receive up to **5, 7, or 10 curated daily picks** depending on their plan.
2. **Low-effort `"hey"` openers & superficial photo judgment** → **4+ word minimum** per message and **progressive photo unblur** (`blur-xl` → `blur-md` → `blur-none`) unlocked only through mutual conversation.
3. **Workplace & alumni awkwardness** → **Privacy Shield** that hides candidates sharing the same self-declared `company_domain` or `college_name` and displays `"N profiles hidden by your Privacy Shield"`.
4. **Trust, privacy & safety concerns** → **18+ hard age gate**, **DPDP Act 2023 style explicit consent with stored timestamp**, **Report & Block**, **Delete My Account**, and plain-language **Privacy**, **Terms**, and **Grievance Contact** pages.

### Simulated vs. Real (Honest Disclosures)
- **Simulated eLitmus verification:** Maithri does **not** connect to eLitmus's private candidate database. Batch/verification badges are simulated and explicitly labeled `"Simulated eLitmus verification"` in the UI, designed to plug into eLitmus data later. Company domains are self-declared.
- **Sandbox-only payments:** The `/upgrade` page offers **Free** (₹0/month), **Plus** (₹199/month), and **Pro** (₹349/month) tiers powered by **Cashfree Sandbox** (`"Test mode: no real money is charged."`). Payment routes refuse to run unless `CASHFREE_ENV=sandbox` and `CASHFREE_APP_ID` starts with `TEST`.
- **Profile media:** Members can choose an illustrated avatar or upload a photo. Uploaded photos have separate blur variants, and match responses serve the variant for the conversation’s current reveal level. Voice intros are optional.

---

## 2. Tech Stack & Project Structure

- **Framework:** Next.js 15 (App Router, TypeScript)
- **Styling:** Tailwind CSS
- **Backend / Auth / Database:** Supabase (Supabase Auth + PostgreSQL with Row Level Security + Realtime)
- **Voice & Video Calling:** LiveKit Cloud (`livekit-server-sdk`, `livekit-client`, `@livekit/components-react`)
- **Hosting:** Vercel

```text
public/
  maithri-demo.webm                  # Captioned walkthrough shown on the landing page
  avatars/
    avatar-1.svg ... avatar-6.svg   # Illustration placeholder avatars
scripts/
  seed.ts                           # Seeds 320 pool profiles and the featured evaluator accounts
supabase/
  schema.sql                        # 4 PostgreSQL tables + constraints + cascades
  policies.sql                      # Row Level Security (RLS) rules for all 4 tables
src/
  lib/
    supabase.ts                     # Browser Supabase client (anon key) + Profile type
    supabaseAdmin.ts                # Server-only Supabase client (service-role key)
    matching.ts                     # Candidate filtering, scoring, and daily picks
    unblur.ts                       # 4+ word message validation + blur levels 1–3
  components/
    AuthForm.tsx                    # Member and founder sign-in, signup, and email verification
    DemoVideo.tsx                   # Try the demo button and video dialog
    PasswordInput.tsx               # Password field with an accessible visibility toggle
    IncomingCalls.tsx               # App-wide incoming calls and session presence
    ModerationNotice.tsx            # Account notices for warnings, suspensions, and restorations
    Onboarding.tsx                  # Avatar picker, profile fields, Privacy Shield, 18+ gate, DPDP consent
    Quiz.tsx                        # 5-question compatibility quiz (1–5 scale)
    Matches.tsx                     # Daily curated matches, Privacy Shield counter, Upgrade link
    Chat.tsx                        # Live chat, 4+ word enforcement, unblur bar, Report & Block, call actions
    CallPanel.tsx                   # LiveKit voice/video call UI, ringing flow, Realtime sync
    UpgradeCallDialog.tsx           # Accessible dialog prompting Plus/Pro upgrade on locked call actions
  app/
    layout.tsx                      # Root layout + persistent footer (Grievance, Privacy, Terms)
    page.tsx                        # Main state router (Auth -> Onboarding -> Quiz -> Matches <-> Chat + Delete Account)
    admin/page.tsx                  # Founder moderation queue, decisions, and audit history
    reset-password/page.tsx         # Request recovery email and set a new password
    upgrade/page.tsx                # Free, Plus, and Pro plans with Cashfree Sandbox checkout
    api/moderation/                 # Founder-only report decisions and account status
    api/delete-account/route.ts     # Server-only POST route verifying JWT and deleting auth.users row
    privacy/page.tsx                # Privacy Policy page
    terms/page.tsx                  # Terms of Use page
    grievance/page.tsx              # Grievance & Safety Contact page
```

---

## 3. Complete Functionality & How Every Piece Works

### A. Authentication & Session Handling (`AuthForm.tsx`, `src/lib/supabase.ts`, `src/app/page.tsx`)
- Uses **Supabase Auth** (`supabase.auth.signUp` and `supabase.auth.signInWithPassword`) — no custom password hashes are stored in application tables.
- The browser client (`src/lib/supabase.ts`) uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Supabase Auth stores the user's JWT session in browser `localStorage` and sends it automatically on every Postgres request so `auth.uid()` works inside RLS policies.
- The homepage observes Supabase Auth session changes and requires a verified email. After sign-in, a server-side check sends the configured founder to `/admin`. Members continue to onboarding or Matches. The admin dashboard has its own sign-in entry and **Sign out** button.
- New signups verify their email with a 6-8 digit OTP code (`AuthForm.tsx`). Seeded accounts are pre-confirmed via `scripts/seed.ts`. The sign-in form offers one-click credential fill for Aarav and Anya.

- **Forgot password?** opens `/reset-password` from either sign-in form. The recovery email returns the user to Maithri to set and confirm a new password. Sign-in, signup, and reset password fields have show/hide controls.

### B. Onboarding, 18+ Gate, DPDP Consent & Privacy Shield Setup (`Onboarding.tsx`)
When a newly signed-in user has no row in `profiles` (or clicks **Edit Profile / Shield**), `Onboarding.tsx` collects and upserts:
- **Illustration Avatar:** Picks from `/avatars/avatar-1.svg`–`avatar-6.svg`.
- **Basic Details & City:** `full_name`, `age`, `gender` (`M` / `F` / `Other`), `looking_for` (`M` / `F` / `All`), `city` (`Bengaluru`, `Hyderabad`, `Pune`, `NCR`, `Chennai`, `Mumbai`).
- **Simulated eLitmus & Career Fields:** `batch` (`2020`–`2024`), `role_title`, self-declared `company_domain` (lowercased), `college_name`, and `bio_prompt`.
- **Privacy Shield Toggles:**
  - `hide_same_company` (default `true`): hides profiles sharing the same `company_domain`.
  - `hide_same_college` (default `false`): hides profiles sharing the same `college_name`.
- **18+ Hard Age Gate:** Requires both checking the 18+ confirmation box and entering `age >= 18`, backed by Postgres `check (age >= 18)`.
- **DPDP Consent with Timestamp:** Requires checking the explicit purpose-limited consent checkbox; stores `dpdp_consent_at` as an ISO timestamp (`timestamptz not null`).

### C. 5-Question Compatibility Quiz (`Quiz.tsx`)
If `q1`–`q5` are `null` on `profiles` (or the user clicks **Retake Quiz**), `Quiz.tsx` renders 5 questions scored on a `1` to `5` scale (`check (qN between 1 and 5)`):
1. `q1` — **Work-Life Rhythm** (1 = Strict 9-to-6 boundaries, 5 = High-growth startup hustle)
2. `q2` — **Weekend Social Battery** (1 = Quiet reading, rest & home cooking, 5 = Outings, events & social plans)
3. `q3` — **Financial Style** (1 = Spend freely on experiences now, 5 = Disciplined saving & SIPs first)
4. `q4` — **Conflict Resolution** (1 = Take quiet space before talking, 5 = Discuss directly right away)
5. `q5` — **City & Future Flexibility** (1 = Stay settled in current city, 5 = Open to moving cities / abroad)

### D. Matching Engine, Privacy Shield & Daily Picks

`POST /api/matches` loads the account’s effective plan and allocates picks when the user opens or refreshes Matches. Daily picks reset at midnight in Asia/Kolkata. Each profile assigned to Today uses one daily slot, including profiles later liked, saved, passed, messaged, blocked, or closed. Earlier matches and conversations remain accessible when allowed by the match state.

The server filters for mutual preferences, location, relationship goals, bidirectional blocks, suspended accounts, and Privacy Shield settings. New match scores use the five quiz answers, shared interests, and relationship-goal alignment. When both profiles list interests, overlap adjusts the quiz score by up to 15%. A one-step relationship-goal difference subtracts 10 points. Existing matches retain the score assigned when they were created. Match reasons are returned for Plus and Pro. Free users see a locked preview.

### E. Chat, 4+ Word Rule, Progressive Photo Unblur & Report/Block (`src/lib/unblur.ts`, `Chat.tsx`)
1. **4+ Word Anti-Ghosting Rule:** `countWords(text)` splits on whitespace. Both `Chat.tsx` (on submit) and `unblur.ts` (when scoring messages) require **4 or more words** so one-word `"hi"` / `"hey"` messages are blocked and do not advance unblurring.
2. **Progressive Photo Unblur (`getUnblurStatus`):** Counts `validCount` (messages with `>= 4` words) and distinct senders (`bothHaveWritten = distinctSenders.size >= 2`):
   - **Level 1 (`blur-xl`):** Fewer than 2 distinct writers (0 or only 1 person has written valid messages).
   - **Level 2 (`blur-md`):** Both participants have written at least 1 valid message, and `validCount < 3` (e.g., 1 message from each person = 2 total).
   - **Level 3 (`blur-none`):** Both participants have written AND `validCount >= 3`.
3. **Live Sync & Read Receipts:** `Chat.tsx` subscribes to Supabase Realtime (`postgres_changes`) for instant messages, read receipts (`Sent` / `Seen`), and live unmatch closure, with a 15-second fallback poll and a manual **Refresh messages** button. Database permissions limit a recipient's message update to the read timestamp.
4. **Unified Pass & Unmatch (`Matches.tsx`, `Chat.tsx`, `PATCH /api/matches/{id}`):**
   - **Pass (zero messages only):** Available on match cards and in chat when no messages exist. Quietly removes the match for both people (with a 6-second `"Passed. Undo"` toast on cards) and prevents future re-matching. If a message arrives before Pass completes, the API returns `409` and prompts the user to open chat to unmatch.
   - **Unmatch (once messages exist):** Available only inside Chat once at least one message exists. Requires choosing one of four fixed polite closure messages, hides the match for the user who unmatched, and notifies the other person (`"Unmatched"`, `"This match has ended."`, read-only chat history, and a `"Remove from my list"` button).
5. **Report & Block:** Clicking **Report and block** lets the user select a reason. The server verifies match membership and the reported partner before recording the report and ending any active call. Each reporter can submit at most 10 reports in a rolling hour. Blocking removes the pair from each other's matches and prevents further messages and calls.
6. **Voice & Video Calling (`CallPanel.tsx`, `src/lib/livekitServer.ts`, `/api/calls/*`):**
   - **Gating:** Voice calls unlock at **Level 2**; video calls unlock at **Level 3** (enforced on the server in `/api/calls/start`). Blocked, unmatched, or passed pairs cannot start or accept calls, and unmatching/blocking ends any active call and deletes its room.
   - **Room & Token Rules:** Rooms are created with random unguessable names, capped at 2 participants, with no recording/egress. Short-lived tokens (45 minutes) bind `identity` to the user's ID, `name` to first name only, and restrict voice calls to microphone-only publishing via `canPublishSources`.
   - **Incoming calls:** Both members need an open Maithri session. The recipient can accept or decline from any signed-in screen. Closing the last tab ends a pending ring when the browser reports the close. A connection that disappears without a close signal expires after roughly 35 seconds, plus the next check.
   - **Call history:** Chats show up to 100 recent finished call records alongside messages, including missed, declined, cancelled, and ended calls.
   - **Rate Limit:** Maximum **10 call starts per user per hour** and **1 active/ringing call per match**.
   - **Graceful Fallback:** If `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, or `NEXT_PUBLIC_LIVEKIT_URL` is missing, Call buttons are hidden cleanly without errors.

### F. Plans & Sandbox Upgrades (`src/lib/entitlements.ts`, `src/lib/plans.ts`, `/upgrade`, `Matches.tsx`)
- **Three Tiers (`profiles.plan`):**
  - **Free (₹0/month):** Curated daily matches (5/day) and text messaging (4+ words).
  - **Plus (₹199/month):** 7 curated daily matches/day, text messaging, **voice calls** (unlocked at unblur Level 2+), and **match reasons**.
  - **Pro (₹349/month):** 10 curated daily matches/day, text messaging, **voice calls** (Level 2+), **video calls** (unlocked at unblur Level 3), **match reasons**, and **Moving to a new city** to get daily picks in your destination city before you move.
- **Match Reasons Gating:** Plus and Pro: match reasons are available; Free sees them blurred; the server (`/api/matches`) omits the real reasons data for Free (`reasons: null`, `reasons_locked: true`).
- **Caller-Pays Rule for Calls:** The caller's plan decides whether a voice or video call can start (`/api/calls/start` checks plan first, then unblur level). The receiver can accept an incoming call on **any** plan (`/api/calls/accept`).
- **Cashfree Sandbox Payment Flow (`/upgrade`, `/upgrade/result`, `/api/payments/*`):**
  - Clicking **Choose Plus** or **Choose Pro** calls `POST /api/payments/create-order` (server computes INR amount from `src/lib/plans.ts`, enforces the `CASHFREE_ENV=sandbox` + `TEST_` App ID guard, rate-limits to 10 orders/hour, and inserts a `'created'` row in `payments`).
  - Cashfree's JS SDK v3 (`mode: "sandbox"`) opens modal checkout and redirects to `/upgrade/result?order_id=...`, which calls `POST /api/payments/verify` (server fetches status from Cashfree, checks `PAID` + amount + `INR`, atomically marks `payments` `'paid'`, and grants **30-day access** via `profiles.plan_expires_at` with no recurring billing; renewing the same plan extends from the current expiry if later than now).
  - `POST /api/payments/webhook` verifies Cashfree's raw-body `x-webhook-signature` + `x-webhook-timestamp` HMAC-SHA256 and runs the same idempotent verification helper.
  - **Demo accounts:** Seeded Plus (`rohan@elitmus-demo.in`) and Pro (`vikram@elitmus-demo.in`) accounts have `plan_expires_at = null` so evaluators never lose access.
  - **Sandbox test data:** Visa `4706131211212123` (Expiry `03/2028`, CVV `123`, Name `Test`, OTP `111000`); UPI `testsuccess@gocash` (success) or `invalid@upi` (failure).
   - **Checkout display details:** Cashfree Sandbox uses its default `testMerchantName` label and a test phone number. Maithri does not ask members for their phone number for sandbox checkout.

### G. Profile Settings, Safety & Account Deletion

Profile settings support editing personal details and preferences, updating photo and voice intro media, and retaking the quiz. Maithri also includes House Rules, a Safety page, and light, dark, and system theme settings. From an eligible chat, members can create a shareable meetup plan for a trusted contact.

### H. Delete My Account & Legal/Safety Pages (`api/delete-account/route.ts`, `privacy`, `terms`, `grievance`)
- **Delete account:** Open **Profile → Account and data removal**, select **Delete account**, then **Confirm delete**. The server verifies the signed-in user before deleting the account. Postgres cascade rules remove the associated profile, matches, messages, and reports.
- **Legal & Grievance Pages:** The footer links to Privacy, Terms, Safety, and Grievance. The grievance page lists the available in-app safety and account removal actions. The demo leaves email contact unconfigured. A deployment with a monitored inbox can set `MAITHRI_GRIEVANCE_EMAIL` to display it there.

---

## 4. Database, Access Rules & Founder Moderation

- The initial schema and policy migrations create the base tables. The migrations add the current profile settings, daily picks, call records and presence, payments, and moderation.
- Members can read their own profile. The matches API serves match-safe profile data. Message and call reads depend on match membership, blocks, and suspension. Message sends also require an open match.
- **Report and block** creates a report in the founder’s queue. The dashboard groups reports into **Open**, **In review**, and **Resolved**. Decisions include **Dismiss**, **Warn**, **Suspend**, and **Restore access**, with a private reason, actor, and timestamp in the audit history. Warnings, suspensions, and restorations include a separate notice for the account holder.
- Suspending an account restricts discovery, messaging, and calling. Dismissing a report leaves the reporter’s block in effect.

---

## 5. Known Limitations

1. **Stored `age` column can go stale:** The database retains the integer `age` column (`check (age >= 18)`), which is computed from `birth_date` whenever a user saves their profile. While the UI dynamically derives displayed age from `birth_date`, the stored `age` integer in Postgres is not automatically incremented on a user's birthday until their profile is next saved.
2. **Self-declared workplace, college, and batch:** Company domains, college names, role titles, and eLitmus batches are self-declared; no live eLitmus candidate database API or corporate email verification is integrated.
3. **Shareable meetup plan links:** Meetup plan links (`/plan/[token]`) are random 160-bit tokens that expire 24 hours after the meetup time, but anyone who receives a forwarded link can view the four meetup summary fields until expiry or deletion.
4. **Sandbox payments & production gaps:** Payments run in Cashfree Sandbox mode only (no real money is charged, no recurring billing, and no refunds or cancellations flow). Plan data lives in `profiles.plan` and `profiles.plan_expires_at` and is protected by `trg_enforce_profile_plan_guard`. A production launch would require Cashfree production activation, collecting a real customer phone number if Cashfree enforces it, GST handling, a refund policy, and formal legal review of the DPDP-inspired privacy/terms/grievance/safety pages.
5. **Unified Pass & Unmatch limits:** Closure messages on Unmatch are a fixed set of four polite options (no free text), and a silent **Pass** on a zero-message match can still be noticed by the other person if they already viewed their list before refreshing.
6. **Voice & Video Calling (LiveKit Cloud):**
   - Free-plan limits apply; see [LiveKit Pricing](https://livekit.io/pricing) for current quotas and limits.
   - Audio-only enforcement on voice calls depends on LiveKit token `canPublishSources` permissions (`TrackSource.MICROPHONE`).
   - Calls may fail on restrictive corporate/campus firewalls or symmetric NAT networks that block WebRTC UDP/ICE traffic.

---

## 6. Local Setup, Seeding & Running

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set up Supabase:**
   - Install Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).
   - Run `supabase start` and `supabase db reset --local` to apply the timestamped files in `supabase/migrations` to your local database.
   - For a new hosted project, link the project and use `supabase db push`. For an existing project that applied SQL manually, follow the migration history instructions below.

3. **Configure environment variables:**
   Copy `.env.example` to `.env.local`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-server-only
   NEXT_PUBLIC_LIVEKIT_URL=wss://your-project.livekit.cloud
   LIVEKIT_API_KEY=your-livekit-api-key-server-only
   LIVEKIT_API_SECRET=your-livekit-api-secret-server-only
   CASHFREE_APP_ID=TEST_your-sandbox-app-id
   CASHFREE_SECRET_KEY=your-sandbox-secret-key-server-only
   CASHFREE_ENV=sandbox
   NEXT_PUBLIC_CASHFREE_MODE=sandbox
   MAITHRI_FOUNDER_USER_ID=your-verified-founder-auth-user-uuid
   MAITHRI_GRIEVANCE_EMAIL=
   ```
   *(`.env.local` is gitignored. Never expose `SUPABASE_SERVICE_ROLE_KEY`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, or `CASHFREE_SECRET_KEY` in client code.)*

4. **Seed the featured accounts and demo pool (requires Node 22+):**
   ```bash
   node --experimental-strip-types --env-file=.env.local scripts/seed.ts
   ```

   To refresh only the 160 male and 160 female pool profiles, leaving the featured evaluator accounts and starter chats alone, append `--pool-only`. Use `--pool-missing-only` to add missing pool profiles without overwriting existing ones.

5. **Run locally or build:**
   ```bash
   npm run dev
   npm run build
   ```

---

## 7. Evaluator Demo Accounts

On the signed-out landing page, open **Evaluator demo accounts**, choose Aarav or Anya, then select **Sign in**. Check the plan badge at the top and open **Inbox** to see the conversations currently available. These accounts are shared. Another visitor can change their plan, messages or matches.

The list below describes the seeded starting state. If a listed conversation is missing or a profile uses an illustrated avatar, **Try the demo** on the signed-out landing page shows the photo reveal from the first blur to the clear image.

Shared password for all seeded accounts: `elitmus2026`

- **Demo 1 (Free plan — Man, looking for women, Bengaluru, `flipkart.com`):** `aarav@elitmus-demo.in` *(Level-2 match with Anya; Level-3 match with Priya)*
- **Demo 2 (Free plan — Woman, looking for men, Bengaluru, `razorpay.com`):** `anya@elitmus-demo.in` *(shares a pre-seeded Level-2 match and 2 starter messages with Aarav)*
- **Demo 3 (Plus plan — Man, looking for women, Bengaluru, `swiggy.in`):** `rohan@elitmus-demo.in` *(Level-3 match with `kriti@elitmus-demo.in` for voice-call testing; seeded with `plan_expires_at = null` so it never expires)*
- **Demo 4 (Pro plan — Man, looking for everyone, Bengaluru, `postman.com`):** `vikram@elitmus-demo.in` *(Level-3 match with `sneha@elitmus-demo.in` for voice & video-call testing; seeded with `plan_expires_at = null` so it never expires)*
- **Beyond binary / Everyone filter test (Beyond binary, looking for everyone, Bengaluru):** `arjun@elitmus-demo.in`
- **Privacy Shield Test (Woman, Bengaluru, `flipkart.com`):** `divya@elitmus-demo.in` *(hidden from Aarav when Privacy Shield is ON)*
- **Additional seeded candidates:** `kriti@elitmus-demo.in`, `meera@elitmus-demo.in`, `priya@elitmus-demo.in`, `sneha@elitmus-demo.in`, `neha@elitmus-demo.in`, `tara@elitmus-demo.in`, `riya@elitmus-demo.in`, `dev@elitmus-demo.in`, `kabir@elitmus-demo.in`, `siddharth@elitmus-demo.in`

---

## 8. Disclosures

- **Libraries & services used:** Next.js, React, TypeScript, Tailwind CSS, `@supabase/supabase-js`, Supabase (Auth + PostgreSQL + Realtime), LiveKit Cloud (`livekit-server-sdk`, `livekit-client`, `@livekit/components-react`), Vercel.
- **Third-party calling disclosure:** 1-on-1 voice and video calls are routed through **LiveKit Cloud (EU region)**. Maithri does not record or store call audio/video content; only call metadata (`calls` table) is persisted.
- **Design & layout disclosure:** The two-column onboarding and edit-profile layout (with an `"Optional"` divider, pill/row option pickers, and a centered primary action button) is inspired by common dating-app onboarding patterns. All copy, color tokens (`Dusk`, `Fog`, `Ink`, `Teal`, `Marigold`), typography (`Bricolage Grotesque` and `Literata`), and SVG illustrations are original to Maithri.

## 9. Deployment & Verification

### Existing Supabase projects

The timestamped files preserve the previous SQL order. On a staging copy, compare the schema to a fresh local reset and check `supabase migration list --linked`. Where a migration's SQL was already applied manually but its version is missing from the history, use `supabase migration repair <version> --status applied --linked` after confirming its changes are present. Record each verified version individually, then inspect `supabase db push --dry-run` before applying any pending migration.

### Founder moderation

Apply the timestamped migrations before enabling moderation. Set the server-only `MAITHRI_FOUNDER_USER_ID` environment variable to your verified founder account UUID from Supabase Authentication. Use `.env.local` for local development or set the variable in the Vercel project’s **Production** environment and redeploy. Sign in with the verified founder account to open `/admin` automatically.

To verify moderation, submit a report between test accounts, review it as founder, and confirm the decision appears in the audit history and any account notice appears for the reported test account.

### Password reset

In Supabase Authentication URL Configuration, add the full reset URL for each Maithri origin. For local development use `http://localhost:3000/reset-password`. For production use `https://maithri-app.vercel.app/reset-password` or the equivalent path on your production domain. The recovery email template must link to Supabase's confirmation URL so opening the link starts a recovery session.

### Local checks

GitHub Actions runs lint, TypeScript, unit tests, and a production build. It also runs database regressions, daily-cap and concurrency checks, and a Chromium smoke test using local Supabase and LiveKit. To repeat the SQL checks against a fresh local Supabase instance, run the following commands from Bash.

```bash
docker exec -i supabase_db_maithri psql -U postgres -d postgres -v ON_ERROR_STOP=1 < tests/database_regressions.sql
docker exec -i supabase_db_maithri psql -U postgres -d postgres -v ON_ERROR_STOP=1 < tests/daily_cap.sql
python tests/daily_pick_concurrency.py
```

The `tests/call_smoke.py` browser check verifies the four-word warning, the incoming-call banner outside the chat, decline, and offline call rejection. The script lists the environment variables for running it with a dedicated test pair.

### API timing

In the browser's Network panel, select a successful `/api/matches` or `/api/calls/presence` request and inspect its `Server-Timing` response header. Durations are in milliseconds. Compare the first sign-in and a reload for matches, and compare an idle heartbeat with an incoming call for presence. The server's `total` measures handler time. The Network panel also includes time spent reaching the server and starting the function. Compare Vercel's Function Region with the Supabase project region when database stages dominate.
