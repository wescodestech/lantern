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

## Demo path

1. Badge in as `charge` and open a transport request from the clipboard.
2. Badge out, then sign in as `transport`.
3. Assign a unit and record a handoff note.
4. Reload the page and confirm the request stays `HANDED_OFF` with the note.

See [docs/architecture.md](docs/architecture.md) for the product design.
