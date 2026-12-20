# WinterNet: implementation notes

A winter-relief network for one city: warm things to the shelters that need them, warm beds to people sleeping out, and a cold-night alert that pulls both together. These notes explain what each part does, how, and why, so every teammate can explain any part to a judge.

> Not an emergency service. The app tells people to call 112 (emergency) or 108 (ambulance) whenever someone is in danger.

---

## 1. The four modules and who owns them

| Module | Owner | What it does |
|---|---|---|
| **M1 Supply runs** (+ shared core) | Alisha | Collection points log stock, shelters post needs, volunteers claim runs. Race-safe claims, 4-digit pickup and drop codes, accept/reject at the gate, mid-route reroute. |
| **M2 Bed finder and night rescue** | Sakshi | Shelters keep free beds current. Anyone signed in can report someone sleeping out. Volunteers on night duty hold beds (race-safe, 30-minute hold), check for hypothermia signs and get "Call 108/112" when it matters. |
| **M3 Cold-night command** | Swati | Every hour, tonight's low temperature for each shelter (Open-Meteo). Runs are ordered cold-first, with the reasons shown. A 6 pm alert in English and Hindi, with a Hindi voice version (Amazon Polly). The angithi/coal smoke safety line. |
| **M4 WhatsApp intake and public ledger** (+ app shell) | Prince | A shelter pastes a WhatsApp request and Amazon Bedrock (Nova Lite) turns it into needs, with a keyword fallback. A public page shows what was really delivered this week. Prince also owns the app shell: front page, Try a role, role tabs. |

Each owner wrote and tested the backend and the screens for their module.

---

## 2. Architecture

```
Browser (React + Vite, Leaflet map)
   │  sign-in (Cognito, 4 groups)            public pages use an API key
   ▼
AppSync GraphQL API ── models (read) ──────────────► DynamoDB (9 tables)
   │  custom mutations/queries                          ▲
   ▼                                                    │ TransactWriteItems
Lambda "operations"  (one handler map, one file per module)
   │        │            │             │
   │        │            │             └─ Bedrock Nova Lite (apac inference profile)
   │        │            └─ Polly (Kajal, hi-IN, neural)
   │        └─ SNS topic → email, filtered per user / per role
   └─ returns ChangeResult → onChange subscription → every open screen reloads

EventBridge schedules (defined in Amplify):
   every 1 h  → Lambda "cold-check"  (M3: forecasts, 6 pm alert)
   every 5 m  → Lambda "sweeper"     (M2: release expired bed holds, expire reports)
```

### AWS services and why each one

| Service | Used for |
|---|---|
| **Amplify Gen 2** | The whole backend as TypeScript code; a personal cloud sandbox per teammate; hosting. |
| **Cognito** | Sign-in; groups ADMIN, COLLECTOR, SHELTER, VOLUNTEER decide what each person can do. |
| **AppSync** | GraphQL API, per-field rules, and live updates over a subscription. |
| **DynamoDB** | All data. Transactions with conditions make claims and bed holds race-safe. |
| **Lambda** | All writes and rules (`operations`), plus the two scheduled jobs. |
| **EventBridge** | The hourly cold check and the 5-minute sweeper (`schedule` in `defineFunction`). |
| **SNS** | Email alerts with subscription filter policies: a message reaches one person, one role or everyone. |
| **Polly** | The Hindi voice version of the cold alert (voice Kajal, neural, available in Mumbai). |
| **Bedrock** | Reading WhatsApp messages (Nova Lite through the `apac.` cross-region inference profile, because Nova is not hosted in Mumbai directly). |

---

## 3. Folder map (owner in brackets)

```
amplify/
  backend.ts                     wiring, permissions, SNS topic          [Alisha]
  auth/                          Cognito + post-confirmation trigger     [Alisha]
  data/resource.ts               joins the module schemas, onChange      [Prince]
  data/core.ts  m1.ts            shared models + M1 actions              [Alisha]
  data/m2.ts | m3.ts | m4.ts     each module's models and actions        [Sakshi | Swati | Prince]
  data/onChange.js               subscription resolver                   [Prince]
  functions/operations/
    handler.ts registry.ts resource.ts   entry point, handler map         [Prince]
    store.ts dynamoStore.ts memoryStore.ts common.ts runtime.ts core.ts  [Alisha]
    m1.ts | m2.ts | m3.ts | m4.ts         module logic                    [Alisha | Sakshi | Swati | Prince]
  functions/sweeper/             5-minute job                            [Sakshi]
  functions/cold-check/          hourly job                              [Swati]
shared/
  domain.ts                      categories, distance, suggested runs    [Alisha]
  rescue.ts                      triage signs, hold and report timings   [Sakshi]
  priority.ts safety.ts          cold-first ordering, safety lines       [Swati]
  intake.ts                      keyword parser for WhatsApp messages    [Prince]
src/
  main.tsx App.tsx index.css demoAccounts.ts   app entry and styles     [Prince]
  shell/                         data loading, map, front page, tabs      [Prince]
  modules/m1 | m2 | m3 | m4      each module's screens                   [Alisha | Sakshi | Swati | Prince]
tests/m1..m4.test.ts domain.test.ts                                       [each owner]
scripts/create-demo-users.mjs    the four Try-a-role accounts             [Prince]
```

