# AGENTS.md — Bushido

Working notes for any person or AI agent changing this repository.

If AGENTS.local.md exists, read it too: it holds the owner's deployment-specific notes.

Bushido is a self-hosted, single-owner workout log: a phone-first React PWA (`app/`) and
an iPhone app (`mobile/`) served by a zero-dependency Node server (`server/`), backed by
one JSON file. Three tabs (Today, Log, Progress) and a + button (Log a workout, Log a
rest day, Plan a workout, Interval timer). The
[README](README.md) is the public front page; [`docs/features.md`](docs/features.md)
describes each part of the app; [`docs/operations.md`](docs/operations.md) covers files,
sign-in, the API, sync and backups; [`deploy/README.md`](deploy/README.md) covers the
systemd unit and upgrades. This file is the part those do not say: the invariants, the
reasons behind the design, and the things that have been removed on purpose.

---

## 0. If you read nothing else

1. **Build before you say it is done.** A change under `app/src` is not live until
   `pnpm run build` has written `dist/`. Content files are read at runtime; app code is not.
2. **Run `pnpm test` at the repo root** after any change to the app, the server or a
   content file. It runs every app suite, the SSR smoke render of every tab, and every
   server suite (including `server/http.test.js`, which boots real servers).
   A successful root `pnpm run check` on the same tree satisfies both steps 1 and 2.
   With mobile dependencies installed, run that check once for final verification
   without a separate test or build first.
3. **Stored data is never deleted or rewritten to suit the code.** Old entries of kinds
   the app no longer has (check-ins, journal days, quotas, achievements) stay in
   `state.json`, unread; readers filter by `kind`, never by "what exists" (§4, §10.8).
4. **Nothing the AI produces is written until the user taps.** The workout planner
   returns a proposal; the app's own write paths place it.
5. **AI runs are constrained by `--allowedTools` / `--disallowedTools`, not by prompt
   text.** No AI run can write `data/state.json` or the plan file.
6. **Resolve an entry's session with `optFor`, never a raw `menu.find`.**
7. **`isDone()` is the only thing that means "I did this."** A session is done once its
   day arrives unless marked undone (§4); never read the raw `data.done` flag.
8. **WHOOP/Strava caches are disposable; the snapshot on an entry is the user's log.**
9. **Every integration is optional and off on a fresh install.** Code must work with no
   bridge, no notify core, no brain file, no AI CLI, and the starter content.
10. **Many removals are pinned by tests that assert an ABSENCE.** If a smoke case fails
    because something reappeared, the test is right. See §2 and §10.

---

## 1. Where things live

### Top level

