# lantern

Lantern After Hours is a local night-operations demo for a fictional regional medical center. Charge nurses open transport requests, transport leads assign a unit and record a handoff, and the night board keeps the result after reload.

![Lantern After Hours unit census](docs/demo.gif)

## Run locally

```bash
docker compose up --build
```

- Web: http://localhost:3000
- API: http://localhost:8080
- Postgres: localhost:5432

## Demo accounts

Password for every account is `lantern`.

| Username | Role |
|---|---|
| `charge` | Charge nurse |
| `transport` | Transport lead |
| `supervisor` | House supervisor |

## Dispatch limits

Every request gets a dispatch deadline from its severity. The clock measures time to assignment. These are demo values, not clinical guidance.

| Severity | Assign within |
|---|---|
| `stat` | 10 minutes |
| `urgent` | 20 minutes |
| `routine` | 45 minutes |

A charge nurse or transport lead can escalate an open request once it is overdue. A house supervisor can escalate any open or assigned request early, and acknowledges each escalation with a directive. A request can be escalated once. There is no background job: overdue is computed when the board is read, and a person raises the escalation.

## Demo path: escalation

The seed includes `LN-1038`, an urgent request created 42 minutes before first boot, so it starts overdue.

1. Badge in as `charge`. `LN-1038` shows as overdue on the clipboard.
2. Open it, enter a reason, and select **Escalate**. It moves into the **Escalated** section.
3. Reload and confirm it is still there, then badge out.
4. Sign in as `supervisor`, open `LN-1038`, enter a directive, and select **Acknowledge**.
5. Reload. The directive, names, times, and both shift timeline entries remain.

To run the path again, reset the demo data with `docker compose down -v` (this deletes the local database).

## Demo path: transport

1. Badge in as `charge` and open a transport request from the clipboard.
2. Badge out, then sign in as `transport`.
3. Assign a unit and record a handoff note.
4. Reload the page and confirm the request stays `HANDED_OFF` with the note.

## Tests

API unit tests:

```bash
cd api
npm ci
npx prisma generate
npm test
```

Headless browser tests run against a started stack with a fresh database, because they consume `LN-1038`. A separate Compose project name leaves your usual database volume alone:

```bash
docker compose -p lantern-e2e up --build -d
cd e2e
npm ci
npx playwright install chromium
npm test
cd ..
docker compose -p lantern-e2e down -v
```

Stop your usual stack first, since both use ports 3000, 8080, and 5432.

See [docs/architecture.md](docs/architecture.md) for the product design.
