# Quizroom — Real-Time Quiz Hosting Platform

A self-hosted live quiz platform for classrooms, trivia events, training
sessions and friends. Hosts create and launch quizzes, players join with a room
code (no registration), and everyone sees questions, deadlines, scores and
results in real time.

Built with React, TypeScript, Node.js, Express, Socket.IO, PostgreSQL and Redis.

## Features

- Create, edit, duplicate and delete multilingual quizzes with 2–6 options for
  choice questions or a list of accepted written answers.
- Mix Multiple Choice, True/False, Multiple Selection and Free Text in a single
  quiz.
- Configure question time limits, base points and maximum speed bonuses.
- Host live sessions with unique six-character room codes, a waiting room and
  explicit host controls.
- Guest participation with a generated reconnect credential; reconnect after a
  network interruption or refresh in the same browser tab.
- Server-authoritative timers, scoring and first-answer-only submission.
- Live answer counts, answer reveal, scores and final leaderboard.
- English and Japanese interface and question translations; untranslated content
  falls back to English.
- Per-quiz custom brand name, accent colour and optional locally uploaded
  PNG/JPEG/WebP logo.
- Session history, per-question accuracy, response times and participant
  results; host-only CSV export.
- Docker Compose, shared TypeScript contracts, tests, pinned direct
  dependencies, npm lockfile, Prettier and GitHub Actions.

## Randomisation

In **Quiz details**, enable either or both settings independently.

- **Shuffle question order** changes the sequence of questions for each new room.
- **Shuffle answer options** rearranges Multiple Choice and Multiple Selection
  options, keeping translations and correct answers together. True/False and
  Free Text stay unchanged.

Both settings default to off and are copied when duplicating a quiz. Quizroom
shuffles a copy once when creating a room and stores that order in its PostgreSQL
session snapshot. Hosts, participants and the presentation screen share the same
order, including after reconnects or restarts. Scoring, analytics and CSV question
numbers follow the snapshot. Editing the saved quiz cannot change an existing
room. Separate rooms can produce the same order by chance.

Older quizzes and sessions without these settings keep their existing order.
No database migration is required.

## Question images

Each question type supports one optional local PNG or JPEG. Choose a file in
the editor to preview it, replace it or remove it. The limit is 500 KiB
(512,000 bytes) and 16 megapixels per image. The complete quiz JSON, including
base64 encoding and branding, must fit within 4 MiB. URLs and SVG are rejected.

Images are stored inline in PostgreSQL JSONB with the quiz and copied into
duplicates and live session snapshots. Editing a quiz leaves existing sessions
unchanged. Only the current question image is sent to live screens, through
answer reveal. Uploaded files retain their metadata, so remove sensitive metadata
before uploading. Existing quizzes without images need no migration.

## Quick start

Requirements: Docker with Compose v2. From the repository root:

```sh
docker compose up --build -d
docker compose ps
```

Open [http://localhost:3002](http://localhost:3002). The frontend, REST API and
Socket.IO share this origin. No external cloud account or payment is required.
The default host access key is **quiz-local-host**, intended only for local
demonstration.

1. Open **I'm hosting a quiz**, sign in, and select **Use sample quiz** (or
   create your own). Save the quiz.
2. Click **Host live**. Keep the host tab open.
3. Open another tab or an incognito window, visit the same URL, enter the room
   code and a display name, then join. Repeat in a second tab with a different
   name if desired.
4. Start the quiz on the host screen. Answer from the participant screens. Close
   answers or wait for the timer, reveal the result, and advance through the
   questions.
5. Finish the quiz and open session analytics. Download the CSV from there.

The guest token is stored in that tab's session storage; refreshing a joined tab
should restore its identity. A separate new tab/independent browser can join as
another guest while the lobby is open. If the tab's storage is lost, the guest
identity cannot be recovered. Host authentication uses an HTTP-only cookie and a
shared installation access key. The quiz content is snapshotted when a room is
created, so later edits or deletion do not change historical results.

The application runs migrations for the initial schema when it starts, including
when a database volume already exists. No local npm installation is required to
run the Docker environment. The PostgreSQL named volume retains quiz and session
data between restarts.

```sh
curl http://localhost:3002/api/health
docker compose logs --tail=50 app
docker compose stop
# Resume later:
docker compose start
```

Avoid `docker compose down -v` unless you deliberately want to delete all stored
quizzes and rooms.

### Present on a projector

Select **Open Presentation** in the live host screen and move the new tab to the
projector. On another device, open the same site at `/present/ABC123`, replacing
ABC123 with the room code. Select **Fullscreen** and choose English or Japanese
on the display.

Anyone with the room code can watch without signing in or joining as a player.
The public view includes display names and scores. Use **Show Leaderboard**
after revealing an answer and **Show Answer** to return to the distribution. The
display remembers this choice on refresh, follows the next question
automatically and shows final standings when the quiz ends.

### Optional: host on a trusted local network