| Path | What |
|---|---|
| `app/` | React 19 + Vite frontend. `app/src/` is the UI; `app/src/lib/` is the pure logic, tested without a DOM. |
| `server/` | Plain Node `http`/`fs`/`crypto`, no npm dependencies. |
| `mobile/` | The native iPhone app (Expo). The web's phone layout rebuilt in React Native, with `app/src/lib/` copied in at the same paths. Its own install and rules: read `mobile/AGENTS.md` before changing it, and port a web change there when it touches a screen the app has. |
| `content/starter.json` | What a fresh install runs on: catalogs, the rest card, and two plain climbing cards (Bouldering, Rock climbing, #97), no programme. **Generated.** |
| `content/exercises.json` | The shared exercise library (#63, written by #64), merged into every plan's lift catalog as it is served (§5). Optional: an install without it runs on the plan alone. `test/fixtures/exercises.json` is a small one the suites use. |
| `examples/plan.json` | A small, invented example plan (Settings → "Use the example plan"). **Generated.** |
| `test/fixtures/plan.json` | A large synthetic climbing-and-triathlon programme used by the test suites (smoke render, every app suite, `starter.test.mjs`) and by `starter.build.mjs` / `muscles.build.mjs`. The canonical fixture, and the source both generated files are built from. |
| `data/` | Runtime state. Gitignored. Never commit, delete or rewrite it (§4). |
| `deploy/bushido.service` | The systemd user unit. |
| `scripts/start.js` | `pnpm start`: builds the app if there is no build, then runs the server. |
| `Dockerfile`, `docker-compose.yml` | Container path; data in a volume at `/data`, no Claude CLI in the image. |
| `.github/workflows/ci.yml` | CI: app tests, server tests, build. A private repo runs it on a self-hosted runner labelled `box`; a public copy on GitHub's hosted runner. |

### Server

| File | What |
|---|---|
| `server/server.js` | Routes, static serving of `dist/`, the state store and merge, habit sync, notification wiring. |
| `server/auth.js` | Single-owner sign-in (§3). Also reads the native app's session sent as a bearer. |
| `server/users.js` | The people on an install, Cloudflare Access token checks, acting as someone (§3). |
| `server/config.js` | Settings, env precedence, first-start migration, which plan file is in use (§3). |
| `server/pages.js` | The server-rendered `/setup`, `/login` and `/settings` pages. Plain HTML on purpose: they must work before there is an account, before the app is built, and when a stale service worker is serving an old shell. |
| `server/agentflags.js` | The permission flags the planner is spawned with (`plannerFlags`): refused directories, the secrets deny list, and for anyone but the owner the denials that keep a run inside their own space (§7). Tested by `agentflags.test.js`. |
| `server/prompting.js` | Shared prompt pieces: the athlete's name and notes (the owner's from Settings, anyone else's from their `about.json`), gender-neutral fallbacks. |
| `server/planner.js` | Plan a workout (`/api/plan/workout`, `/api/plan/revise`): the only AI run. |
| `server/library.js` | The exercise library merged into a plan's lift catalogs (`mergeLibrary`), and read from disk (`createLibrary`, cached on mtime, a broken file warned about once and ignored). `/api/content`, `/api/people/:id/content` and the planner all read plans through it. Tested by `library.test.js`. |
| `server/drafts.js` | "Write it for me" drafts: the run belongs to a draft file in the person's `drafts/`, written by the server when the run ends (`/api/plan/drafts`, §7). |
| `server/whoop.js`, `server/strava.js` | Pure matching, snapshot and card-filling logic for each service. |
| `server/notify.js`, `notify-facts.js`, `notify-categories.js` | Push notifications on top of an external notify core (§8). |

### App: the files you will most often need

| Thing | Path | Notes |
|---|---|---|
| Render smoke suite | `app/smoke/` | `pnpm run smoke` in `app/`. Mounts every tab and session viewer against real content: one file of cases per area (`today.jsx`, `sheet.jsx`, `editor.jsx`, `planner.jsx`, `runner.jsx`, `workout.jsx`, `timer.jsx`, `log.jsx`, `progress.jsx`, `profile.jsx`, `people.jsx`, `misc.jsx`, `system.jsx`: the visual system), shared `fixtures.jsx`, one runner `index.jsx`. |
| Store, merge, `isDone`, `markDone`, `doneWhenPlaced`, `isTraining`, entry ids | `app/src/lib/store.js` | The server's word-for-word copy of `isDone` is in `server/notify-facts.js` (§4). |
| Session lookup | `app/src/lib/menu.js` | `optFor(menu, optId)`; renamed cards declare old ids as `aka`. |
| Categories | `app/src/lib/category.js` | `categoryOf`, `disciplineOf`: what an entry files under, for the Log filter and Progress. |
| Dates and weeks | `app/src/lib/dates.js` | `localIso`, `fromIso`; `mondayOf`, `weekDays`, `shiftWeek` (Progress's weeks, Sam's week). |
| Hard finger days | `app/src/lib/fingers.js` | `isHardEntry`, `fingerLoad`, `hardDates`: what is left of the recommender; read by the Progress Climbing charts (§6.1). |
| Test results | `app/src/lib/tests.js`, `app/src/lib/force.js` | A test session writes its result; the Testing panel (profile) and the CF ceiling read it. |
| Activity catalog | `app/src/lib/activities.js`, `app/src/activitypicker.jsx` | 91 sports, their form shape, category, WHOOP/Strava names. Content-driven. |
| Lifts | `app/src/lib/lifts.js`, `app/src/liftlog.jsx` | Catalog search (names, then descriptions), logged-lift shape, holds (`liftMeasure`), arithmetic, muscles in words (`muscleName`). `liftlog.jsx` is only an adapter. |
| One exercise card | `app/src/exercises.jsx` | `ExerciseCard`, `ExerciseSection`, `ExercisePicker`, `ExerciseSheet` (what a movement is, #63), `Stepper`, `STEP`, `SetTick` (a set's ✓ in doing mode, #79). **Shared by the lift log and the planner's editor.** |
| Which fields a card asks | `app/src/lib/outputs.js` | `when` gates, `pruneHidden`, derived placeholders. |
| Minutes | `app/src/lib/minutes.js` | Precedence of time sources; `minutesSourceOf()` is the single statement of it. |
| Naming | `app/src/lib/naming.js` | `nameFor`, `titleFor`, `out.title`, quick-name chips. |
| Grades | `app/src/lib/grades.js` | The only grade scales in the app. |
| Prescriptions | `app/src/lib/prescription.js` | The model under planning and the runner. Pure; `now` is an argument. |
| Runner | `app/src/runner.jsx`, `app/src/lib/runflow.js` | Set-by-set screen for a planned session. One writer. Its state and every tap's write are `useRunner` and the `*Tap` functions in `lib/runflow.js` (#98), shared with the phone; each platform's `WorkoutRunner` is its screens and its own sounds (`feedback`). Tested as data by `app/runflow.test.js` and tap by tap in a real DOM by `app/runner.dom.test.jsx`. |
| Workout mode | `app/src/workout.jsx`, `app/src/lib/workout.js` | The climbing cards' rep clock and set log. |
| Interval timer | `app/src/timer.jsx`, `app/src/timer.css`, `app/src/lib/timer.js` | The general timer: from any workout's sheet and the + menu. Pure model, `now` as an argument; presets are `kind: 'timer'` entries (§6.5). |
| Circuits | `app/src/circuit.jsx`, `lib/timer.js` (`exercises`, `circuitDone`, `stopRun`), `lib/prescription.js` (`block.circuit`, `blockTimer`, `endCircuit`, `circuitPlan`, `loggedCircuit`) | #68. One editor (Work / Rest / Rounds, each exercise's own timing behind a tap) for a plan's block switched to Circuit and a timer preset with exercises; both run on `TimerRun` and log themselves (§6.5, §6.6). Tested by `app/circuit.test.js`. |
| Planner UI | `app/src/planner.jsx`, `app/src/lib/planflow.js`, `app/src/lib/plannerapi.js`, `app/src/lib/drafts.js` | + → Plan a workout; `AskStep` (one box: what you want to do) → `ReviewStep` (by model), or `BuildStep` (by hand, open at once; the kinds are an optional Start from); `DraftList` reopens a draft at its step. The flow's state is `usePlanFlow` / `flowReducer` in `lib/planflow.js`, shared with the phone; each platform's `PlanFlow` is only its view (#78). `plannerContext` sends the last week's logged workouts (`groupContext` one paragraph per person for a group). `lib/markdown.jsx` renders its reasoning. |
| Pickers | `app/src/picker.jsx`, `app/src/lib/folders.js` | `PickerScreen`, `ActivityChooser` (Log a workout: Recent, the Climbing door, the sports catalog, then the plan's cards under Climbing, in folders by `sched.discipline` or `folderOf`'s inference). Declaration order, no ranking. |
| Quick log | `app/src/quicklog.jsx`, `app/src/lib/quicklog.js` | `<QuickLog plan entries upsertEntry date onPlaced />`: up to three recent activities (then the catalog's pins), one tap each; under Log a workout in the + menu, Recent in Log a workout, and Today's empty day. Places through `placeEntries`, so the id and done-by-default are Log a workout's own. |
| Unlogged workouts | `app/src/lib/unlogged.js`, `app/src/unlogged.jsx` | What WHOOP/Strava saw that the log lacks; `pairUp`, `mergeTargets`, `outWith()`. |
| Session sheet / edit panel | `app/src/sessionlog.jsx` | `SessionLog`, `SessionDetails`, `DetailsSheet`, `NameField`. |
| Writing a logged workout | `app/src/lib/sessionops.js` | `sessionOps({ plan, entries, upsertEntry, deleteEntry, toast })`: save (`applyOut` + the test result), remove (+ result, Undo), "just miles", done, run, plan. Today and the Log both write through it, on both platforms (#76); a sheet never builds its own entry write. |
| The session sheet | `app/src/sheet.jsx`, `app/src/sheetparts.jsx` | `SessionSheet` (header, body, footer) and `runnable`; Today's rows (`daylist.jsx`, `DaySessions`) open it. `sheetparts.jsx` is what every sheet of a workout shares (#80): `DoneChip`, `useDoneFlip` (the flip and its Undo toast) and `SheetStart` (the one footer action), used by the owner's sheet and `PersonEntrySheet`. The row meta line both use is `app/src/metaline.jsx`. Twins: `mobile/src/features/sheet.tsx`, `sheetparts.tsx`. |
| Prescription editor | `app/src/editor.jsx` | `PrescriptionEditor` (`doing` on the sheet, #79), its blocks and items, `BlockMenu` (a block's ⋯), `blockTag`, `PieceAdder`, `BlockQuota`: the one editor Plan a workout and the sheet share. Block operations are `addBlock`, `renameBlock`, `noteBlock`, `removeBlock`, `moveBlock` in `lib/prescription.js`. Twin: `mobile/src/features/editor.tsx` (the ⋯ is the system action sheet). |
| The app's frame | `app/src/App.jsx`, `app/src/shell.jsx`, `app/src/appdata.jsx`, `app/src/tabs.jsx`, `app/src/daylist.jsx` | `App` renders the header, tabs, + and what it opens; `useAppData` (appdata.jsx) is its state and every write path from outside a sheet (`placeAll`, `keepPlan`, `takeRest`, `logCircuit`…); shell.jsx is `tabsFor`, `FabMenu`, `RestPrompt`, `ActingBanner`. Today is `TodayTab` (tabs.jsx); its rows, the empty day and `DaySessions` (which opens sheets, the runner and workout mode) are daylist.jsx (#98). Twins: `shell/AppData.tsx`, `features/app.tsx`, `features/tabs.tsx`, `features/daylist.tsx`. |
| Day switcher | `app/src/dayswitcher.jsx` (`DaySwitcher`; `dayWords`, `isoShift` in `lib/dates.js`) | ‹ day › in words; Today's title and the rest day's date (§10.9). The phone's is `mobile/src/ui/DayStepper.tsx`. |
| Session history | `app/src/lib/history.js` | `priorSessions`: which earlier entries are THIS workout ("The last 5 times you did this"), before the one shown in the day list's order (#96: an earlier day, or an earlier session of the same day). A card by its ids (`aka`, `priorIds`); a planned workout by its title or mostly the same exercises; a free-form one by its activity (#74). |
| Toasts | `app/src/toast.jsx`, `app/src/lib/toast.js` | Mobile's API (`pushToast`, `pushError`) on the web: a removal's Undo, a failed save's Retry. |
| Log feed | `app/src/log.jsx` | Newest first; the open sheet is keyed by ID and is `LogSheet`: Today's `SessionSheet`, with no Start (#79). |
| Progress | `app/src/lib/scope.js`, `app/src/lib/metrics.js`, `app/src/progress.jsx` | Charts declare when they apply. |
| Gear | `app/src/lib/gear.js`, `app/src/gear.jsx`, `app/src/gearpicker.jsx` | Two origins (§6.9). |
| Profile | `app/src/lib/profile.js`, `app/src/profile.jsx` | A `Popover`, not a `FullScreen`. Opens on a list of sections (`homePages`), each a page with a back button; Testing and Why (`testing.jsx`) are under Climbing. |
| Number inputs | `app/src/numinput.jsx`, `app/src/lib/numtext.js` | Text inputs that own their text (§6.4). |
| Body diagram | `app/src/lib/bodymap.jsx`, `app/muscles.build.mjs` | `react-body-highlighter` + `free-exercise-db`; nothing hand-drawn. |
| How-to figures | `app/src/howto.jsx`, `app/src/lib/figuredata.js`, `app/src/lib/figures.jsx` | The drawings are data in `figuredata.js` (one skeleton, `body()`; copied byte for byte to mobile), and `figures.jsx` / `figures.tsx` only render them. Tested by `app/figures.test.jsx` (#109). |
| Palette | `app/src/styles.css` `:root`, `app/validate_palette.js` | `pnpm run palette`; a real gate (§6.10). The rest of the token contract is pinned by `app/smoke/system.jsx` (§10.13). |
| Styles | `app/src/styles.css` (tokens, base components, shell), `app/src/css/<area>.css` (each screen area's rules, one owner each), `app/src/timer.css` | A new rule goes in its area's file (`sheet.css`, `today.css`, `planner.css`, `editor.css`, `runner.css`, `workout.css`, …); `main.jsx` imports them in cascade order. See `docs/DESIGN.md`, "Visual system". |
| Notifications client | `app/src/lib/push.js`, `app/src/notifications.jsx` | |
| Device screen probe | `app/src/screeninfo.jsx` | Measures the iOS safe-area bug on the device (§10.5). |
| Whose log this is | `app/src/lib/whoami.js` | Decided before the store mounts; per-person cache key; `X-Bushido-User` on every API call (§3). |
| Shared workouts | `app/src/lib/shared.js`, `app/src/sharedwith.jsx`, `app/src/lib/copyqueue.js` | The sharing chip under the title ("with Sam · in sync ›") and its panel (`ShareChip`, `SharePanel`, `useSharing`); someone's copy through the people endpoints, one write at a time (§3). The states in one table: `docs/DESIGN.md`, "Shared workouts as states". |
| The owner as trainer | `app/src/lib/trainer.js`, `app/src/trainer.jsx` | "For: You / Sam" in Plan a workout, the workout side switcher, "Sam's day", About you (§3). `placeEntries` is the one place day ids are minted for a batch, for anyone's log. |

---

## 2. Running, building, testing

```bash
pnpm install && pnpm start    # builds on first run, serves on :8099
pnpm run dev                  # Vite on :5173, proxies /api and sign-in to :8099 (run pnpm start alongside)
pnpm run build                # app/ → dist/
pnpm test                     # app suites + palette + SSR smoke + server suites
node app/starter.build.mjs    # regenerate content/starter.json and examples/plan.json
```

- **pnpm, not npm: never run `npm install` or `npm ci` at the root or in `app/`.** npm ignores
  `pnpm-lock.yaml` and writes its own tree. `mobile/` is the exception: it stays on npm
  (`npm ci` there): under pnpm its installed tree differed (e.g. metro 0.84.6 for
  0.84.5 at the top level), and EAS's cloud build would switch to pnpm, which only a real
  build could check.
- **A change under `app/src` is invisible until built.** The server serves `dist/` from
  disk, so no restart is needed after a build, but without one the running app is the old
  bundle while every test passes. To confirm a deploy picked it up, check that the
  `assets/…` hash in the served `index.html` changed.
- **Content files need no rebuild** — they are fetched at runtime — but run `pnpm test`
  after editing one anyway: the suites walk every session set by set and catch a bad
  property access in hand-written JSON here rather than on a phone mid-session.
- `pnpm test` at the root runs `scripts/test.mjs`: every app suite, then every
  `server/*.test.js`, each one even when an earlier one failed, then a PASS/FAIL line per
  suite and a non-zero exit if any failed (`pnpm --dir app test` and `pnpm run test:server`
  run each half). The app half is its `test:*` scripts in the runner's order: the handoff
  test, the palette check, the per-area suites (`test:fingers`, `test:streak`, `test:gear`,
  `test:progress`, `test:workout`, `test:tests` (test-result sessions), `test:lifts`,
  `test:presc`, `test:naming`, `test:md`, `test:starter`, `test:signout`, `test:whoami`,
  `test:shared`, `test:trainer`, `test:history`, …), `test:libsync` (every file in `mobile/src/lib` is its web
  original, less the native edits in `app/libsync.native.diff`), `test:cycles` (no import
  cycle in either app) and the smoke suite. A new `test:*` script must be added to the
  runner's list, which refuses to run otherwise. Tests read fixtures from `test/fixtures/`,
  never `data/`. Run a single suite while iterating; run the whole thing before you finish.
- **The generated content must not drift.** `app/starter.test.mjs` fails if
  `content/starter.json` or `examples/plan.json` no longer match what
  `app/starter.build.mjs` produces from `test/fixtures/plan.json`. Edit the fixture's
  shared parts (catalogs, categories, quick names, planner kinds), re-run the build
  script, and commit all three. The build script also scrubs design-history quotes that
  name a real person, and leaves out the content of removed features (`recommender`,
  `checkin`, `journal`, `achievements`): the fixture still carries them, as an old plan
  file does, and the app must ignore them.
- **Prompts are tested for neutrality.** `server/prompts.test.js` builds the planner's
  prompts as a fresh install would and fails on a gendered pronoun, a personal name or
  quota language.
- `server/http.test.js` boots real servers on temporary data directories and drives
  setup, sign-in and the defaults end to end, including the `legacy data:` steps that boot
  on a data dir full of removed features' entries and files. `server/config.test.js` and
  `server/auth.test.js` cover precedence, migration and sessions.

### What the smoke suite is for, and how to extend it

The smoke suite (`app/smoke/`) server-renders every tab, sheet and flow against real
content. It is the main defence for this codebase, and it has had to learn three lessons:

- **A missing door is invisible to a render test.** "The picker renders" passes when a
  card is unreachable. Reachability cases diff the content against what a screen lists
  (`ActivityChooser(every startable card is in a folder)`, the planner kinds, figures named vs
  figures registered). **Any new route into the menu needs that kind of assertion.**
- **A removal still renders.** The only way to catch a re-addition is to assert the
  absence (`TodayTab(empty day offers nothing)`, `TodayTab(legacy entries are ignored)`,
  `FabMenu(four doors…)`, `tabsFor(three tabs…)`, `SessionSheet(no add-ons, no strap)`,
  `Sheet(no second route to a second session)`, `SessionLog(the name box is not in the
  form)`, `Sheet(a lift-only session offers no clock)`).
- **A control that moved needs a test at its new address**, or the move is
  indistinguishable from a deletion (`SessionSheet(the header is Edit and Close…)` with
  `DetailsSheet(Remove workout at its foot…)`,
  `SessionDetails(name, gear, just miles and time spent, all in one place)`). Pin moves
  from both sides.

What SSR cannot catch: anything that only happens after a fetch resolves (the list is
empty during SSR, so callbacks never run), stale-closure double writes, and anything
depending on the iOS safe area. Two real bugs (a dead "mark set" button, a vanished
warm-up block) shipped with green suites and were found by screenshotting the running
app. For UI work, look at it.

---

## 3. Sign-in, Settings and configuration

### Sign-in (`server/auth.js`)

- **One owner account.** On first start with no owner the server prints a one-time
  `/setup?token=…` link; only that link opens `/setup`, so the first person to find the
  port cannot claim it.
- The password is hashed with scrypt and stored in `data/auth.json` (mode 0600) beside
  the key that signs session cookies. The cookie (`bushido_session`) is HMAC-signed,
  httpOnly, `SameSite=Lax`, `Secure` behind https, and lasts 30 days. Changing the
  password bumps a version in the cookie, which signs every other device out. Repeated
  wrong passwords lock that address out briefly.
- **The native app** (`mobile/`) signs in with `POST /api/auth/session` (username and
  password, JSON, throttled like `/login`) and gets the signed session value back instead of a
  cookie; it sends it as `Authorization: Bearer`, which `auth.check` verifies exactly as the
  cookie. Revoking sessions and changing the password sign it out too.
- **Bearer tokens** for machine callers: `Authorization: Bearer <secret>` with
  `BUSHIDO_API_TOKEN` only. The Totem bridge secret is not accepted: it is for
  Bushido calling Totem, and nothing calls Bushido with it.
- **Sign-out takes the log off the device** (`app/src/lib/signout.js`, run from
  `main.jsx` on `/?signout=1` before the store mounts): freeze every tab's cache writes,
  flush, confirm before losing unsynced entries, retire this device's push subscription
  (best effort, bounded), `POST /api/auth/logout` (revokes, sends
  `Clear-Site-Data: "cache"`), and only on its confirmation clear `bushido:`/`rung:`
  storage and every cache except `bushido-shell-*`. Every cache write in `lib/store.js`
  goes through `makeLocalPersist`, which refuses while signed out or signing out; keep
  it that way. Tested by `app/signout.test.js`.
- **`BUSHIDO_AUTH=proxy` disables login** for an install behind something that already
  authenticates every request. In that mode anyone who can reach the port owns the log.
- **An install upgraded from before sign-in existed** gets `"auth": { "mode": "proxy" }`
  written into `data/settings.json` by the first-start migration, so an upgrade cannot
  lock the owner out. `BUSHIDO_AUTH` beats the file in both directions
  (`BUSHIDO_AUTH=password` forces sign-in on). **The browser cannot change the auth mode**
  — `config.update()` deliberately ignores it; that is a decision for whoever controls the
  server's files or environment.
- Lost password: stop, delete `data/auth.json`, start, use the new setup link. The log is
  untouched.
- Signed out, `/api/*` answers `401` with `X-Bushido-Auth: login` and pages redirect to
  `/login` (or `/setup`). Built assets are public.

### Settings (`/settings`, `server/pages.js` + `server/config.js`)

Stored in `data/settings.json` (0600). Sections:

| Section | Holds |
|---|---|
| Account | Change password; shows the auth mode and its source (read-only). |
| AI | Claude Code CLI path, optional API key (passed to the CLI as `ANTHROPIC_API_KEY`), model, and a **Test** button (`POST /api/settings/ai/test`). |
| About you | Name and free-text notes given to the workout planner. |
| Training plan | Download; import a file; use the example; back to the starter. Replacing `data/plan.json` copies the old one to `data/backups/plans/` (never rotated) first. The log is never touched. |
| Integrations | Totem bridge URL, secret or `.env` file to read `BRIDGE_SECRET` from, habit id, and the habit sync toggle. |
| Strava | The Strava API app's client ID, secret and optional redirect URI. Everyone connects their own account in the app. |
| WHOOP | The WHOOP app's client ID, secret and optional redirect URI. The owner connects in the app. |
| Other local services | Notify core directory, athlete-profile (brain) file the planner may read, timezone. |

Secrets (`ai.apiKey`, `totem.secret`, `strava.clientSecret`, `whoop.clientSecret`) are
never sent to the browser; they are masked, and a masked value posted back is ignored. Each
section keeps only the keys `blank()` names, so a removed setting is dropped on the next save
(this is how `totem.goals` and `links.krakatoaDir` leave an older `settings.json`).

### More than one person (`server/users.js`, `app/src/lib/whoami.js`)

- **The owner's files never move.** The owner's space is the data dir itself; anyone
  else's is `data/users/<id>/` with the same file names. `spaceFor()` in `server.js` is
  the only place a log, backup or plan path is built; do not reintroduce a
  module-level `STATE_FILE`.
- **Identity is a verified Cloudflare Access JWT, never a bare header.** Present but
  invalid, or valid for an unknown email, is a `403`, never a fallback to the owner.
  Absent is the owner, which is exactly plain proxy mode's existing trust.
- **One device never mixes two logs.** Whose log is open is decided before the store
  mounts; a switch is a full reload; each person has their own cache key (the owner keeps
  `bushido:cache-v1`); every API call carries `X-Bushido-User` and the server refuses a
  mismatch with `409 switched`. All four are load-bearing.
- **Integrations are the owner's; the AI is everyone's.** `featuresFor(space)` turns WHOOP,
  habit sync and notifications off for anyone else (they are the owner's grants),
  which must render exactly like an install that never set them up.
- **Strava is everyone's own, and Bushido holds it, the owner's included.** Once Settings
  has a Strava API app (`config.strava()`), each person connects their OWN account
  (`/api/strava/connect`, `/strava/callback`; refused while acting as someone), and the
  grant and cache live in their space (`strava-oauth.json`, `strava.json`). The client is
  `server/strava-api/`. The owner's client also keeps the full activity mirror
  (`strava-activities.json`) and is the only place Totem gets Strava from:
  `POST /api/strava/owner` runs one of `STRAVA_OWNER_METHODS` on it for Totem's goals, agent
  tools and CLI. Never give Totem a grant of its own again; one holder per account.
- **The owner's WHOOP is held here too** (since 2026-10-14; it was the Totem bridge's). Owner
  only: Settings has the WHOOP app (`config.whoop()`), the owner connects in the app
  (`/api/whoop/connect`, `/whoop/callback`), and the grant is `whoop-oauth.json` in the data
  dir. The client is `server/whoop-api/client.mjs`. Totem's sleep habit and Krakatoa's calorie
  burn read it through `POST /api/whoop/owner` (`WHOOP_OWNER_METHODS`: `status`, `training`,
  `sleepNights`). Habit sync and
  the "logged" push run only for the owner's writes. `ai` is on for everyone once a CLI is
  configured AND runs (`aiUsable` in server.js: an executable file whose `--version` did not
  fail), and every run is built from ONE person's space (`aiRun(space)` in server.js;
  §7 says what a non-owner's run can read). Without one it is off for everyone, the owner
  included (#55): Plan a workout is Build it myself alone, and Settings → AI is where the
  owner learns why. A refusal (`ai-not-configured`) is remembered for the rest of the page's
  life (`aiOffered` in `lib/plannerapi.js`), so reopening the planner does not offer the model
  again.
- **About you is per person.** The owner's is in Settings, as always. Anyone else's is
  `about.json` in their space (`aboutFor`/`writeAbout`), edited by them (`/api/about`,
  profile → You) or by the owner (`/api/people/:id/about`, "About Sam" in Sam's day), and
  falls back to the name in People. Prompts take the name and notes of the person the run
  is for, never the owner's.
- **Only the owner is an admin**: Settings, People and acting-as are refused to anyone
  else. The `bushido_as` cookie is honoured only when the real requester is the owner.
- **Shared workouts and the owner as trainer are in [docs/people.md](docs/people.md)**
  (moved there in #98, word for word; read it before changing `lib/shared.js`,
  `lib/trainer.js`, `lib/copyqueue.js`, `server/sharedsync.js`, `peopleRoute`,
  `sharedwith.jsx` or `trainer.jsx`). What must never break:
  - **A copy is an ordinary entry in THEIR log**, written through the people endpoints,
    never through the owner's store or cache. It carries the workout's shared facts and
    the owner's exercises, never the owner's numbers (`SHARED_OUT_KEYS`), and is shown
    without the owner's words (`planShown`), which every write puts back (`withStoredWords`).
  - **Sync is on the server** (`commitSynced`, `intentOf` in `server/sharedsync.js`):
    structure crosses, numbers never do; identity is a `uid` minted once; a write with a
    matching base is structural intent, anything else is numbers only; **logged data is
    never removed by anyone else's write**; every synced write gets a receipt.
  - **Together** (a circuit done on one clock, #68) fills blanks only, decides from a fresh
    read, is offered only where it can help, keeps a miss across Close, and says honestly
    who it missed (THE TOGETHER RULE above `togetherWrite` in `lib/trainer.js`).
  - **Planning for someone** writes only into their log, `done: false`, stamped
    `plannedBy`; a plan for several people carries no loads (`noLoads`, `withoutLoads`);
    a draft is kept once (`keepKey`, `isKept`).
  - Owner-only, hidden while acting (`planPeople(me)`, `sharePeople`).
- Pinned by `server/users.test.js`, the people cases in `server/http.test.js`,
  `app/whoami.test.js` and the `tabsFor`/`PlanFlow(no AI…)`/`ActingBanner`/`PeopleCard`
  smoke cases.

### Precedence

**Environment variable → `data/settings.json` → default.** Every resolved value carries
its source, and the Settings page shows "set by BUSHIDO_X" and disables the field rather
than offering an input that silently does nothing. Keep that property when adding a
setting: add it to `blank()`, resolve it through `src()`, surface the source. Every
variable is listed in `.env.example`.

**Which content file the app runs on** (`config.planFile()`), first match wins:

1. `BUSHIDO_PLAN_FILE`, or `BUSHIDO_CONTENT_DIR/plan.json`
2. `data/plan.json` — the owner's own plan (imported in Settings, or carried over by the
   migration). Untracked.
3. `plan.file` in settings
4. `content/starter.json`

There is no `content/plan.json` in the repository any more. Nothing in the repo should
assume which plan an install runs on; code must work against the starter.

### Defaults off

A **fresh install** (no `data/state.json`) gets: sign-in on; no AI unless a `claude` CLI
is found (`CLAUDE_BIN`, `~/.local/bin/claude`, then `PATH`); no bridge, so habit sync is
off; no WHOOP or Strava app, so both are hidden; no notify core and therefore **no
timers at all**; no brain file; starter content. AI routes answer
`503` with `code: "ai-not-configured"` and the planner offers only Build it myself; nothing else is
affected.

An **existing install** (`state.json` present, no `settings.json`, no `auth.json`) is
migrated once, and the migration does exactly two things: it writes `auth.mode: "proxy"`
(the old version had no login, so an upgrade must not lock the owner out; a data dir with
an owner account is never switched to proxy), and it copies a legacy tracked
`content/plan.json` into `data/plan.json` if that file is absent. A `git pull` deletes
that file first, so in practice the owner restores it with
`git show 'HEAD@{1}:content/plan.json' > data/plan.json` (deploy/README.md); the server
warns at start-up when a migrated install is running on the starter. Every other setting
(bridge, notify core, brain file, timezone, About you) starts off or
blank, exactly as on a fresh install, and is configured in Settings. After that first
write, `settings.json` is the only answer. Keep the migration that small: no deployment
paths or personal values belong in code.

When adding an integration: off by default, configurable in Settings with an env
override, and its absence must render exactly like the app before it existed.

---

## 4. Data, sync and history

- `data/state.json` is the training log and the one file with no upstream copy. Every
  write snapshots the previous state to `data/backups/` (last 60 kept). Back up with
  `GET /api/export`, not by copying files. Never hand-edit, delete or "clean up" it.
- **Sync is last-write-wins per entry id**, on each entry's own `updatedAt`. The client
  runs the identical merge locally. Deletes are tombstones so a stale device cannot
  resurrect them. The client keeps a `localStorage` cache and an outbox; the service
  worker never serves `/api/state` from cache, because a stale log that looks live is
  worse than an honest failure.
- The client PUTs the whole log on sync. "Newer than what is on disk" is therefore not
  "new": anything that fires on a change (notifications, habit sync) must compare against
  the previous state and act only on a real transition (`completedDailyEntries`).
- **Entry ids are derivable on purpose.** `daily-<date>` is the main session;
  `daily-<date>-<optId>` an extra; a repeatable card's further copies take
  `-2`, `-3`… (`extraEntryId` in `lib/store.js` is the only thing that mints one, and only
  for a new workout on a day that already has one). Two offline devices doing the same act compute the same
  id, so the merge has something to agree about.
- **Done once something is done on it or its day has passed, unless marked undone**
  (docs/DESIGN.md D2 since 2026-10-25; the owner's D10 since #74). A workout LOGGED on
  today or an earlier day is written `done: true` (`doneWhenPlaced`). A PLAN kept for
  today (`placeEntries` with `data.plan`: Plan a workout, the timer's "Add to Today", a
  plan for someone else) and anything put on a later day is written `done: false`, and
  `isDone()` reads that as not done while its day is to come; ON its day, done once it is
  `touched` (a number logged on it or typed into its plan's sets, `loggedOn`; its run
  started; Mark done's `doneAt`); from the next day on, done, touched or not. Planning is
  not training: a plan put on today counts for nothing (streak, habit, Progress, "last
  time") until its first set. A plan put on an earlier day is logging after the fact and
  is written done. That is a READ rule: nothing wakes at midnight and nothing is
  rewritten. The sheet's done chip, flipped to undone (**Mark undone**), writes `done: false` plus `undone: true` (`markDone`, the only
  writer of `undone`), which no date ever flips back; **Mark done** writes `done: true` and
  drops the marker. `done: true` beats everything; an absent `done` means true (older
  entries predate the flag). A `done: false` with no marker on a day that has passed is
  done, and that includes every entry stored before the rule: a session once planned and
  never ticked now counts. A shared copy (always `done: false`) follows the same rule on
  its own side. Use `isDone()` — never entry existence, never the raw flag —
  for streaks, load, hard-day counts, charts, habit sync and notifications. It has three
  copies, kept word for word with the helpers it reads (`touched`, `loggedOn`) by
  `app/done.test.js`: `lib/store.js`, `server/notify-facts.js`
  (the server's; it takes the configured timezone's today) and `mobile/src/lib/store.js`.
  - **Transitions are about writes, not dates.** The "logged" push fires once, when a
    write first makes an entry `announceable` (`completedDailyEntries`): `isDone` AND its
    run ended, a done tap (`doneAt`, stamped by `markDone`), something logged on it
    (`loggedOn`: in `out`, or a set typed into its plan), or written done about an earlier
    day. So picking a session for today counts for the habit at once but is announced when
    the first set or effort is logged; a plan kept for today counts and is announced with
    its first set (its run starting counts for the habit, not yet for the push); a workout
    logged after the fact is announced as it lands; a planned session's day passing is
    never announced. The habit record for a day leaves out sessions not done yet and picks
    them up on the next write after they are, because every sync re-sends every day's
    record whole.
  - **An old client's untick is kept as one.** Before this rule, unticking wrote a bare
    `done: false`, which now reads as done. New code never does that, so the server's merge
    (`keepUntick` in `server.js`) adds `undone: true` when a bare `done: false` replaces an
    entry stored as done, and keeps a marker the stored copy already has. An entry already
    stored as `done: false` without one (a plan, a legacy entry) is never touched. The one
    exception is `undone: false`, which only new code writes, and only when it must: an Undo
    of a done tap putting back an entry that was never marked, over one the merge would
    otherwise mark (`markDone(entry, doneState(before))`, #77). The merge honours it only
    over the result of a tap (stored `undone: true`, or a `doneAt`) and never stores the
    key, so the entry goes back exactly as it was; anywhere else it is dropped and the write
    read as before, so an old client echoing it is still kept as an untick.
  - **"Done" no longer means "finished running".** A session logged for today is done
    before it starts (and a plan is, once touched), so "Start" asks `canStart()` (on today and later always, a finished run
    included, which Start reopens (#75); on an earlier day, only once undone) and the
    sides runner hands over by what was finished on screen.
- **Nothing rewrites history to suit a component.** Old shapes are read as they are
  (positional lift sets, `out.notes` on old entries, `out.intensity`/`out.effort`, the
  retired `hard-home` card id). New code adapts to stored data, not the reverse.
- **Entries of removed kinds stay and are ignored.** A log may hold `checkin-<date>`,
  `journal-<date>`, `journal-custom`, `quota-<monday>` and `achievement-<id>` entries.
  Every reader selects the kinds it reads (`daily`, `bodyweight`, `gear`, `test`,
  `skip-workout`, `timer`…) rather than dropping the ones it does not, so these are never a
  workout, a streak day or a chart point, and nothing filters out a live kind such as an
  undated `timer` preset; the merge,
  export and backups carry them untouched. Never write a migration that drops them.
- Non-log state lives beside the log: `data/drafts/` (AI workout drafts, not entries;
  at most eight per person, a week old at most), `data/whoop.json`, `data/strava.json` (caches),
  `data/vapid.json` (push identity — **deleting it silently breaks every subscription**),
  `data/push-subscriptions.json` (a secret: endpoint + keys is enough to push to a
  device). An older install may also have `data/coach/`, `data/coach.json` and
  `data/goals.json` from removed features: nothing reads or deletes them.

---

## 5. Content: the plan file is the content API

No training content is hardcoded in the app. Sessions, catalogs, categories
(`quotaCategories`, a name kept from the quotas because plan files carry it), planner kinds,
quick names and gear kinds all come from the content file, so the programme can change with
no rebuild. An older plan file may also carry `recommender`, `checkin`, `journal` and
`achievements`: the app ignores them, and the test fixture keeps them to prove it.

- **Sessions** are objects in `dailyMenu` with `role` (`session` / `adjunct` / `rest`), a
  `protocol`, `outputs` (log fields) and `logSpec` (per-set logging). Output types:
  `slider`, `toggle`, `choice`, `grade`, number; `optional: true` stops a field blocking
  "logged". An output with `chart` becomes a progress chart. `levelFrom`, `nameFrom` and
  `minutesFrom` let a session rewrite its own entry from what was logged.
- **Every menu session needs a `sched` block** (category, venue, finger load,
  `repeatable`, sport declarations); the suite fails otherwise. `sched.discipline`
  (`bouldering` / `rock-climbing`) says which folder of Log a workout the card sits in.
  A card without one (every card of a plan written before it existed) is filed by what it
  says about itself (`folderOf(opt, plan)`, #81): climbing if its `discipline`, its
  category's discipline or `sched.whoopSport` says so, then Bouldering if it grades only
  on the V scale (or is named for bouldering), else Rock climbing; anything not climbing
  lands in "From the plan", never guessed into a sport. A declared folder always wins.
  Where the folders sit (after the sports catalog, with one Climbing door under Recent)
  is decided in `picker.jsx`, not by content, because the owner's plan file is not in the
  repository.
- **A session is never deleted, only `retired: true`.** Every logged entry's `optId`
  resolves against `dailyMenu`; removing a card orphans every day it was trained. A
  renamed card lists its old ids in `aka`; a card that inherits history from a split card
  lists them in `priorIds` (history only — only one card may answer to an id). Charts that
  span a split read both ids, or the series truncates and looks like a month off.
- **Every exercise has a `how`**: a `figure`, a one-line `gist`, three to five short
  `steps`, the one `watch` error, optional `easier`. The length limits in
  `workout.test.js` are the feature: long protocol prose demonstrably did not get read
  mid-session. Figures are hand-drawn SVG, kept as data in `lib/figuredata.js`, because
  accurate, licensable photos of these drills mostly do not exist and the app must work
  offline; the smoke suite checks every named figure exists and every figure is used.
  Every person is built by `body()` from the one skeleton (`BONES`), hands and feet are
  placed by IK so they touch what they hold or stand on, and each figure has ONE cue in
  the accent on what its `watch` is about (#109, the vocabulary is at the top of the
  file). The 50×42 thumbnail is the primary size: each figure is framed on its person
  (`view`), its cue is at least 2px there, and a close-up (`detail`: a finger on the
  edge, the tall back) is drawn beside the figure on the card, never on a thumbnail. A
  `sided` figure is mirrored for an exercise named "right" (`mirrored`).
  `app/figures.test.jsx` holds limb lengths, contacts, framing, cue width, poses that
  visibly differ, heads that follow their spines, limbs that never fuse, and the native
  copy.
- **Every claim is graded and sourced.** `evidence.grade` is one of `rct`,
  `controlled-trial`, `observational`, `mechanistic`, `expert-consensus`, `folklore`;
  `transfer` states what is assumed versus demonstrated. Verify citations against the
  paper, not a summary — secondary summaries have had sample sizes wrong. If you cannot
  source a session, say so in it.
- **The catalogs are content.** The 91-activity catalog (`outputs[].type: "activity"`),
  the lift catalog (`type: "lifts"`: exercises, implements, groups) and the per-climb
  `styles` vocabulary live on their fields. Both WHOOP and Strava mappings read the
  activity catalog, so there is one list, not three. Adding a sport or a movement is a
  content edit.
- **The exercise library is content too** (#63). `content/exercises.json` (`{ version: 1,
  groups, exercises }`) is merged into EVERY `type: "lifts"` field by `server/library.js`
  as a plan is served and as the planner reads it, never written into a plan file. Join by
  `key`; the plan's fields win and the library fills only what a plan entry lacks (`how`,
  `video`, `tags`, `equipment`, `measure`, and `muscles` when the plan has none), so an
  entry for an exercise the plan has needs only its `key` and what it fills (#64 writes
  most of them that way); a library key the plan has under another spelling or an `aka`
  (`pushup` for `push-up`) fills that exercise rather than adding a second, and that key
  and its `aka` become the exercise's aliases, so typing it still finds it; a library
  exercise the plan lacks is added, and needs a `name` and a `group` or it is left out with
  one warning; `aka` is unioned; groups are the plan's, then the library's new ones.
  `version: 1` is required. A field of the wrong shape (`aka` not a list of strings, a `how`
  without a gist and steps, an http video) is dropped from its entry and counted in one
  warning. A missing file is silent and an invalid one is logged once; either way the plan
  is served byte for byte. `BUSHIDO_EXERCISES_FILE` points at another file (the
  test suites use `test/fixtures/exercises.json`). An exercise's `key` is forever: logged
  history points at it.
- **`plannerKinds`** are grouped by discipline (`groups`), with `collapsed: true` groups
  rendered as `<details>` so every card stays in the page for the reachability test. Every
  `activity`, `category` and `icon` a kind names must be real (`hasIcon` in
  `lib/icons.jsx`); the smoke suite checks it.
- Personal facts about a user do not belong in content. Content is programming; who the
  athlete is comes from Settings → About you (and optionally a brain file).

---

## 6. Conventions and invariants

### 6.1 Safety rules

- **The two finger rules are no longer enforced by anything, and say so.** No hard finger
  day the day after another (`hardMinGapDays`) and no more than `hardCap` a week used to
  block the recommender's and the coach's offers. Those offers are gone (2026-10-25), and
  placing a session (`placeEntries`, `pickMain`, `addExtra`) never consulted the rules, so
  `lib/recommend.js` shrank to `lib/fingers.js`. The workout planner's prompt still tells
  the model not to write a fourth hard finger day or one the day after another. If a
  surface that OFFERS sessions ever comes back, it must read the rules from
  `lib/fingers.js` (`hardDates`) before offering, not after.
- **`isHardEntry()` decides what an old climbing week reads as.** It was the most
  load-bearing predicate in the app while the rules blocked, and it is now what the
  Progress Climbing charts count (`fingers.test.js`). Order: a session that cannot load the
  fingers never counts; then what the user logged (`out.hardFingers`, pre-filled from
  `sched.fingerLoad`); then the plan's declaration. Changing it rewrites history.
- **Climbing is not in the activity catalog and must not be added.** Climbing sessions are
  `dailyMenu` cards that ask the hard-finger question; a second way to log climbing is a
  way for a hard finger day to land where nothing asks the question. Hence
  `choiceForSport` returns null for climbing sports, `laneCandidates` never falls back to
  the workout card for a climbing category, and the unlogged-workout card offers a WHOOP or
  Strava climb only as a `climbing: true` row whose "Log it" opens the climbing folders
  (`onClimb`), never the workout card, "just miles" or "warm-up". The folders in Log a
  workout are doors to the climbing cards, not catalog activities.
- **Hard finger days count what was LOGGED, never what was planned or offered.**
  `hardDates` reads only done entries.
- **A training load the app computes must never be invented.** `resolveCeiling()`
  (`lib/force.js`) returns the critical-force-derived ceiling — CFmin or CF−6 kg,
  whichever is lower, offset per block via `loadCeiling` — and returns **null with the UI
  saying so** when no test is logged.
- **Critical-force charts carry a ±21% band** (the measured test-retest CV). Do not narrow
  bands to make a trend look real; no noise band belongs on a grade chart.

### 6.2 Resolving and accounting

- **Always `optFor(menu, optId)` for entries.** A raw `menu.find` against a renamed card
  returns nothing, and the failure is a silent wrong answer, not a crash: entries vanish
  from filters and day lists, and `isHardEntry` falling through once turned bike rides
  into hard finger days. Lookups starting from the PLAN (`mutex`, `stacksWith`,
  `addAgain`) are fine as they are.
- **A day is a list of sessions.** Day-level accounting (load calendar, hard finger days)
  takes the heaviest session; training load sums them. Only cards with
  `sched.repeatable: true` may appear twice (the free-form workout card and the
  `planned` container; `lifts.test.js` pins that they are the only two).
- **Never pass a function with optional parameters straight to `.filter`/`.map`.** The
  index lands in the second parameter. This once blanked the whole app inside a
  `useMemo`, and SSR could not catch it. Wrap: `.filter(g => isX(g))`.
- **A component holding a copy of a synced entry is showing the past.** Re-derive from
  `entries` every render and key open sheets by ID. Batch multi-entry writes (`placeAll`)
  so the second write sees the first. Give a screen ONE writer (`onRun(run, { out, done })`
  in the runner). Each of these was a real bug.

### 6.3 "Just miles" and categories

- **"Just miles" / warm-up are not training.** `data.training: false` (`isTraining`)
  counts for gear mileage, streak, habit and Progress miles, and is excluded from training
  load (sRPE, the load calendar) and from the planner's "logged in the last week" context.
  Absent means training. Marking one also names it (`out.titleFrom: 'casual'` →
  "Commute", `'warmup'` → "Warm-up"), and unticking removes only the app's name.
- **One category per entry.** `categoryOf(entry, menu)` (`lib/category.js`): `out.category`
  beats the card's `category`, which beats the catalog activity's (`categoryFrom:
  "activity"`). A planned trip with a lift and a ride is two entries, not one entry in two
  categories (§6.6).

### 6.4 Logging forms

- **What a card asks follows what was answered.** An output field declares `when`
  (`{ "activity": ["run","bike"] }`, `"*"` for "once answered", or `{ shape: [...] }`
  resolved by `gateResolver` in `lib/activities.js`, which must be passed wherever outputs
  render or prune). Unanswered fields are hidden; **a hidden field's value is dropped** by
  `pruneHidden` (hidden data that still charts is a log disagreeing with itself). Only
  fields that declare `when` are pruned.
- **A number the app could guess is a placeholder, never a value.** Estimated duration,
  derived speed, an unanswered slider: pre-filled numbers get confirmed without reading.
  A blank `felt` is unanswered, not "spot on". The exception is the runner, which shows a
  target the user asked for; the target stays on `data.plan`. An unanswered slider is
  drawn as a placeholder too (`.slider.unset`, `RangeSlider unset`): an empty track and a
  hollow thumb on the default, until it is moved or tapped.
- **A number box is a text box that owns its text** (`NumInput`). Do not put
  `type="number"` back on a weight box: a controlled numeric input eats the trailing dot
  in "37.". Blank is `null` except in the lift log (`''`). Nothing negative, one dot, comma
  is a dot.
- **Time spent is app-level** (`out.minutesSpent`) on every card. Precedence lives in
  `lib/minutes.js`: typed → session-declared (`minutesFrom`) → attached WHOOP → attached
  Strava moving time → workout-mode clock → the card's estimate. A typed zero is an
  answer; a measured zero is not. `resolveMinutes()` preserves an old typed correction
  (`minutesSource: 'typed'`) against recomputation. Several attached measurements SUM.
- **A rename lives on the OUT** (`out.title`), because saving any output recomputes
  `data.name`. Order: the user's words > the planner's title > the card.
- **Grades are picked off a ladder, never typed.** `lib/grades.js` owns the only scales.
- **Grade encoding is a data contract** (#81). A stored grade is a NUMBER, and every value
  on the old ladder (5.7–5.12 with −/+, V0–V10) reads exactly as it did; the encodings only
  gain values. Widening the ladder did turn some numbers that were off it, and so shown raw,
  into rungs (`7.1` is now 5.7−, `12.3` 5.12+, `13.2` 5.13, `10.25` 5.10c, `11` on a V card
  V11); nothing else moved. Both are pinned in `workout.test.js`.
  - Routes, plus/minus: `base.tenth`, tenth 1 = −, 2 = plain, 3 = + (5.10− = `10.1`,
    5.10 = `10.2`, 5.10+ = `10.3`, 5.7 = `7.2`). The original encoding, unchanged.
  - Routes, letters (5.10 and up only): `base.x5`, a = `.05`, b = `.15`, c = `.25`,
    d = `.35` (5.10a = `10.05`, 5.11b = `11.15`). Chosen so the two interleave in numeric
    order: a < − < b < plain < c < + < d < the next grade's a. `Math.max` over a mixed log
    is still the hardest; nothing parses a label.
  - The route ladder is 5.5–5.15 (no 5.5−, no 5.15+); boulders are V0–V17 as integers.
  - Anything else is OFF-LADDER (a hand-typed `10.4` from the "enter 10.4 for 5.10d"
    days, an integer typed before the ladder): shown raw, never rounded onto a rung, never
    plotted, never "the hardest".
  - Which ladder a number is on is said by the FIELD, never guessed from the number (V8 and
    5.8 are both near 8): `climbLog.scale` on the exercise (`'v'`, else routes), a per-rep
    `grades` list is routes, a `type: "grade"` output is routes, and an output keyed
    `hardest` is V (`scaleOfExercise`, `scaleOfOutput`). `climbsOf(opt, out)` is the one
    reader of a session's climbs; metrics, the Log row line and the pyramid all use it.
  - Which way a route picker WRITES (letters or plus/minus) is a device setting
    (`routeSystem`, `bushido:route-grades`, plus/minus by default), switched where grades
    are entered. A value written the other way keeps its own label and its own option.
  - Charts plot the rung's index on the full ladder (`gradeIndex`/`rungLabel`), never the
    decimal; groupings use the whole grade (`bandOf`: every 5.10, lettered or not, is
    band 10). `grades` is the one logged field that is a LIST (one per rep, kept the length
    of `reps` by `fitGrades()`; `writeSet()` skips `Number()` on it).
- **How a climb went is `outcome`** on its record: `onsight` (routes only), `flash`,
  `send`, `fell`; `tries` is how many goes, optional. `fell` is kept equal to
  `outcome === 'fell'` so an older app reads a new record. A record with no `outcome`
  (every record before #81) reads as it always did: a fall if `fell`, otherwise climbed
  clean (`outcomeOf`, `isClean`). A down-climb only is climbing but not a send. "Hardest"
  on Progress and the Log is the hardest SENT (`hardestSent`), with "tried" said as such.
- **Described climbs win over the typed "hardest" field.** On a ladder where the session
  graded its climbs one by one, the hardest, the pyramid and the grade filter read those
  climbs and their outcomes; the card's own "hardest" field (one number for the evening,
  usually the hardest tried) counts only on a ladder with no graded climb, where it is all
  there is and is read as a send (`hardestSent`, `hardestTried`, `pyramidOf`).
- **Per-climb detail is opt-in per entry.** Off by default; presence of the `climbs` list
  is the state. While on, the list is the count: it is stepped (`stepClimbs()`, `Add`,
  `Remove` with Undo), never typed, because typing "12" passes through "1" and refits the
  list. Switching it on keeps the count (`detailOn`; 25 problems stay 25, up to
  `MAX_CLIMBS`, 99, the bound the per-rep grade pickers share). Switching it off strips the
  list, and asks first when anything was said on it (`saidIn`). Per-rep grade pickers have
  the same bound (`repCount`), so a lap's grade and its record always pair up.
- **Described climbs are the count** (#97). With the detail off a row counts its `reps`.
  With it on, the list holds the count as blank records, which are the count standing in
  (often the plan's prefill), never climbs: once ANY climb in a row is described (something
  said on its record, or a doubled lap's grade picked), the described climbs are the row's
  count; until one is, `reps` stands. `climbsCounted` in `lib/grades.js` is the one statement
  of it, and every reader goes through it: `climbVolume` (Climbs per week, `climbLine`),
  `lengthsIn`, `totalReps`, and the set logs' foot (`climbTotals`). The form says the rest
  are "not described, so not counted". A read rule: nothing stored is rewritten, and a row
  whose climbs are all described reads as it always did. The rule is per EXERCISE (#111):
  once a climb in any of its sets is described, every set of it with the detail on counts
  its described climbs (`anyTold`; callers pass the exercise's rows), or Add set's copied
  count read as climbs ("2 described, Add set, 4 routes"). The starter's Bouldering and
  Rock climbing exercises declare `addSets: false`: a day of routes is one list, and Add
  route is its one door.
- **One climbing line everywhere** (#97): Today's row, "Last time you did this" and the Log
  all say `climbLine` ("5 routes · hardest 5.10"), never "1 set". A card's typed "hardest"
  field is left out of the form while the session has graded climbs on its ladder
  (`mootHardest`): every reader takes the climbs then, so it was a second, ignored answer.
- **A climbing card being logged opens on its log** (#97): on a sheet for today or earlier,
  a card whose log counts climbs (`climbLogLeads` in `session.jsx`) shows its dose, "last
  time", the log, then the protocol and evidence in one fold ("About this session",
  `SessionAbout`). A day still to come is planning and keeps the protocol open.
- **Lifts are chosen at log time**, so they are `out.lifts` (one record per exercise with
  `implement` and `sets: [{ reps, weight }]`), not `out.sets`. Rows store their own
  `name`/`implementLabel` so retiring a catalog entry never blanks history. The exercise
  is searched, not scrolled (`searchExercises`: name-prefix > word-prefix > alias >
  substring > group, every word must match). A new exercise has one blank set; adding a
  set copies the previous one. `weightLabel` per implement says what the number means;
  `liftVolume` does not double dumbbells.
- **Planned lifts are the log** (the owner's D11, #74). Most planned lifting is done on the
  sheet, in the plan's own boxes, never through the runner that writes `out.lifts`. So
  every reader of lifting (`lastLift`, `rememberedWeightMode` and its server twin
  `rememberedModes`, the row line `liftedLine`, the session history, the Progress lift
  charts and exercise filter) reads `liftsDone(entry)` in `lib/lifts.js`: the logged rows,
  plus, on a planned entry that `isDone` and is dated on or before today, each plan lift
  item that no logged row with a number stands for (by uid, else by exercise), as a row
  in the runner's shape (holds as seconds, a circuit item once a round). So a run left
  after one exercise, or one lift added by hand, covers only what it logged. A BLANK
  logged row that stands for an item (a circuit's counted exercise, `{ reps: '' }` a
  round) is that item, read once, never a second exercise (#111). On the plan's
  own day only the sets typed into count (a plan done by one set is not every target
  lifted); from the next day on, every set with a number (done as written). Read, never
  written. A row names its exercise by `key` (`liftKeyOf` also reads an older row's
  `exercise`). A control that says "did this set as planned" must write `typed`: the sheet's
  ✓ does (`tickSet`, #79), and on a done plan's earlier day the ✓s are read, not toggled,
  the way `liftsDone` reads it (`setTicked(s, asWritten)`).
- **Edited is not ticked** (#111). A number typed or stepped writes `typed` (the log,
  D11); a ✓ writes `typed` AND `ticked`. The ✓ shows `ticked` (`setTicked`); a set only
  edited (`setEdited`) reads as logged everywhere (`setLogged`, `liftsDone`, the Today row's
  "k of n sets") and is drawn with an accent ring, and a tap on it TICKS it. Only a tap on a
  ticked set takes the tick off, with both marks ("I did not do this one"). Before, the two
  were one mark, so "+5, lift, tap ✓" un-logged the set. A set ticked before the mark
  existed carries `typed` alone and reads as edited. Doing mode folds an exercise and moves
  on by ticks only (`itemTicked`), so tuning every weight first finishes nothing. Every
  copy that drops `typed` drops `ticked` (`unmarked`, `withFills`, `crossingSet`, the
  server's `newPlanSet`); `keepTyped` keeps both.
- **What crosses to someone else's plan** is `crossingSet` (lib/shared.js, #111): never a
  weight or a note, and a lift set the owner typed into or ticked crosses BLANK (it is the
  owner's log, and as a target it read on their side as lifted the next day); an untouched
  target crosses as written. The server's sync carries no lift numbers at all
  (`freshItem`), which `sharedsync.test.js` pins.
- **What a lift's weight means is switched once per exercise** (#58; moved off the set
  row in #93). On a card (lift log, planner editor, doing mode; web and phone) it is
  one switch beside the implement (`ModeSwitch`, "on the bar ⇆"), and every flip shows
  a toast with Undo (`modeFlip`); the runner's is the same switch beside the implement
  under the exercise's name (#111: it was a pill 6px under the big weight that flipped in
  silence), and the big weight says only "lb".
  In a set's cell the weight says only its unit (`weightUnit`: "lb"): the switch used
  to be the cell's biggest target, and a tap aimed at 90 made it 90 per side. Switched
  when the implement has more than one meaning: dumbbell and kettlebell "per hand" / "1 DB"
  (one dumbbell), barbell, EZ, trap, Smith and landmine "on the bar" / "per side";
  anything else keeps its declared label and no switch. The choices are code
  (`weightModesFor` in `lib/lifts.js`, each `{ value, label, short, box, partial }`:
  `box` is the box's words, `short` a card header's, `label` the full wording that
  summaries and "last time" use), overridable per implement with `weightModes` in
  content (first is the default, `[]` turns it off; `partial: true` marks a number
  that is not the whole load). Only a departure from the default is stored, as
  `weightMode` + its `weightLabel` on the row or plan item (never `weightMode: null`),
  so a row with no mode (every row before #58) reads exactly as before. A mode the
  row's implement does not offer is no mode: the row reads as its implement's default.
  - **The rule, written down after two review rounds in which every heuristic
    opened a new case** (also above `rememberedWeightMode`):
    - Memory is READ one way only: from what was LIFTED (`liftsDone`, §6.4 "Planned
      lifts are the log") with a number on it, on entries done (not marked undone) and
      dated on or before today; the newest decides, a row in the default included. A
      plan still to be done is never a choice; one done is, because its boxes are where
      its sets were done.
    - Memory is APPLIED once, when an exercise is created, never again: a new row in
      the lift log (`addLift`, or picking its implement), a new exercise in the
      editor (`appendLift`), each lift of a model's FIRST draft (`server/drafts.js`,
      which reads the person's own log as the answer lands, `rememberedModes`;
      `server/drafts.test.js` holds it to the app's rule). A lift the model names no
      implement for gets one first, as a lift added by hand does (#111): the one it had
      on a revision, else `defaultImplement` (`defaultImplementOf` and
      `rememberedImplements` on the server, held to the app's by the same test; the
      sheet's own revise path, `reviseWeightModes`, too).
    - On a revision an exercise the model kept, on the same implement, keeps exactly
      what it had, a deliberate default included; only one new in the revision gets
      memory (`reviseWeightModes`; on a draft, `server/drafts.js`, so it is on the
      draft whatever happens to the page).
    - A mode is per person: whatever copies a lift to someone else strips it
      (`lib/shared.js`, `server/sharedsync.js`).
  - **One value per exercise on an entry that was run.** A planned session's sheet
    shows the plan and the log its run wrote, so one exercise has a switch in each.
    They are kept as one value (`followWeightModes`, through `applyOut` and
    `applyPlan` in `lib/trainer.js`, and the runner's `patchRunItem`): whichever was
    switched, the other follows and nothing else moves, so numbers corrected on the
    log and lifts added by hand survive. A pair that already disagreed is left alone,
    and a side counts as switched only if the write changed nothing else about it:
    ids are positional, so after a removal or a move an id names another exercise.
  - A card header says a non-default mode under the name ("one dumbbell") and keeps
    its summary short; "last time" says it in the line ("25 lb · one dumbbell").
  - **Volume is as entered**: per hand is not doubled, one dumbbell is not halved, per
    side is counted once, and `liftsLine` says "as entered" when a `partial` mode's set
    is in the sum, so it is not read as the total. Callers pass the session's lift
    field (`liftFieldIn(opt)`) so content's modes are the ones read.
- **A hold is counted in seconds** (#63). A catalog exercise with `measure: "time"` (a
  plank, a wall sit, a stretch) logs `{ seconds, weight }` sets instead of `{ reps, weight }`,
  steps in seconds (`STEP.seconds`), reads "3 × 45 s", and has no volume. **The shape is
  read off the ROW's own sets** (`liftMeasure`: `seconds` present is a hold, `reps` present
  is reps, only an empty row asks the catalog), so a Plank logged as reps before the library
  called it a hold reads exactly as it did. A plan item is READ the same way
  (`measureOfItem`: seconds and no reps is a hold, reps and no seconds is not, then the
  item's `measure`), so a hold whose `measure` was lost still asks for seconds;
  `setFieldsFor` and `runOutputs` use it. It is WRITTEN by `normalizePrescription` (the sets,
  then the item's word, then the catalog; a model's `{ reps: 1, seconds: 45 }` on a hold
  keeps the seconds) and stored only on a hold, or as `"reps"` on a hold someone counts in
  reps. That switch is the count's label on a new hold row ("sec ⇆" / "reps ⇆",
  `countSwitch`, lib/lifts.js `canSwitchMeasure`), offered until something is counted.
  "Last time" beside a hold reads holds only (`lastLift(…, measure)`). Shared sync carries
  `measure` as structure with `exercise`, keeps the writer's own while its exercise is the
  one it sent, and keeps the seconds on their own side, like reps; it is not in
  `ITEM_KEYS`, so every stored `syncBase` still compares equal.
- **The set row** (#93): the number is the cell (the box fills the 44px middle
  between the ±, its unit drawn inside it); in doing mode the ✓ is at the row's start,
  where the set's number is when planning, never beside the weight's +. "Last time" is
  in `dayWords` ("Fri, Nov 7") and, where this exercise has blank sets, a button that
  fills them (`lastTimeFill`: blanks only, the weight only in the same meaning; on a card
  with nothing on it yet that is nobody else's, `grow` also adds the sets last time had
  more of, so one tap rebuilds 3 × 10, #111). Last time is before the entry being shown
  (`lastLift`, by lib/order.js `before`, the rule `priorSessions` uses), never a later day.
  **Copy down** (`copyDownFills`) fills the empty sets under a set with its numbers,
  from its own line at the row's right edge (16px clear of every stepper), with Undo
  ("Copied to 2 sets") that puts back only the sets still as it left them: anything
  typed into or ticked since stays (`unfills`). The ✓ is 16px clear of the reps' −, and the
  reps' + 8 from the weight's − (#111: at 2 they read as one strip); the number boxes gave
  the width for it (40–42 wide, still 44 tall), so a set is still one row at 390. Copy down is NUMBERS ONLY in one write
  (`withFills`): no set added or removed, so a synced workout's structure and the other
  person's log are untouched, and a filled set is not `typed`: it is a target, lifted
  (D10, D11) only once its ✓ is ticked. A new exercise starts on `defaultImplement`
  (the one last lifted with, else what the catalog says), so mode memory applies.
- **Lifts have no rest intervals.** `restSec` is dropped in `normalizeSet` on the way in,
  not hidden. Interval pieces keep their rest.
- **Adding a set copies what was done** (`addSetLike` in the runner, appended, so no ids
  renumber).
- **A drop set is a set marked `drop: true`** (`isDropSet` in `lib/lifts.js`), on a logged
  row and a plan item alike, in the order done; only a drop carries the key. Every reader
  that adds sets up reads it as the reps and weight it was; what changes is its name: it
  has no number (`setNumbers`, ↳ on the card, "Drop set" in the runner via `setName`).
  Offered on a lift counted in reps only (`canDrop`: no holds, pieces or circuits), on its
  own line under the last set once it holds a number. A drop starts blank (lighter by
  definition, so copying would be a guess), "Add a set" copies the last WORKING set, and
  Copy down and "last time" go like with like. Shared sync carries sets as a count, so the
  mark is not structure; a set that crosses where the other side's is a drop arrives as a
  blank drop (`dropOf` in `server/sharedsync.js`, `blankLike` in `lib/shared.js`).
- **An exercise's own note is `memo`**, on a logged row and a plan item; the plan item's
  `note` stays the planner's read-only cue. A box under the card's head while there is one
  (else Note in the foot), stored when the box is left; "last time's note" shows while this
  one has none. It is the writer's, like a weight: copies strip it (`noMemo`), the
  server's sync never carries it, and a plan for several people drops it (`noLoads`,
  `withoutLoads`). The planner may write drop sets and memos (reply schema, HOW TO WRITE
  IT); a revision may write, change or clear ('') a memo, and one it left out on an
  exercise it kept stays (`keepMemos`, in `lib/prescription.js` and `server/drafts.js`).

### 6.5 Workout mode and the runner

- **Workout mode exists to run a clock.** `hasWorkout()` offers it only where content
  declares a `timer`/`timers` or the session logs its own rest; `logSpec.workout`
  overrides. Removing it removes only the timer, never the set log.
- **The logSpec gives the shape; the timer gives durations.** `timer.exercise` links them;
  where they disagree the LOG wins. `timer.reps`/`timer.sets` are prose only; do not
  "fix" that redundancy.
- **A rep is only a rep if a clock can end it** (`timingFor()`); otherwise the set is one
  continuous unit. `workout.test.js` pins both directions.
- **A rest with no source in the plan counts UP, never down.** Programmed rests are
  deliberate; inventing one is worse than none. `nextRest` exists only where the plan
  states it. `COUNT_IN`/`LEAD_IN` are the app's own skippable numbers.
- **If the screen says tap something, that something is a button** — on count-up phases
  the clock is the button; countdowns stay inert so a stray tap mid-hang costs nothing.
- **The runner's rest clock is an absolute instant** (`data.run.restUntil`) on a synced
  entry; everything subtracts, nothing counts down. That is how it survives the app
  closing or switching devices, and why `prescription.js` takes `now`.
- **`data.plan` is what was asked for; `out` is what happened.** Never the same field.
  The one reading across them is `liftsDone` (§6.4): a done plan with no logged numbers
  was done as written, so its sets are read as what happened. Nothing is copied into `out`.
- **The interval timer is a clock, not a log** (`lib/timer.js`, `timer.jsx`, D8 in
  `docs/DESIGN.md`). A config compiles to a flat list of segments; a run is instants
  (`at`, `pausedAt`, …) and `settle(program, run, now)` steps over every segment that
  ran out, each starting where the last ENDED, so backgrounding and a reload (the run is
  kept on the device under `bushido:timer-run`) land on the right second. A segment with
  `seconds: null` counts up and waits for a tap. A plain timer writes nothing to a
  workout; a circuit (below) is the one that does.
- **A circuit is the same timer with exercises in the round** (#68). A config with
  `exercises: [{ key, name, seconds | reps }]` (and `roundRest`) compiles each exercise to
  a work segment carrying `ex`, its index, and `key`: its own seconds, `work`, or for reps
  a count-up (`seconds: null`). Rest goes between exercises, `roundRest` (else `rest`)
  between rounds, none after the last. Both keys exist only on a circuit, so every older
  preset normalizes byte for byte as before; a circuit is one set with no cool-down and
  no repeat (forced in `normalizeConfig`, hidden in the setup), so placing it as a plan
  runs exactly what it ran. A circuit's run books the seconds worked on each exercise
  segment as it leaves it (`spent`, by `<lap>:<index>`, the most ever booked there, so
  Back then Skip cannot unlog one; a pause is not work), `stopRun` books the one on
  screen and finishes it, and `circuitDone` turns that into seconds per exercise per
  round; a pass under `DONE_AFTER` (3 s) is a skip, not done. The run screen
  (`TimerRun`) shows the exercise to do now big, with its gist and ⓘ (the exercise sheet,
  over the run, clock still going), and what is up next during a rest.
- **A circuit logs itself, once, when it ends**, finished or stopped, and nothing when
  nothing was done. From the + timer (no entry): appdata.jsx `logCircuit` places one planned
  workout on the day the run STARTED (`loggedCircuit` → `circuitPlan`, `placeEntries`,
  `applyRun` with `done: true`), filed by `circuitFiling` (a category named for the
  exercises' commonest group, else the content's lifting activity: the one whose shape
  the lift log asks for). From a plan: the runner (`CircuitRun` in runner.jsx) keeps the timer on
  the entry as `data.run.circuit = { block, timer }` through its one writer, so a reload
  or another device resumes it; at the end `endCircuit` marks each item's one set in
  `run.sets` with `rounds` (seconds per round), skips one never reached, and `runOutputs`
  writes ordinary `out.lifts` rows: `{ seconds, weight }` sets for a timed exercise,
  `{ reps: '', weight: '' }` for one done to a count (theirs to fill in), never a weight
  the app guessed (a planned weight is carried as the row's weight). A plan that is only
  circuits (`circuitOnly`) runs one after the next (`nextCircuit`; the next one's
  count-in says "Next: <block>"), is finished and done in the write that ends the last,
  and its minutes are the circuits' own clock (`out.elapsedMin` from `circuitTimes`,
  rounded up, never 0, so even thirty seconds beats the card's estimate).
- **A shared circuit starts on its own side's Start.** `circuitToOpen(pres, run, { shown })`
  decides what the runner opens: a timer already on the entry, else (circuit-only, not
  finished) the first circuit, but only on the side on screen. A hidden side of
  `SidesWorkout` waits on its circuit step; one person starting must not run, book or
  log the other's seconds. Where **Together** is on offer (§3) every side waits on its
  start screen, and a together run is the one exception: its result is offered to every
  side at its end by the Together rule (§3: fill only blanks, decide from a fresh read,
  never a side that is ended or running), never a clock on a hidden side. `endCircuit`'s
  `key` makes any circuit result safe to write twice.
- **The climbing cards' timers are presets of it.** `sessionTimer()` walks workout mode's
  own `startOf`/`advancePhase`/`afterSet` and drops only the review (where a set is
  logged), so the same card runs the same sequence from either door;
  `workout.test.js` pins that for every timed card. Workout mode keeps the set log.
- **Timer presets are entries**: one undated `kind: 'timer'` entry per preset (like gear),
  plus `timer-last`, the one-tap default, rewritten only when Start runs something
  different. Per person, synced, merged per preset, deleted by tombstone.
- **Every workout screen wears one chrome** (#75, timer.jsx `WorkHead`, `LeaveDialog`,
  `ControlRow`; the same exports in `features/timer.tsx`): the exit is an X at the top
  left; leaving asks with Keep going as the primary, and Finish is the primary only
  once every set is marked (before that, a quiet "Finish with N sets left" that asks
  again, and All sets has no Finish); every clock (the runner's rest and timed sets,
  workout mode, the timer, a circuit) has Back · −10 · Pause · +10 · Skip at the
  bottom. Skip on a set is up by the set count, never under Done set. A finished run
  is reopened by the first write in it (`reopened`, lib/timer.js).
- **A timed set runs on a clock** (#75): seconds and nothing else counted
  (`isTimedSet`) makes the runner's primary "Start 0:30", a one-exercise circuit on
  the run as `run.hold` (`startHold`), which marks the set with the seconds held when
  it ends (`heldSeconds`; under `DONE_AFTER` it marks nothing). The runner's rest
  pauses (`run.restPause`, keyed by the `restUntil` it belongs to).
- **A lift always offers a weight box**, even when the prescription has no load
  (`setFieldsFor()` decides for both editor and runner).
- **Lift-only planned sessions are not runnable** (`runnable(opt, pres)`, `isLiftOnly`,
  judged on blocks that name a category), unless a block is a circuit: that runs on a clock
  whatever is in it. A circuit-only plan's Start goes straight to the timer (open, Start, it
  runs); in a mixed plan the circuit is a runner step with **Start the circuit**.

### 6.6 Planning (by hand or by model)

- **One door, two routes.** + → Plan a workout. With the model on offer the first screen
  is **Write it for me**: one box ("What do you want to do?"), how long, the kinds as
  optional folded chips, one button (`AskStep` → `Working` → `ReviewStep`). A sentence is
  a brief on its own (#59): no kind is required, and the model decides the blocks and
  each one's category and activity; the server drops any key the content does not know
  (`realKeys` in planner.js) rather than failing. **Build it myself**, a quiet button under
  it, opens `BuildStep` at once with one empty block (#78): no kind is required, and the
  kinds are an optional **Start from** row (labels only, never the hints written for the
  model) while the builder is still empty. Without the model the builder is the first
  screen. A hand-built workout with no kind is named from what is in it (`workTitle`).
  Both produce the same object (`blankPrescription()` matches `normalizePrescription`), the
  same editor, the same entry. `BuildStep` has nothing that claims a model reasoned about
  it; the revise panel on the entry still works for either.
- **A plan lands on a day the user picks** (#78): the day Today is showing, or any later
  one, never earlier (that is Log a workout's), and the keep button says it ("Add to
  Tomorrow", `forWords(who, day)`). A plan for a later day tells the model which day it is
  for (`plannerContext({ day })`), and its last screen offers no Start. Whether it reads as
  done is the store's rule (§4), through the same keep paths.
- **Back never throws a hand-built workout away silently** (`backOf` in lib/planflow.js):
  from the builder to the ask it is set aside and "Back to your workout" reopens it; Back
  that would close the planner with work in it asks first.
- **"Write it for me" is a draft on the server** (`server/drafts.js`, `lib/drafts.js`),
  in the requester's space, never an entry. The run belongs to the draft, so leaving the
  page loses nothing; the first screen lists drafts and reopens one at its step
  (`draftStep`); keeping one places it as always and then discards it. A draft whose run
  is not in this process (a restart) reads as failed with a retry, never "working".
- **A draft is kept once.** "Add to Today" claims it first (`POST …/keep`; a second
  device is refused and sent back to the list), and the placed plan carries
  `data.plan.draftId`. A draft whose id is on an entry is on a day: the app does not offer
  it and the server deletes it, which is what retires a draft kept offline.
- **Any block can be a circuit** (#68): `block.circuit = { work, rest, rounds, roundRest,
  countIn }`, only on a block that is one. Each of its items is ONE set saying how it is
  timed (`circuitTiming`): `seconds` its own time, `reps` a count, blank the circuit's
  `work`; `normalizePrescription` keeps a blank set there (anywhere else an item with no
  sets is still nothing) and drops the rest, because rounds are the circuit's.
  Seconds with at most one rep is timed (`{ reps: 1, seconds: 60 }` is sixty seconds).
  `setCircuit` is the editor's switch: on, each item keeps its first set and the rounds
  are the most sets any had (3 × 15 crunches is three rounds of fifteen); off, plain
  sets, with the timing waiting on the block as `wasCircuit` so on again restores it
  (`dropEmptyBlocks` drops it when the plan is kept). `blockTimer(block)` is the timer config, so a plan's circuit and the same preset
  are one program, and "Add to Today" from the timer is `circuitPlan`, the same plan.
  The model may write one (`circuit` in the reply schema, the prompt's CIRCUIT
  paragraph); `noLoads` still applies. A circuit's timing is shared STRUCTURE in a synced
  workout (`server/sharedsync.js` `circuitOf`, kept out of `BLOCK_KEYS` so stored bases
  still compare equal); what each person did each round is in their own run.
- **Kinds are a list**; the seam is the BLOCK, not the author. `splitPrescription()` cuts
  at block categories (consecutive same-category blocks merge; uncategorised blocks join
  a neighbour) and `placeAll()` writes one entry per part, so each part gets its own WHOOP
  and Strava slot. The block control says it in plain words: *A separate Run workout* or
  *Part of the workout beside it*.
- **`blockSurvives` has a `keep` arm**: picked-but-empty blocks survive edits, and
  `dropEmptyBlocks` runs on the way out in `keep()`. Both pinned in
  `prescription.test.js`.
- **A block survives on its items OR its note** (warm-ups are prose).
- **Pieces** (`appendPiece`) are the non-lift way in: shape (time / distance / reps)
  chosen when added; they arrive with a target number. `STEP` scales with unit and value.
- **Keeping a plan and starting it are two decisions** (`KeptStep`; `placeToday({ open,
  close })` defaults true, only the planner passes false). The smoke case pins "Nothing
  has started".
- **Containers repeat via their own screen.** `planned` and `log-workout` declare
  `sched.repeatVia` (`"plan"`/`"log"`); "and another one" routes through `addAgain`.

### 6.7 Naming, display, layout

- **Reference is a popover; doing is a page.** `FullScreen` is for a session in progress;
  `Popover` (modal.jsx) anchors on desktop and becomes a bottom sheet under 640px. A popover
  opened from inside a sheet or the runner (the exercise sheet) passes `over`: it is portalled
  to the body and sits above full screens.
- **`FullScreen` tabs are `{ key, icon, label }`**, not `{ id, label }`; `id` renders an
  empty panel with no error.
- **The header holds the avatar and nothing else** unless something beats it.
- **One-handed, phone, mid-session, chalky hands:** 44px tap targets, 16px inputs (no iOS
  zoom), the modal locks to its close button once data is being entered, workout mode's
  how-to opens during rests and shrinks during work.
- **Everything folds.** Only the first exercise in a session opens (plus the one just
  added). `PlanTalk` is collapsed with its turn count visible.
- **Reorder is within a block** (`moveItem` returns the landing id, because ids are
  positional; `moveLift` mints uids instead). Blocks themselves move, and are added,
  renamed, given a note and removed (with Undo), from the block's ⋯ (#79); the head keeps
  one line of what is true of it (`blockTag`: "Circuit", and where it lands once
  `splitPrescription` really makes more than one entry, `landsOf`).

### 6.8 Charts

- **A chart declares when it applies** (`metrics.js` registry of `{ applies, series }`);
  the page draws whichever apply and have data. Two points minimum for a line.
- **Groups render in registry order, and Climbing is last.** The page leads with workouts
  and time for the period; hard finger days are a Climbing chart. Pinned in
  `progress.test.js` (`climbing charts come after the general ones`). The one exception
  (#97): with **Climbing picked** as the activity the Climbing group leads (`metricsFor`),
  because the person asked about climbing. Inside the group the pyramids and hardest sent
  come first, then climbs per week and hard finger days.
- **Hardest sent is like with like** (#97): the best of each WEEK, at the day it was sent,
  and each point carries the card it came from (`of`); the chart's change is measured
  from the earliest point of the newest point's card (`deltaBase` in `lib/vizscale.js`).
  Points with no `of` compare first to last. **Volume cards are not a hardest send**
  (`volumeCard` in `metrics.js`): a card whose declared finger load (`sched.fingerLoad`,
  else its category's) is `light`, `sub` or `none` (ARC, traverses, doubled lead laps,
  the economy drill) is left out of both hardest lines, so an ARC day never reads as a
  drop; its climbs still count in the pyramids and Climbs per week. Read off the
  declaration, never a list of names; a card that declares neither is kept.
- **Hard finger days have one rule**, `hardDates` in `lib/fingers.js`; Progress reads it.
- **Gear hours are typed or measured time only** (`loggedMinutes`), never the card's
  estimate that `data.minutes` carries when nothing was typed (#97).
- Charts are titled in plain words ("Effort per week", not "training load"); the effort
  chart is still sRPE (RPE × minutes), which is why minutes are measured when possible.

### 6.9 Gear

- **Two origins, never merged.** Strava owns bikes and shoes (`source: 'strava'`,
  read-only name and odometer); everything else is local and counted from the log.
  Local use with no Strava activity attached is shown as a separate gap, never added to
  the odometer (that would double count).
- **A default nobody chose is not a default.** `defaultGearFor` returns the `primary` item
  or the only one of its kind, else nothing.
- **Units belong to the gear KIND** (`gearKinds`): miles, hours, reps. `gear.js` knows
  nothing about specific equipment.

### 6.10 Palette

**Never change a viz colour without `pnpm run palette`.** It checks contrast against the
panel, all-pairs separation under the three dichromacies, and a monotonic load ramp, and it
is part of `pnpm test`. It has already caught a shipped palette failing.

---

## 7. AI runs

There is one: the workout planner (`server/planner.js`, *Plan a workout → Write it for
me*, `/api/plan/workout` and `/api/plan/revise`, and the drafts under `/api/plan/drafts`
that run them). It spawns one headless Claude Code CLI
run (`claude --print`, JSON schema for the reply) with the configured binary, model and
environment (`config.ai()`; `spawnEnv()` adds a stored API key). Without a CLI those routes
answer 503 with `code: "ai-not-configured"` and nothing else changes. The AI coach, the
dormant check-in coach and the week planner were removed on 2026-10-25 (§10.8).

**The boundary is flags, not prompt text.** A prompt is a request; a flag is a rule. All
of them are built in `server/agentflags.js` (`plannerFlags`):

- Allowed: `Read`, `Grep`, `Glob`. Denied: `Bash`, `Edit`, `Write`, `NotebookEdit`,
  `Task`, `WebSearch`, `WebFetch`, plus explicit `Edit` denials on `state.json`,
  `plan.json`, `auth.json`, `settings.json`, the data dir and the repo. **No run may ever
  write anything**, and none has a shell.
- A brain directory that is the filesystem root, `$HOME` or an ancestor of it is refused
  outright (no `--add-dir`). A safe one is passed with `--add-dir`, read-only, as is a
  non-default data dir.
- Every run denies `Read` of `auth.json`, `settings.json`, `vapid.json`,
  `push-subscriptions.json` in the data dir, any `.env`, `~/.claude/**` and `~/.ssh/**`.
- Absolute paths in permission rules are written `//abs/path`; a single leading `/` is
  relative to the project in the CLI's rule syntax.
- The paths a run sees (CLI binary, brain file, notify core) come only from the
  environment or a hand-edited `settings.json`, never from a browser patch.
- `ISOLATION` keeps the owner's own Claude Code settings, MCP servers, hooks and
  CLAUDE.md out of the run. An un-isolated run once overwrote the training log.

**A run for several people at once** (#59, `for` a list) is built by
`aiRun(OWNER_SPACE, group)`, and the others' data reaches it only as what the server puts
in the prompt (their names and About you) and what the app sends as context (each one's
last week). The flags make that a rule (`planWorkout` derives them from the group):

- **You and others** (`noPeople`): an owner run, less every other person's space:
  `Read` of `data/users` and `data/users/**` is denied. The owner's own files stay readable.
- **Others only** (`nobody`): no `--add-dir` at all, no brain, and the same denials as a
  run for one other person (the owner's files and directories, every `users/<id>`, the
  brain and its directory, the owner's own plan), plus the data dir and `users/` as a
  whole, since no one's space is its own. The prompt offers no log path or measurements.

Its catalogs are the one plan everyone in the group runs on, else the starter's
(`planFileFor`). The `plan together:` steps in `server/http.test.js` assert the recorded deny
rules for both.

**A run for anyone but the owner** (their own, the owner acting as them, or the owner
planning `for` them alone) is built by `aiRun(space)` from their space alone, and the flags make
that a rule rather than a request (`person` and `ownerSources` in `agentflags.js`):

| | Their run |
|---|---|
| Can read | their own space (`data/users/<id>/`: log, plan, drafts, About you), passed as the only `--add-dir`; the repo (the starter content, README, docs) from the cwd |
| Is denied by rule | everything else directly in the data dir (enumerated when the run is spawned, plus the owner's file names whether or not they exist yet: `state.json`, `plan.json`, `whoop.json`, `strava.json`, `users.json`, `about.json`, `backups/`, `drafts/`, and an older install's `coach.json`, `coach/`, `goals.json`), every other person's folder, the owner's brain file and its directory, the owner's own plan file when it is not the starter, and the usual secrets |
| Never gets | the brain file, WHOOP/Strava cache paths, the owner's About you |
| Prompt | their name and notes; `logDir` is their space, so every path in it is theirs; no brain, WHOOP or Strava section at all (`measurements: false`), exactly as on an install that never configured them |

Deny beats allow, and a deny on the data dir as a whole would also cover their own space
inside it, which is why the owner's names are enumerated. Claude Code applies `Read` rules
to Grep and Glob as well. `server/http.test.js` (the `ai for everyone:` steps, with a fake
CLI that records its argv and prompt) and `agentflags.test.js` pin both the denials and
that their own space is never denied; `prompts.test.js` pins the absent sections.
`agentflags.live.test.js` (opt-in, `BUSHIDO_LIVE_CLI=1`) runs the real CLI in a hostile
configuration and checks every write is refused.

Rules the planner keeps:

- **Nothing is written until the user taps.** `/api/plan/workout` and `/api/plan/revise`
  return a proposal and store it nowhere. `/api/plan/drafts` stores the proposal on a draft
  beside the log (the SERVER writes it from the run's stdout; the run still has no Write),
  and the log only on the tap; keeping it goes through the app's own `placeAll`. There is
  no such thing as an AI write to the log.
- **Revisions return the whole object** with a REQUIRED `changed` field (optional fields
  get omitted by models).
- **Pre-digest instead of letting a model read the log whole.** `plannerContext`
  (`lib/plannerapi.js`) sends today's WHOOP readiness (owner only) and the last 7 days of
  done training workouts, so the model does not spend its budget parsing `state.json`.
  Absent data produces no section at all — a model told nothing about recovery must not
  conclude the user is recovered. Runs are at low effort (`BUSHIDO_PLANNER_EFFORT`) with a
  timeout set from measurement.
- **Prompts are gender-neutral and personal-detail-free.** The name and notes come from
  Settings via `server/prompting.js` (`who()`, `speaker()`, `notesSection()`), falling back
  to "the athlete". `server/prompts.test.js` enforces it, and that no quota language is
  left in the prompt. Do not write a person's facts into a prompt.
- **The endurance kinds leave `category`/`activity` null** so the planner picks the sport
  it has seen least in the last week's log; the planner prompt explains how. The builder
  never guesses on the user's behalf ("Part of the workout beside it" until a chip is
  tapped).

**Nothing schedules an AI run, and nothing but a person edits the plan.** There was once a
nightly timer and a "run the coach now" button that could edit the plan behind a
validate-test-revert gate. Both were removed deliberately. Do not reintroduce scheduled or
unattended plan edits.

---

## 8. Integrations

All optional; all off on a fresh install. None may block a request the app needs to load
or a log being saved.

### 8.1 The Totem bridge

Totem is the author's separate personal assistant app; its HTTP bridge exposes a habits
API. Any service exposing the same endpoints would work. Configure with Settings →
Integrations or `BUSHIDO_TOTEM_URL`, `BRIDGE_SECRET` / `BUSHIDO_TOTEM_ENV`,
`BUSHIDO_TOTEM_HABIT`. The secret never reaches the browser.

**Bushido is the one holder of the owner's WHOOP and Strava grants.** WHOOP rotates its
refresh token on every refresh and invalidates the old pair, and Strava's may rotate too,
so exactly one process may hold a grant; a second copy silently kills one of them. Totem
and Krakatoa read through Bushido (`/api/whoop/owner`, `/api/strava/owner`, with
`BUSHIDO_API_TOKEN`) and must never be given credentials of their own. Within Bushido, one
WHOOP refresh runs at a time (`accessToken` in `server/whoop-api/client.mjs`; the http test
"share one refresh" checks it).

### 8.2 WHOOP (`server/whoop.js`, `app/src/lib/whoop.jsx`, `app/src/whoop.jsx`)

- Bushido's own client (`server/whoop-api/client.mjs`, `training()`). `GET /api/whoop`
  serves the cache and refreshes in the background; `POST /api/whoop/pull` is the only
  synchronous path. `POST /api/whoop/owner` serves Totem and Krakatoa.
- **The cache is disposable; the snapshot is the user's.** `data/whoop.json` is a
  refetchable mirror: delete freely, never hand-edit, never depend on a particular item
  being in it. What persists is `entry.data.out.whoop` (+ `out.whoopMore`), copied in on
  attach and self-contained, so a session's data survives outages, cache deletion and a
  revoked grant. This is also the honest reading of WHOOP's terms on permanent copies.
- **Matching is suggested, never applied.** `rankForSession()` marks at most one
  candidate `likely`, only on real evidence: time overlap with a timed session, the only
  workout of the session's declared sport (`sched.whoopSport`), or the only workout that
  day. Never on duration similarity. `sportMatches()` is three-valued (match / mismatch /
  undeclared); a mismatch can never be `likely`. Already-attached workouts stay visible.
  Do not join workouts to sessions by time and report it as fact.
- **One workout may be split across two sessions** (`out.whoop.part = { start, end,
  minutes }`, minutes = overlap). Read `attachedMinutes(snap)`, never `snap.minutes`.
  **Only minutes split** — strain, HR, calories and zones remain the whole workout's; do
  not pro-rate them.
- **Attaching fills the card's blanks** (`attachTo`/`detachFrom`, identical in both
  services): activity from sport, time, distance, elevation in the card's units, recorded
  as `filled: { key: value }` so detaching returns exactly those blanks. Fill works off the
  declared fields, then `pruneAttached`. Filled values are labelled on screen from the
  `filled` map, never inferred. Climbing sports map to nothing on the free-form card.
- **Scope errors travel verbatim** ("authorized without read:workout" names the fix); do
  not flatten them to "failed".
- **Recovery is read against the user's own fortnight median** (`baselineFor`), and is
  null with fewer than four prior days or when WHOOP reports `calibrating`. Null renders
  nothing, exactly as the app before WHOOP existed. (It used to be a capped term in the
  recommender; that went on 2026-10-25.)
- **Sleep and recovery rows accumulate in the cache** (`mergeDaily`): each pull is laid
  over what was cached, newest copy winning, kept for a year, so the Today tab's sleep
  graph (30d / 90d / 1y, ported from Totem's Habits tab) can look back further than the
  client's 60-day maximum per pull. A cache with no `backfilledAt` gets one 60-day pull. It is still
  a refetchable mirror; deleting it loses only graph history.

### 8.3 Strava (`server/strava.js`, `app/src/lib/strava.jsx`, `app/src/strava.jsx`)

Same arrangement and the same cache-vs-snapshot rule (`data/strava.json` vs
`out.strava`/`out.stravaMore`).

- The person's client (`server/strava-api/`, `training({ days })`) → `{ fetchedAt, days,
  athlete, gear, activities }`, already shaped: both unit systems, a `family`, and the
  athlete's local `date`. `GET /api/strava/activity?id=` fetches full detail at attach
  time; on failure the summary is attached.
- **Moving time is the headline** (`attachedMinutes` falls back to elapsed). In
  `lib/minutes.js` Strava sits below an attached WHOOP workout and above the workout-mode
  clock.
- **A ride is one session**: no split; attaching one activity to two entries is flagged
  as a mistake.
- **One activity, two instruments.** `mergeScore` pairs WHOOP and Strava on time overlap
  with sport agreement as a sanity check (tolerating WHOOP's generic `activity`). A
  merged tap lands one entry with both snapshots; **Strava fills first** (GPS-measured
  distance and moving time). `pairUp` merges only while both are unlogged; `mergeTargets`
  ("Same as…") attaches a late arrival onto an existing session, because sync order is
  not ours to control. A merged row spans the union of both windows.
- The free-form card's activity choice also declares sport at log time (`familyMatches`).

### 8.4 Hostnames

No hostname belongs in shipped code. `lib/handoff.js` moves pages from the hostnames in
`VITE_BUSHIDO_HANDOFF_FROM` to `VITE_BUSHIDO_HOST` (build-time env, `app/.env`), and does
nothing when they are unset. (Linked goals from the bridge, which also matched on
`VITE_BUSHIDO_HOST`, were removed on 2026-10-25.)

### 8.5 Habit sync

Fire-and-forget push to the bridge's habits API (default habit id `move-every-day`).
**Synced per DAY, not per entry**: `habitBodyForDay()` rebuilds the whole day from merged
state (count = done non-rest sessions, note = all of them). Per-entry sync made the last
write erase the others' notes. Rest days log `count: 0`. Drop free text before dropping
sessions to fit the bridge's 500-char note cap. A bridge that is down must never fail a
save; state is in `GET /api/health` → `totem.lastSync`. Tests: `server/totem.test.js`.

### 8.6 Notifications

Bushido has its own push identity (`data/vapid.json`) so training notifications are its
own. It does **not** own the push machinery: the queue, RFC 8291 encryption, VAPID
signing, the day planner and feedback weights come from an external notify core loaded by
path (`BUSHIDO_NOTIFY_CORE` / Settings), deliberately not copied — a fix to one copy
would leave the other broken silently. Without a core there are no notifications and no
timer.

- A logged workout notifies **exactly once, when a write marks it done**
  (`completedDailyEntries` compares against the previous state), never on re-sync, an
  edit, or a planned session's day arriving (§4), and says what was logged ("Logged. RPE
  6."), nothing more.
- Scheduled facts (readiness, unlogged workouts, the body warning) are planned once a day,
  drained on a 30s tick, and revalidated just before sending.
- **A notifier that cannot start must never stop a workout being saved.**
  Tests: `server/notify-facts.test.js`.

### 8.7 The brain file

`BUSHIDO_BRAIN_FILE`: an optional Markdown athlete profile the workout planner may read.
Read-only; nothing writes beside it any more. Absent is survivable.

---

## 9. Server API (summary)

See `docs/operations.md` for the full table. Shape to keep: `GET/PUT /api/state`,
`POST /api/entry` (upsert), `GET /api/export`, `POST /api/import`, `GET /api/content`,
`POST /api/plan/import|example|reset`, `GET/PUT /api/settings`,
`POST /api/settings/ai/test`, `GET /api/auth/me`, `POST /api/auth/password`, `GET /api/people`,
`GET/POST /api/people/:id/entry` (shared workouts and what the owner planned for someone),
`GET /api/people/:id/state|content` and `GET/PUT /api/people/:id/about` (owner only, §3),
`GET/PUT /api/about` (anyone but the owner), `for` on the planner and draft routes, the
planner, `/api/plan/drafts`, WHOOP, Strava and push routes, and `GET /api/health` (liveness; with a session,
resolved paths, `ai: { model, claude, brain }` and integration state). `/api/chat`,
`/api/coach*`, `/api/goals*` and `/api/plan/week` are gone and answer 404.

---

## 10. Why it is this way: design history worth not undoing

The app grew from a single dated climbing block into a multi-sport log, and several
large changes removed features on purpose. Each subsection is the reasoning to respect
before "improving" something back.

### 10.1 From one dated block to every sport

The original programme was eleven dated weeks with a weekday template. It was replaced,
not migrated, by a `category` on every session, a `hardFingers` question on every
finger-loading card, and the 91-activity catalog (and, until 2026-10-25, weekly quotas
and achievements; §10.8). Removed: `weeks[]`, `phases[]`, `weekTemplate`, hotspot days and
branches, trip mode, the standalone evidence index, `sched.weeks` gates (left in, they
would block sessions forever), and the template's scoring weights.

- **The catalog is content**, and gates may ask it (`when: { shape: [...] }`), so no field
  lists 91 keys.
- **Old shapes stay readable.** Entries logged against those weeks, the retired cards and
  the template still render (`optFor`, `aka`, `priorIds`); nothing migrated them.

### 10.2 The app stopped recommending

A recommender the user ignores is not one that needs tuning, so Today stopped having an
opinion (2026-09-17) and the effort went into writing a workout down and following it.
Removed from Today: the tappable quota board, companion sessions, the "why today" card,
the ranked swap list and dialog, the rest-day suggestion, per-session dismissals, the
morning coach card. `DaySessions` renders the day and routes taps; it does not rank,
offer, dismiss or explain. On 2026-10-25 the recommender itself went (§10.8); only
`lib/fingers.js` is left. `TodayTab(empty day offers nothing)` asserts the absences.

What went on: the **+** button. Removing the swap list briefly removed the only route to
every climbing card while every test passed — the origin of the reachability rule in §2.
"Pick a session" came back as that route, and went again on 2026-10-14: two doors for
"write down what I did" meant knowing which list a thing lived in, and it only ever placed
on today. The plan's cards are now folders (Bouldering, Rock climbing, by
`sched.discipline` or inferred, §5) inside Log a workout, under Climbing after the sports
catalog, with ONE row right after Recent, **Climbing**, that opens every climbing card on
one screen by folder (#81: a board session was twelve screens of sports away; the row is a
door to the cards, not an activity, so the hard-finger question still comes with them). Log
a workout lands on **the day Today is showing**, never a future one, so a past climb can be
logged on its own day. `FabMenu(four doors…)` and `TodayTab(empty day offers nothing)` pin
the absence of the old door.

### 10.3 Endurance as a catalog

- The `endurance` planner group is by **intent** (Zone 2, Long & easy, Recovery, Tempo,
  Threshold, VO2, Hills, Brick, Race rehearsal), sport-agnostic; Zone 2 leads it on
  purpose and the smoke suite pins the order. Swim, Bike and Run catalogs are collapsed
  groups, each with a catch-all first. A sport-agnostic kind lets the planner pick the
  sport from the last week's log (§7).

### 10.4 The cull: fewer ways to do the same thing

Removed, each pinned absent: `FullScreenSession` (a third way to read a session),
`AdjunctPills` (unused add-ons), the sheet's "MAIN/ADDED SESSION" strap, the sheet's own
"log another" link (the + is the door; the day list's own dashed "Log another" button went
too in #41, §10.9), the footer "remove"
link (a header bin with a confirmation, then since #94 a worded Remove workout at the foot
of Edit this workout, §10.14), the name box in the form (now behind the
pencil), boilerplate protocols on the two container cards (now a plain notes box), lift
rest intervals, and the runner for lift-only sessions.

Added: everything folds (except the log form, which is open since #41); reorder per section; `out.notes` back as a plain notes box (same
key, so old notes read back); several measurements per session (`out.whoop` keeps the
first so every older reader stays right; extras in `*More`); a Warm-up button on unlogged
workouts; `priorIds` for history.

**The log form and the planner's editor are the same component** (`exercises.jsx`).
`liftlog.jsx` adapts the positional stored shape (index as set id) rather than migrating
history; a blank is `''` there and `null` on a prescription via one `blank` prop.
`BlockQuota` (the per-block "A separate … workout" control) is the editor's (`editor.jsx`, with `PrescriptionEditor`), not `exercises.jsx`. `.exlog-*` styles stay for the climbing set log,
which is a genuinely different form. `SessionLog(other training, a lift)` and
`Sheet(a planned session)` pin the same one-open-card shape from opposite sides; if they
disagree, someone has grown a second copy.

**The edit panel** (`SessionDetails` in `DetailsSheet`, behind the pencil, shared by both
sheets) holds name, gear, "just miles" and time spent — set-once fields. The form keeps
the set log, declared fields, RPE, WHOOP/Strava and notes.

### 10.5 The iOS 26 safe area

On an installed iOS 26 web app with `black-translucent`, the layout viewport is short by
the top safe-area inset, so `position: fixed; inset: 0` stops early and the strip below is
outside the WebView (unpaintable, untappable). No CSS reaches it. Sheets therefore keep
their header clear of the status-bar glass (scrim `padding-top` from the inset, headers
offset past it, 44px close buttons) and spend as little as possible at the top. Headless
Chrome has no safe area, so screenshots will not show it; the Screen card in the profile
settings (`screeninfo.jsx`) measures it on the device. If a header goes missing on a
phone, suspect the inset before the stacking order.

### 10.6 Rest days have their own door

**Rest day** is a quiet button on Today's empty day (any day up to today), and **Log a
rest day** is in the + menu, both opening `RestPrompt` in `shell.jsx`. It asks why (chips
from the rest card's own `why` output, plus "Notes"; both optional), has the day switcher
for a forgotten rest day, and
edits an existing rest entry rather than adding a second. `restStats` in `lib/stats.js`
shows the why on the row. Pinned by `FabMenu(four doors…)` and
`RestPrompt(asks why before logging)`.

### 10.7 Food is a separate app

Nutrition logging lives in a separate app, which reads the owner's WHOOP through
`/api/whoop/owner`. Bushido has no wire to it any more (the coach's read-only nutrition
digest went with the coach). Do not add food logging here.

### 10.8 The 2026-10-25 cut (issue #31)

Bushido became a plain workout log. Measured from the live log, the month before was
free-form workouts, rest days, planned and shared workouts with WHOOP/Strava attached, and
nothing else. Removed from the web app, the iPhone app and the server, with their routes,
prompts, notifications and tests:

- the daily **check-in** and the dormant check-in coach (`/api/chat`, `CHECKIN.md`);
- the **journal**;
- **achievements** (their tab, the Progress filter, the starter's seeds);
- **linked goals** (`/api/goals`, the goals cache, goal-pace notifications, the goals
  toggle, `VITE_BUSHIDO_LEGACY_HOSTS`);
- **quotas**, the Week tab, the quota bars and **Plan the week** (`/api/plan/week`, and
  planning someone else's week);
- the **AI coach** (its tab and bubble, threads, the coach note and its nudges, the brain
  Write grant, the nutrition digest);
- the **recommender**, except `lib/fingers.js` (§6.1).

What that means for the code that stays:

- **Stored data is never deleted.** Old `checkin-`, `journal-`, `journal-custom`,
  `quota-` and `achievement-` entries stay in `state.json` and are carried through merge,
  export and backups untouched; `coach.json`, `coach/` and `goals.json` stay in the data
  dir. Readers ignore them by `kind`. Settings keys only those features used are dropped
  from `settings.json` on the next save, as any removed setting always was.
- **Climbing follows, it does not lead.** In Log a workout the sports catalog comes first
  and the Climbing folders after it; on Progress the headline is general and the Climbing
  group is last (unless Climbing is the activity picked, #97). Both are ordered in code, because the owner's plan file is outside the
  repo and cannot be reordered from here. The one exception is a single **Climbing** row
  under Recent in Log a workout (#81): a door, the same as Recent being the person's own
  history, not climbing leading the catalog.
- **Navigation is Today, Log, Progress** for everyone (`tabsFor`), and the + offers Log a
  workout, Log a rest day, Plan a workout and the interval timer, in that order.
- Pinned: `TodayTab(legacy entries are ignored)`, `LogTab(legacy entries are not workouts)`,
  `ProgressView(legacy entries are not workouts)`, `FabMenu(four doors…)`,
  `tabsFor(three tabs…)`, `plannerContext(…not quotas)`, the `legacy data:` steps in
  `server/http.test.js` (a data dir full of the removed features' data boots, reads back
  byte for byte through every write and export, and the removed routes answer 404),
  `progress.test.js` (climbing last, no achievement filter) and `starter.test.mjs` (no
  removed content in the starter).

---

### 10.9 Today and the session sheet, redone (#41, 2026-10-25)

The owner called the old screens atrocious. Same functions; what changed, each pinned in
`app/smoke/today.jsx` and `app/smoke/sheet.jsx`:

- **The day is Today's title** (`DaySwitcher` with `title`): "Today" / "Yesterday" / a
  date, ‹ › beside it, a quiet "Today" to come back. Not a card for two arrows.
- **One card of rows.** Name, one meta line (time · distance as typed or measured, never
  the card's estimate; what was lifted; a rest day's why), and done said once, by the
  leading icon. Pinned absent: the MAIN/ADDED pill, the second tick, the "planned" chip,
  "RPE" on the row, and the dashed "Log another workout" (the + does that).
- **The empty day** is "Nothing logged today", batch B's quick-log rows (a stub until #42
  lands), **Log a workout** as the primary, **Rest day** quiet. No paragraph; Plan a
  workout is the + menu's.
- **The sheet**: the header is the name over "Today · 29 min" (the day and the time as
  typed); the log form is always open (the "How did it go?" / "Session logged" fold is
  gone); the activity is a row that opens the picker; the card's example numbers are no
  longer placeholders (a placeholder is a guess the app made, §6.4); the interval timer
  is a row at the foot of the body. (Its footer and done control were redone in #77,
  §10.10.)
- **Removing** a workout closes the sheet and shows a toast with **Undo**, which writes
  the entry (and its test result) back. A failed write to someone else's copy shows one
  with **Retry**.

### 10.10 No more mis-taps (#77, 2026-11-08)

The owner's first complaint: editing a weight on a planned workout, he hit Close over and
over. Close was the lime footer primary 0px under the first set, and on the iPhone the
footer rode the keyboard onto the decimal pad, which has no Done key. Web and native, each
pinned in `app/smoke/sheet.jsx` and `app/smoke/editor.jsx`:

- **No Close in a sheet's footer.** The header X closes (and Escape, the scrim and the
  swipe, until something is changed, and not while a box has focus; focusing alone is not
  a change: `modal.jsx` `sheetDismissable` / `ui/Sheet.tsx` with `ui/sheetDirty.ts` own
  that, not callers).
  The session sheet's footer is Start, putting a card on the day, or nothing.
- **Done is a chip under the title** (`DoneChip`, "Done" / "Not done"), not a footer
  button. Every flip shows a toast with Undo, which puts back the old `done`, `undone` and
  `doneAt` exactly through `markDone(entry, doneState(before))` (still the only writer of
  `undone`; see `keepUntick` in §4 for `undone: false`); a flip of someone else's copy says
  whose. An untouched plan for today Undone after a Mark done is untouched again, and its
  first typed set makes it done (D10).
- **No footer while typing.** Web: a sheet renders no footer while a box in it has focus
  (`useEditing`, `footerShown`), back `EDIT_SETTLE_MS` after the last box lets go;
  `.fs[data-editing]` hides the planner's sticky bar. Native: no footer (and no planner
  sticky bar) while the keyboard is up, back on `keyboardDidHide`.
- **Every native input has the keyboard bar** (`ui/KeyboardBar.tsx`: ‹ › Done editing),
  an `InputAccessoryView` per input, mounted by kit's `Input`. "Done editing" only puts
  the keyboard away.
- **A set row is numbers only.** No ✕: removing a set or the exercise is the card's
  **Edit** mode (and a swipe on native), far from Add a set, and every removal goes
  through `useUndoable` (toast with Undo, which puts back this side exactly). **THE RULE
  for its words** (`lib/removal.js`, the phone's too): a toast never claims what happened on
  someone else's side, because the server decides that (set counts adjusted, what they
  logged kept) from data this device does not have. "Removed set 2 of Hip adduction" /
  "Removed Hip adduction", and on a synced workout one static line: "Exercises stay in step
  with Sam: what Sam has logged stays on Sam's side." Two review rounds of per-case claims
  ("from both workouts", "Sam keeps it", guessed by set position) were wrong both ways.
  ± are 44px and the number box takes the row's spare width.
- **Native toasts show over sheets.** iOS draws a presented sheet above the root, so every
  presented layer in `ui/Sheet.tsx` mounts its own `ToastHost` and only the topmost renders.

### 10.11 The sheet is for doing (#79, D9)

Lift workouts are done on the session sheet (14 of the owner's 21 plans were lift-only, and
§10.4's "no runner for lift-only sessions" stands), but the sheet was a planning screen: the
model's panel, a Circuit switch and a split fold per block, and nineteen implement chips sat
above set 1, and a second, empty "What did you lift?" sat under the plan. Web and native,
pinned in `app/smoke/sheet.jsx` and `app/smoke/editor.jsx`:

- **Doing mode** (`PrescriptionEditor doing`): a planned workout on its day or after opens
  on the first exercise with a set still to do (`firstUnticked`), and the next opens as it is
  finished. Each card is the name, the implement as one small switch, last time, and per set
  reps, weight and a ✓ (`SetTick`; it writes `typed` and `ticked`, so it is the log, D11,
  and touches a plan for today, D10; an edited set is a ring a tap ticks, #111). A set with
  no number cannot be ticked (its ✓ goes to its first box),
  so a ✓ always means logged. A block note is stored when its box is left (`noteDraft`). A done plan's earlier day reads as done as written (`asWritten`). A
  day still to come is still planning and gets the planner's editor.
- **Planning is one tap away, never above the sets.** A block's Circuit switch, where it
  lands, rename, note, reorder, move and remove are its ⋯ (`BlockMenu`); asking the model is
  behind the pencil (`DetailsSheet`, `planTalkWhere`) and only with a model on offer. A
  block's note (the warm-up prose) shows under its head.
- **One editor.** On an entry with a plan, the form leaves out its lift field unless it
  already holds rows (a run of a mixed plan writes them).
- **One sheet.** The Log opens `SessionSheet` (`LogSheet`), not a bare form: a planned
  workout from the Log shows its plan, its done chip and its sharing, like Today; nothing is
  started from history.
- **Implements** lead with what the exercise declares (`implementChoices`), then Other….
- A run under way or finished says **Carry on**, not Start.

### 10.12 Two people, one workout (#80, 2026-11-08)

The grading's finding: a shared sheet put a person bar, a Sync card, a "With" section and the
model panel above the first exercise (about 1,150px down), its header counted the owner's
sets over Sam's side, and someone's session opened from their week had a third style of
footer. Web and native, pinned in `app/smoke/people.jsx`:

- **One sharing chip under the title**, beside the done chip; the panel behind it holds the
  sync switch, Copy my exercises and Take off / Add. Pinned absent: the "With" section, the
  × chips, the Sync card, and the copy button under their log.
- **The header follows the side on screen**, and the You | Sam switch says each side's done
  state. Sam's day rows say it per session.
- **The other side is told.** `sharedFrom.sync` (§3) makes "Exercises stay in step with
  Alex's" possible on Sam's own sheet.
- **One set of sheet parts** (`sheetparts.jsx`): `PersonEntrySheet` uses the owner's done
  chip, Undo toast and Start footer.
- **The model panel only while the model is on offer** (`aiOffered`, as §3 / #55 say).
- **The piece button is worded from its block** (`pieceWords` in `editor.jsx`): a lift block
  adds a hold, a ride an interval, a swim a swim set.
- **Data safety, first**: a weight on a shared copy is that person's log, typed mark or not
  (§3, `ownWeight`).

### 10.13 One feel (#82, 2026-11-08)

The last fix of overhaul 2: the G-visual-ia token contract on both platforms at once. Look
only; behaviour did not change. Pinned by `app/smoke/system.jsx` (and the cases named):

- **One size per role**, the same numbers in `styles.css` and `mobile/src/theme.ts`: caption
  12 (timestamps, ticks, provenance only), label 14 (anything read to choose the next tap:
  units, modes, field labels, chips), body 16, title 18, screen 24, stat 32, the live clocks
  88–160 and the runner's set in progress 56. The desktop changes layout, never type. Every
  font size, radius and space in every stylesheet and native screen is a token; the retired
  ones (11/13/15/17/22, `--sp-5`, `radius.sm`…) fail the suite.
- **Targets**: 44 the floor for everything pressed on its own (filter chips and segments were
  36/38), 48 buttons and fields, 56 rows and a running workout's primary.
- **Four buttons**: primary, secondary (ghost folded in), quiet, destructive (was `bad`).
- **Layout matrix** (docs/DESIGN.md "Layout"): at 1024 and up the shell caps at 1120, the Log is
  a 680 reading column and Progress lays charts out side by side; `main[data-tab]` carries it.
- **The sheet header** (#91's review): a title row whose context line never wraps, and the
  state row (done chip, sharing) across the full width under it
  (`SessionSheet(header at 390 on an older day…)`).
- **One name per action**: Add to <the day>, Start workout, Finish workout, Remove workout,
  Done editing (`copy(one name per action…)`). The screen probe is under Troubleshooting.
- `scripts/test.mjs` refuses a test file or a test-running script that no listed suite runs,
  whatever its name (it saw only `test:*` names).

### 10.14 The sheet, regrade 1 (#94, 2026-11-08)

The regrade's sheet findings, web and native, each pinned in `app/smoke/` (sheet, today,
editor, timer, planner, people):

- **Toasts start under the topmost header** on the web too (`toastTop` in `toast.jsx`, the
  phone's `ToastHost top`): over a sheet the deck covered its X, and the toast's ✕ sat where
  Close is. Every full-screen workout modal on the phone mounts its own `ToastHost`.
- **The interval timer comes back to its sheet.** The phone hides the sheet (`Modal hidden`,
  state kept), opens the timer on `onDismiss`, and brings the sheet back at its scroll
  position on `onReturn` (`closeTimer`). The web's sheet stays under the timer. The setup's
  X is at the top left, like every workout screen.
- **Doing mode moves on** (`doingMove`): the exercise just finished folds, the next one is
  scrolled into view (`useSheetScroll` on the phone).
- **One tap has a way back**: a sheet opened on a workout a tap just wrote (quick log, a pick
  in Log a workout) and closed with nothing on it says "Logged Walk" with Undo
  (`placedUndoText`, `closeSheet` in DaySessions).
- **Honest words**: note boxes hint ("Anything worth remembering"), never a climb written
  out as if logged; one date format on a sheet (`dayWords`/`dayPhrase`); a plan in progress
  on Today says "4 of 18 sets" (`planProgress`); an empty day to come offers "Plan a workout
  for <day>"; the kept screen offers "See it on <day>" for a later day.
- **Remove lives in Edit.** The sheet's header is Edit and Close; Remove workout is a worded
  button at the foot of Edit this workout, which asks first and has no footer (its "Done"
  was a Close, and the second "Done" on the sheet). The done chip is named by state and
  action ("Done, mark undone").
- **One sheet whichever door**: Sam's copy of a shared workout opened from Sam's day opens
  the owner's own sheet on Sam's side (`ownerEntryFor`); anything else of theirs opens
  `PersonEntrySheet`, which is their side's body (the doing editor, their history).

### 10.15 Code health (#98, 2026-11-08)

The regrade's code findings, behaviour unchanged except where a test names a bug:

- **The runner has one controller**, `lib/runflow.js` (`useRunner` and the `*Tap` writes),
  shared with the phone. Characterisation tests drove the old runner tap by tap in a real
  DOM before anything moved (`app/runner.dom.test.jsx`), and passed unchanged after.
- **The phone's typing rules are data** (`ui/sheetPolicy.ts`), run in node by
  `app/native.test.js`, which also ratchets the `as any` count in `mobile/src`.
- **Files say what is in them**: `tabs.jsx` is Today, `daylist.jsx` its rows,
  `dayswitcher.jsx` the switcher; `App.jsx` renders, `appdata.jsx` decides, `shell.jsx`
  is the frame's pieces. The phone's `tabs.tsx` split the same way (`daylist.tsx`).
- **ESLint** (`pnpm run lint`): undefined names, hooks, and a reason after `--` on every
  suppression. **`pnpm run check`** is tests, lint, build and the mobile typecheck.
- **Lazy parts** (`lazy.jsx`): Plan a workout (`planner.jsx`), the interval timer's screen
  (`timer.jsx`; its host, `timerhost.jsx`, is static) and WHOOP on Today (`whoopday.jsx`).
  **Nothing a sheet or a workout in progress draws is lazy**: `PlanTalk` is `plantalk.jsx`,
  WHOOP's workouts stay in `whoop.jsx`, the timer's running face is `timerrun.jsx`, and
  the bundle pin walks the sheet's, runner's and workout mode's imports for any lazy part.
  Each part is fetched ahead so the service worker has it offline. **A failed load never
  covers anything**: what is always mounted (WHOOP on Today, a resumed timer) draws
  nothing; a screen the user opened says so inside itself (`LoadFailed`, in the flow) with
  Try again and its own way out.
- The sharing detail moved to `docs/people.md`; §3 keeps what must never break.

## 11. Before you finish

- `pnpm run check` at the repo root passes: every suite, `pnpm run lint` (ESLint over
  `app/src`: undefined names, the rules of hooks, and a reason after `--` on every
  suppression), the build and the mobile typecheck.
- If you touched shared content in `test/fixtures/plan.json`, you ran
  `node app/starter.build.mjs` and the generated files are in the diff.
- If you removed or moved a control, there is a smoke case asserting the absence at the
  old place and the presence at the new one.
- If you added a route into the menu or the planner, there is a reachability assertion.
- If you added a setting, it has an env override, a source shown on the Settings page,
  and an entry in `.env.example`; and it is off (or harmless) by default.
- If you touched an AI run, its tool flags still deny shell and writes to the log and the
  plan, and `server/prompts.test.js` still passes.
- No personal details, hostnames, home paths or secrets went into tracked files.
  Deployment-specific notes belong in the untracked `AGENTS.local.md`.
