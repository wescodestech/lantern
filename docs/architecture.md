# lantern

Lantern After Hours. Night operations for a fictional regional medical center. Charge nurses and transport leads take patient-transport and bed requests, track unit status, and close the shift with a timeline.

## Users

- Charge nurse: opens bed and transport requests
- Transport lead: assigns units and records handoffs
- House supervisor: watches severity, escalations, and the shift report

## Domain

- Units, beds, and transport vehicles
- Requests with severity and destination
- Assignments and handoff notes
- On-call roster and escalation
- Shift timeline and end-of-shift report

## Containers

| Service | Image / build | Responsibility |
|---|---|---|
| `db` | `postgres:16` | Requests, units, roster, timeline, audit rows |
| `api` | NestJS | Auth, assignment rules, escalation, REST API |
| `web` | Next.js | Night board, request detail, roster, shift report |

Compose starts all three. The API waits for Postgres, runs migrations, then serves `/health` and `/ready`.

## API surface

- `POST /auth/login`
- `GET/POST /requests`
- `POST /requests/{id}/assign`
- `POST /requests/{id}/handoff`
- `POST /requests/{id}/escalate` with `{reason}`
- `POST /requests/{id}/escalation/acknowledge` with `{directive}` (supervisor)
- `GET /units`
- `GET /roster`
- `GET /reports/shift`

## Dispatch clock and escalation

- Each request stores `dueAt`, set at creation from severity: stat 10 minutes, urgent 20, routine 45. These are demo values, not clinical guidance.
- The clock measures time to assignment. The server derives the state when requests are read: `ON_TIME`, `AT_RISK` (25% or less of the limit left), `OVERDUE`, then `MET` or `MISSED` once assigned.
- There is no background job or scheduler. Overdue is computed on read, and a person raises the escalation.
- An `Escalation` row (one per request) records the trigger (`SLA_BREACH` when past the deadline, otherwise `SUPERVISOR`), reason, who raised it, and the supervisor's acknowledgement and directive.
- Escalation does not change the request status or block assignment or handoff.
- Each escalation and acknowledgement writes its audit row in the same transaction.

## Frontend

- Night board with open, assigned, and escalated requests
- Request detail with handoff notes
- Unit status and on-call roster
- End-of-shift report

## Data

Core tables: `users`, `units`, `beds`, `vehicles`, `requests`, `assignments`, `handoffs`, `roster_slots`, `escalations`, `shift_events`, `audit_events`.

## Security

- Charge nurse, transport lead, and supervisor roles
- Transport leads update only assigned requests
- Escalations require a supervisor or an expired SLA
- Every handoff writes an audit row

## AWS later

RDS Postgres, ECS for `api` and `web`, Secrets Manager, CloudWatch. The local demo stays on Compose.

## Roadmap

1. **M0 Foundation** — Compose, NestJS health, migrations, seed units, CI
2. **M1 Core records** — login, units, requests, audit log
3. **M2 Night workflow** — assign, handoff, escalate, roster
4. **M3 Controls and reporting** — role gates, shift report, timeline export
5. **M4 AWS readiness** — env config, RDS notes, deploy checklist

## Backlog

### M0
- Create the three-container Compose file
- Add NestJS `/health` and `/ready`
- Add migrations and seed units and beds
- Add GitHub Actions build and test

### M1
- Add login and role claims
- CRUD for units and requests
- Write audit events on create and update

### M2
- Assign a transport unit or bed
- Record a handoff note
- Escalate a request by severity or SLA
- Show the on-call roster on the night board

### M3
- Restrict the shift report by role
- End-of-shift timeline
- Request volume and escalation report

### M4
- Document RDS and ECS variables
- Add attachment storage notes for handoff files
- Publish a local-to-AWS runbook