---

## 4. Data model

| Table | Key facts |
|---|---|
| CollectionPoint | name, area, lat/lng, owner, `rejectedCount` (M1 quality) |
| Shelter (public) | name, area, location rounded to ~1 km, `approved`, `closed`, beds (M2), forecast lows (M3), `lastDeliveredAt` |
| ShelterPrivate | exact address and phone; only the owner, admins and the Lambda read it |
| Stock | `pointId#category` → quantity |
| Need | `shelterId#category` → needed, pledged, received, **openQty** (stored, because DynamoDB conditions can't do arithmetic), urgentBy |
| Pickup | one run: point → shelter, quantity, status, accepted/rejected counts |
| RunCode | the run's pickup and drop codes and wrong-try count; admins only |
| StreetReport | lat/lng, head count, short note (no names, no photos), status OPEN → HELD → RESOLVED / EXPIRED |
| ColdAlert | one per day (India time): English and Hindi text, the coldest low, items needed, beds free; the voice clip is cached on it |

Fields the Lambda keeps (beds, temperatures, approval…) are read-only for everyone else at the API level.

---

## 5. The hard parts, explained

### 5.1 Two volunteers claim the same items (M1)
`claimPickup` runs one DynamoDB transaction: take *q* from Stock **only if** at least *q* is left, add *q* to the Need's pledged **only if** openQty ≥ *q*, create the Pickup and its RunCode. If anything changed in between, the whole transaction fails and nothing is half-done. The loser gets a clear message ("Not enough here: X has only N"). Tested in `tests/m1.test.ts`.

### 5.2 Proving the handover happened (M1)
A volunteer could just press "delivered". So each run has two 4-digit codes: the collection point reads the pickup code to the volunteer; the shelter reads the drop code. Only the right code moves the run on. Five wrong tries lock the run for an admin to check. At the gate the shelter says how many items it accepts; rejected ones go back to the point's stock and count against its quality score. If nobody with the app is at the gate, the volunteer marks it "dropped off, unconfirmed" and the shelter confirms later. The public ledger counts only code-confirmed deliveries.

### 5.3 Needs change while a run is on the way (M1)
Shelters save needs through `setNeed`: either a new total, or `addQty` from a pasted WhatsApp message. The Lambda does the sum itself under a version lock, so 50 open + 30 is always 80, even if someone else saved in between. When a shelter lowers a need below what is already coming, the form warns first; once saved, the affected volunteers get an in-app alert and an email with a suggested shelter that still needs that item. `reroutePickup` moves all or part of the run in one transaction and issues a new drop code.

`saveShelter` registers or edits a shelter (the public row and the private address in one transaction); a new address or pin has to be verified again. `setShelterOpen` closes one: it stops being verified, its open needs are cleared, its free beds go to 0, and volunteers on the way are told. It is refused while rescuers are bringing people there. Reopening puts it back to "waiting for verification".

### 5.4 Two rescuers, one bed (M2)
`holdBed` is a transaction: take beds from `bedsFree` **only if** enough are free, and move the report from OPEN to HELD **only if** it is still OPEN. The hold lasts 30 minutes; the sweeper releases it if nobody arrives. Shelters change beds through `setBeds`, which uses a version number so a stale screen can't overwrite a newer count.

### 5.5 Hypothermia check (M2)
The rescuer ticks warning signs from a short list based on public health guidance (confusion, slurred speech, drowsiness, no shivering…). Any sign marks the report as medical and shows "Call 108 (ambulance) or 112 (emergency) now." The app never gives medical treatment advice.

### 5.6 Cold-first, and fair (M3)
`shared/priority.ts` scores each need: colder tonight scores higher (below 10 °C), so does a long wait since the last delivery, a deadline within 12 hours, and how much is still needed. Every suggested run shows its reasons as chips ("Cold night 5°C", "No delivery in 3 days"), so volunteers and judges can see why a shelter is first.

### 5.7 The 6 pm alert and the Hindi voice (M3)
The hourly job refreshes forecasts for every shelter (one Open-Meteo call for all of them). At 6 pm India time, if tonight drops below 10 °C, it writes the day's ColdAlert and emails volunteers and shelters. The Hindi text is turned into speech with Polly once and cached on the alert, so playing it a thousand times costs one Polly call. The banner asks Open-Meteo directly for the low in the visitor's chosen area (or their own position, rounded to about 1 km and never stored: they are invited to share it on the first visit, the browser asks only after they tap, and later visits use it without a tap), and shows the day's ColdAlert only until 9 am the next morning. Admins can run the check any time with a simulated temperature for the demo.

### 5.8 Reading WhatsApp messages (M4)
`parseNeeds` asks Bedrock Nova Lite to return JSON (items, quantities, deadline) and checks it strictly: only known categories, sensible numbers. If Bedrock is unavailable or returns junk, a keyword parser handles common Hindi and English words ("kambal", "sweater", "kal tak"). The shelter always sees and edits the result before anything is saved.

### 5.9 Live updates
Every action returns a `ChangeResult`; the `onChange` subscription pushes it to every open screen, which reloads its data (plus a 30-second safety refresh). Model subscriptions don't fire for Lambda writes, which is why we use one custom subscription. Its `message` is for the person who acted; its `activity` is the same event in the third person ("A volunteer claimed 20 blankets…", never a name) for the coordinators' Live activity list.

### 5.10 Privacy and safety
- Shelters' exact addresses only go to a volunteer with a claimed run to that shelter (`runDetails`).
- Street reports: no names or photos, gone after 6 hours, visible only to volunteers, shelters and admins.
- New shelters can't receive runs until an admin verifies them.
- Demo passwords are public, so the demo environment must only hold demo data.

---

## 6. Decision log (⚠️ = talk as a team before changing)

| # | Decision | Why |
|---|---|---|
| ⚠️ D1 | Amplify Gen 2 + React/Vite + TypeScript | One codebase, a sandbox per person, hosting included. |
| ⚠️ D2 | All writes go through one Lambda with DynamoDB transactions | Correctness under races is the core feature, and the rules sit in tested files. |
| ⚠️ D3 | One file per module, merged by `registry.ts` and `data/resource.ts` | Four people can work in parallel without touching each other's files. |
| D4 | Count items per category per place | Matches how drives work ("40 blankets"), keeps the race logic simple. |
| D5 | Handover codes instead of photos | Proves the handover without collecting pictures of vulnerable people. |
| D6 | SNS email, not SMS | SMS to Indian numbers needs TRAI DLT registration. |
| D7 | Open-Meteo for forecasts | Free, no key, one call covers every shelter. |
| D8 | Cache the Polly clip on the ColdAlert row (not S3) | Clips are small; one fewer service to set up. S3 is the upgrade if clips grow. |
| D9 | Bedrock through the `apac.` inference profile | Nova isn't hosted in Mumbai itself; the profile keeps the rest of the app in Mumbai. |
| D10 | Leaflet + OpenStreetMap | Free, no key. |
| D11 | "Try a role" demo logins + admins can view every role | Judges see each role in one click without signing up. |

---

## 7. How to run it

**Needs:** Node.js 20+, AWS credentials (`aws configure --profile winternet`), Bedrock model access for **Amazon Nova Lite** in ap-south-1 (Bedrock console → Model access). Without Bedrock access the keyword fallback still works.

```bash
npm install
npx ampx sandbox --profile winternet   # your personal backend; writes amplify_outputs.json (never commit it)
npm run dev                             # http://localhost:5173
```

**First-time setup in your sandbox**
1. `AWS_PROFILE=winternet node scripts/create-demo-users.mjs` creates the four demo logins (password in `src/demoAccounts.ts`).
2. Front page → Try a role → **Coordinator** → Demo tab → **Load / reset demo data**.
3. Alerts tab → type `5` in "Simulate °C" → **Run cold check and alert** to see the alert and the Hindi voice.

**Email alerts:** after sign-up, people get an AWS "Subscription confirmation" email and must click Confirm once.

**Deploy:** AWS Console → Amplify → Create new app → GitHub → this repo → `main`. Then run the demo-users script against that deployment's `amplify_outputs.json` (download it from the Amplify console).

**Checks**
```bash
npm test            # 44 tests: races, codes, reroute, bed holds, sweeper, cold ordering, alert text, parser, ledger
npm run typecheck   # frontend + backend
npm run build
```

---

## 8. Known limits

- The Lambda uses table scans for lookups: fine for hundreds of rows; at city scale add indexes (GSIs).
- Each change makes every screen reload everything: fine for a drive; at scale push only changed rows.
- The coverage map (which areas have no collection point) was cut for time.
- `ShelterPrivate` keeps the default owner rule (no field lock); the owner could reassign it, which only hides their own shelter's address.
- Forecasts come from Open-Meteo; if it is down, the last values stay and runs are ordered by deadline only.

---

## 9. Demo video plan (under 3 minutes)

1. **0:00–0:20 Problem.** Cold-wave nights: donated blankets pile up, shelters run short, people sleep out.
2. **0:20–0:40 Front page.** Cold alert in Hindi with voice; public ledger; Try a role.
3. **0:40–1:20 M1.** Two volunteers claim the same run; one wins. Pickup code, drop code, one item rejected for quality.
4. **1:20–1:50 M2.** Report someone at the flyover; two rescuers hold beds at once, one wins; tick a warning sign → "Call 108/112".
5. **1:50–2:15 M3.** Simulate 5 °C → runs reorder cold-first with reasons; alert email arrives.
6. **2:15–2:35 M4.** Paste a Hinglish WhatsApp message → needs filled in.
7. **2:35–2:55 AWS.** Architecture diagram and close.