The default port mapping binds to loopback only, so other devices cannot reach
it. To play with phones on the same trusted Wi-Fi network, copy `.env.example`
to `.env`, set `BIND_HOST=0.0.0.0`, and set `APP_ORIGIN` to the exact URL people
will use (for example `http://192.168.1.10:3002`, substituting your computer's
actual LAN IP). Set strong unique `HOST_ACCESS_KEY` and `COOKIE_SECRET`. Start
the app again with `docker compose up -d` to apply changes. Use the same
configured LAN URL on all devices.

Only do this on a trusted network. HTTP traffic is unencrypted, and every holder
of the host key has access to all host functions. Do not configure router port
forwarding or expose the demo to the internet. For public deployment, add HTTPS,
real host accounts and per-host ownership checks, CSRF protection appropriate to
your deployment, session revocation, monitoring and abuse protection. Set
`SECURE_COOKIE=true` only when using HTTPS. Changing PostgreSQL's password on an
existing volume requires changing the existing database role password as well;
changing the environment alone will not update it.

## Architecture

```mermaid
flowchart LR
    H[Host browser] <-->|REST and Socket.IO| A[Express and Socket.IO]
    P[Presentation screen] <-->|Read-only Socket.IO| A
    G[Guest browsers] <-->|Socket.IO and join API| A
    A <-->|Row-locked transactions| P[(PostgreSQL)]
    A <-->|Atomic rate limits| R[(Redis)]
    T[Deadline sweep] --> A
```

PostgreSQL is the authoritative store for quiz definitions and room snapshots.
Each room mutation is executed inside a transaction using
`SELECT ... FOR UPDATE` to serialize concurrent state changes. The session's
version is checked for host commands to prevent stale duplicate transitions, and
each answer is keyed logically by participant and question. Socket.IO broadcasts
the latest personalized room view after commit; clients discard older versions.
The guest view never includes future questions, correct answers before reveal,
other participants' selections or reconnect credentials.

The server rejects late answers using its own clock, even if the deadline sweep
has not yet closed a question. The deadline is stored in PostgreSQL and the
sweep closes expired rooms after restarts. Redis uses an atomic
increment-and-expire script for login, join and answer rate limits. PostgreSQL
stores hashed participant credentials; raw tokens are only returned when
joining.

### Session lifecycle

```mermaid
stateDiagram-v2
    [*] --> Lobby
    Lobby --> Question: Host starts
    Question --> Closed: Deadline or host closes
    Closed --> Reveal: Host reveals
    Reveal --> Question: Next question
    Reveal --> Finished: Last question completed
    Finished --> [*]
```

**Free Text** has two grading modes.

- **Exact Match** is the default for new and existing questions. Enter 1–10
  accepted answers, one per field.
- **AI-Assisted Grading** is configuration only. It is not operational. Enter
  a required reference answer (up to 1,000 UTF-16 code units), optional grading
  criteria (up to 2,000) and up to 10 optional answers for future exact matching
  before semantic evaluation. Hosts can save, edit and duplicate these quizzes.
  Quizroom blocks hosting until every AI-assisted question is switched to
  Exact Match and has an accepted answer. No AI requests are made.

Switching modes keeps the reference and criteria in the current editor draft.
Saving in Exact Match mode omits those fields. The following gameplay details
apply to Exact Match.

Each accepted answer and
submission is limited to 200 UTF-16 code units, including surrounding spaces.
Players type an answer and press **Submit Answer**. The first successful
submission locks the original text and restores it on reconnect.

Grading trims surrounding whitespace, normalises both strings to Unicode NFC,
applies locale-independent lowercase and normalises to NFC again. An exact match
with any accepted answer earns the usual time-based score. For example,
accepting New York City and NYC allows new york city and NYC . Internal
whitespace, punctuation and character width remain significant. There is no
fuzzy matching or partial credit.

The public screen shows the submission count during play. The reveal displays
accepted answers and correct and incorrect totals. Unanswered questions count
towards neither total. Individual submissions are visible to their authors and
in host-only finished results. CSV downloads append one column per written
question (for example, question_4_text) with the existing spreadsheet formula
protection. Treat these downloads as private.

For **Multiple Selection**, check at least two correct options in the editor.
Players can select and deselect options until they press **Submit Answer**. The
server scores the submission at that moment. Only an exact match earns points,
in any order. Missing or extra selections earn zero. Each submission counts once
toward participation and accuracy. Reveal percentages divide each option’s count
by the total number of selections. For example, if two players choose A+C and
B+C, C receives 2 of 4 selections (50%).

For correct answers:

`score = base points + floor(max speed bonus × fraction of time remaining)`

Incorrect answers receive zero points. Set the speed bonus to zero for fixed
scoring. Only the first answer counts; repeating the same answer safely returns
success without adding points. Scores are not exposed for the current question
until the reveal. Analytics accuracy is correct submitted answers divided by all
submitted answers, not attendance; response time excludes unanswered questions.
CSV includes participant totals and neutralizes spreadsheet formulas in text
cells.

### Free Text data format

Only Free Text supports `gradingMode`. Omission means `"exact"` for older
quizzes. In `"ai"` mode, supply `referenceAnswer` and optionally
`gradingCriteria` and `acceptedAnswers`. Grading settings stay in the host
quiz data. Guest and presentation snapshots exclude the settings before reveal.

For Exact Match, save a question with `type: "freeText"`, `options: []` and
`acceptedAnswers: ["Tokyo", "東京"]`. Omit both correct index fields. The
existing Socket.IO `answer` event accepts a string in `option`, for example
`{"questionId":"550e8400-e29b-41d4-a716-446655440003","option":"東京"}`. Only
the submitting player receives that string in `me.selected`. The reveal snapshot
adds `textReveal` with `acceptedAnswers`, `correct` and `incorrect`. The host
analytics endpoint includes per-question `responses` with player IDs, original
text, correctness and response times. Quiz and session JSONB records require no
migration.

### REST API

| Method             | Endpoint                            | Access                          |
| ------------------ | ----------------------------------- | ------------------------------- |
| GET                | /api/health                         | Public, local service readiness |
| GET / POST         | /api/host/session / /api/host/login | Host session check / login      |
| POST               | /api/host/logout                    | Clear host cookie               |
| GET / POST         | /api/quizzes                        | Host                            |
| GET / PUT / DELETE | /api/quizzes/:id                    | Host                            |
| GET / POST         | /api/rooms                          | Host                            |
| POST               | /api/rooms/:code/join               | Guest, lobby only               |
| GET                | /api/rooms/:code/analytics          | Host, finished rooms            |
| GET                | /api/rooms/:code/export.csv         | Host, finished rooms            |

The Socket.IO handshake requires a room code and role. Hosts need a host cookie,
guests need a participant token and presenters have read-only access with the
code alone. `room:state` delivers authoritative snapshots. `host:action` accepts
an action and expected version; `answer` accepts a question ID and a zero-based
option index for Multiple Choice or True/False. For `type: "multipleSelection"`,
save `correctIndices` instead of `correctIndex` and submit a nonempty array of
distinct option indexes, for example
`{"questionId":"550e8400-e29b-41d4-a716-446655440002","option":[2,0]}`. The room
snapshot returns the player's own array in `me.selected` and publishes
`correctIndices` only during reveal. Existing JSONB records need no migration.
Questions without a type retain Multiple Choice behaviour. Both socket events
acknowledge success or validation errors.

## Project structure

```text
quiz-hosting-platform/
├── backend/           # Express, domain engine, PostgreSQL store, Socket.IO, tests
├── frontend/          # React/Vite dashboard, quiz editor, host & guest views
├── shared/            # Shared TypeScript contracts
├── db/schema.sql      # Idempotent initial schema
├── compose.yaml       # App, PostgreSQL, Redis
├── Dockerfile         # Multi-stage build, non-root runtime
├── .github/workflows/ # CI
├── .env.example
├── .prettierrc.json
└── package-lock.json
```

## Local development and verification

For editor type checking or running tests outside Docker, install Node.js 22 and
run `npm ci` once at the repository root. npm workspaces install the frontend
and backend together. Prettier is root-level:

```sh
npm run format
npm run format:check
npm test
npm run build
npm audit
```

The tests cover scoring, timing, validation, authentication, duplicate-answer
handling, result visibility, CSV escaping and an HTTP/Socket.IO multiplayer flow
with concurrent participants and reconnection. The transport integration test
uses an in-memory test double; the production app always uses PostgreSQL and
Redis.

A separate PostgreSQL integration test checks real row locking and persistence.
Run it against a dedicated disposable test database (never use your production
database):

```sh
TEST_DATABASE_URL=postgres://quiz:password@127.0.0.1:5432/quiz_test npm test
```

It creates and drops a uniquely named schema. CI provisions its own PostgreSQL
test database. Without TEST_DATABASE_URL, that test is skipped. Redis-specific
runtime and Docker startup can be verified with the manual quick-start flow.

For frontend hot reload with the Compose backend running, add
`http://127.0.0.1:5173` to the comma-separated APP_ORIGIN value in .env,
recreate only the app service, then run `npm run dev:frontend` from the root.
Vite proxies API requests and WebSocket connections to port 3002. For backend
development outside Docker, supply a reachable PostgreSQL connection
(DATABASE_URL or standard PG\* variables), REDIS_URL, HOST_ACCESS_KEY and
COOKIE_SECRET, then run `npm run dev:backend`. The default schema path is
relative to the repository root.

## Limits and next steps

This is a single-application-server local/self-hosted MVP, not a production SaaS
system. It uses the official node-postgres driver with explicit database
transactions, not an ORM. Redis provides rate limiting rather than storing
authoritative room state. Room data is stored as a bounded JSONB snapshot; max
100 participants and 40 questions per room, suited to small live sessions. List
endpoints cap recent quizzes at 200 and rooms at 100. No automatic retention,
multi-host ownership, account registration, moderation, room abandonment
cleanup, multi-server Socket.IO adapter or autoscaling is implemented. No live
load benchmark is claimed. The interface supports English and Japanese; server
error messages remain English. Finished sessions are immutable through the
public app API. Reconnection is token-based and requires retaining that tab's
storage; scores do not rely on socket IDs.

For large events, normalize answer storage, add per-host authorization,
implement scaling and version-aware distributed broadcasts, and validate
real-world concurrency/latency before deploying publicly.
