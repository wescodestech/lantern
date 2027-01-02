"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, Session } from "../lib/api";

type Unit = { id: string; name: string; kind: string; status: string };
type Handoff = { id: string; note: string; actorName: string };
type RequestItem = {
  id: string;
  kind: string;
  patientRef: string;
  origin: string;
  destination: string;
  severity: string;
  status: string;
  assignment?: { unitId: string; leadName: string } | null;
  handoffs: Handoff[];
};

const DEMO_ACCOUNTS = [
  { username: "charge", label: "Avery Chen · Charge nurse" },
  { username: "transport", label: "Luis Ortega · Transport lead" },
  { username: "supervisor", label: "Morgan Hale · House supervisor" },
];

function locationName(value: string) {
  const trimmed = value.trim();
  if (/^ed\b/i.test(trimmed)) return "ED";
  if (/^4\s*west/i.test(trimmed)) return "4 West";
  if (/bed\s*4\s*west/i.test(trimmed)) return "4 West";
  return trimmed.replace(/\s+bay\s+\d+$/i, "");
}

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [username, setUsername] = useState("charge");
  const [password, setPassword] = useState("lantern");
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selectedUnits, setSelectedUnits] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState("");
  const [now, setNow] = useState(() => new Date());

  async function refresh(token: string) {
    const [nextRequests, nextUnits] = await Promise.all([
      api<RequestItem[]>("/requests", {}, token),
      api<Unit[]>("/units", {}, token),
    ]);
    setRequests(nextRequests);
    setUnits(nextUnits);
    setSelectedId((current) => current || nextRequests[0]?.id || "");
  }

  useEffect(() => {
    const raw = window.localStorage.getItem("lantern-session");
    if (!raw) return;
    const saved = JSON.parse(raw) as Session;
    setSession(saved);
    refresh(saved.token).catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selected = requests.find((request) => request.id === selectedId) || requests[0];
  const canCreate = session ? session.user.role !== "TRANSPORT_LEAD" : false;
  const canMove = session ? session.user.role !== "CHARGE_NURSE" : false;

  const censusRows = useMemo(() => {
    const locations = new Map<string, { cells: { id: string; label: string; tone: "taken" | "hold" | "open" }[] }>();

    function ensure(name: string) {
      if (!locations.has(name)) locations.set(name, { cells: [] });
      return locations.get(name)!;
    }

    for (const unit of units) {
      const row = ensure(unit.kind === "bed" ? locationName(unit.name) : "Transport");
      row.cells.push({
        id: unit.id,
        label: unit.kind === "vehicle" ? unit.name.replace("Transport ", "T") : unit.name.replace(/^Bed\s+/i, ""),
        tone: unit.status === "available" ? "open" : "taken",
      });
    }

    for (const request of requests) {
      if (request.status === "HANDED_OFF") continue;
      const origin = ensure(locationName(request.origin));
      origin.cells.push({
        id: `${request.id}-origin`,
        label: request.patientRef.replace("LN-", ""),
        tone: request.severity === "stat" ? "hold" : "taken",
      });
      const destination = ensure(locationName(request.destination));
      destination.cells.push({
        id: `${request.id}-dest`,
        label: request.patientRef.replace("LN-", ""),
        tone: "hold",
      });
    }

    return [...locations.entries()];
  }, [requests, units]);

  const timeline = useMemo(() => {
    return requests.flatMap((request) => {
      const items = [
        {
          id: `${request.id}-status`,
          stamp: request.status.replaceAll("_", " "),
          text: `${request.patientRef} ${request.origin} → ${request.destination}`,
        },
      ];
      for (const handoff of request.handoffs) {
        items.push({
          id: handoff.id,
          stamp: "Handoff",
          text: `${handoff.actorName}: ${handoff.note}`,
        });
      }
      return items;
    });
  }, [requests]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const next = await api<Session>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      window.localStorage.setItem("lantern-session", JSON.stringify(next));
      setSession(next);
      await refresh(next.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    }
  }

  async function createRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const created = await api<RequestItem>(
        "/requests",
        {
          method: "POST",
          body: JSON.stringify({
            kind: "transport",
            patientRef: String(form.get("patientRef")),
            origin: String(form.get("origin")),
            destination: String(form.get("destination")),
            severity: String(form.get("severity")),
          }),
        },
        session.token,
      );
      formElement.reset();
      setSelectedId(created.id);
      await refresh(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create request");
    }
  }

  async function assign(requestId: string) {
    if (!session) return;
    const unitId = selectedUnits[requestId] || units[0]?.id;
    if (!unitId) return;
    try {
      await api(`/requests/${requestId}/assign`, { method: "POST", body: JSON.stringify({ unitId }) }, session.token);
      await refresh(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign unit");
    }
  }

  async function handoff(requestId: string) {
    if (!session) return;
    try {
      await api(
        `/requests/${requestId}/handoff`,
        {
          method: "POST",
          body: JSON.stringify({
            note: notes[requestId] || "Patient received. Transport clear.",
          }),
        },
        session.token,
      );
      await refresh(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record handoff");
    }
  }

  function signOut() {
    window.localStorage.removeItem("lantern-session");
    setSession(null);
    setRequests([]);
    setUnits([]);
    setSelectedId("");
    setError("");
  }

  if (!session) {
    return (
      <div className="login">
        <section className="ward">
          <div>
            <div className="brand">Lantern After Hours</div>
            <h1>The house is on the board.</h1>
            <p className="muted" style={{ maxWidth: "42ch" }}>
              Unit census, bed holds, and transport live on one night whiteboard.
            </p>
          </div>
          <div className="ward-preview">
            <div>
              <span>Charge nurse</span>
              <b>Opens requests</b>
            </div>
            <div>
              <span>Transport lead</span>
              <b>Assigns and hands off</b>
            </div>
            <div>
              <span>House supervisor</span>
              <b>Watches the night</b>
            </div>
          </div>
        </section>
        <form className="station" onSubmit={login}>
          <div className="brand">Night station</div>
          <h1>Badge in</h1>
          <p className="muted">Seeded overnight accounts. Password lantern.</p>
          <div className="badges">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.username}
                type="button"
                className={username === account.username ? "active" : ""}
                onClick={() => setUsername(account.username)}
              >
                {account.label}
              </button>
            ))}
          </div>
          <label>
            Username
            <input value={username} onChange={(event) => setUsername(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <button className="enter" type="submit">
            Enter night station
          </button>
          {error ? <p className="error">{error}</p> : null}
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="top">
        <strong>Lantern After Hours</strong>
        <div className="clock">
          NIGHT SHIFT · {now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · HOUSE OPEN
        </div>
        <div>
          {session.user.displayName}
          <button type="button" onClick={signOut}>
            Badge out
          </button>
        </div>
      </header>

      <div className="floor">
        <section className="census">
          <h2>Unit census</h2>
          <div>
            {censusRows.map(([name, row]) => (
              <article className="unit-row" key={name}>
                <h3>{name}</h3>
                <div className="beds">
                  {row.cells.map((cell) => (
                    <div className={`bed ${cell.tone === "open" ? "" : cell.tone}`} key={cell.id}>
                      {cell.label}
                    </div>
                  ))}
                </div>
                <div className="count">
                  {row.cells.filter((cell) => cell.tone !== "open").length} / {row.cells.length}
                </div>
              </article>
            ))}
          </div>
          <div className="timeline">
            <h2>Shift timeline</h2>
            <ol>
              {timeline.length === 0 ? (
                <li>
                  <time>Now</time>
                  <span>No night traffic yet.</span>
                </li>
              ) : (
                timeline.map((item) => (
                  <li key={item.id}>
                    <time>{item.stamp}</time>
                    <span>{item.text}</span>
                  </li>
                ))
              )}
            </ol>
          </div>
        </section>

        <aside className="queue">
          <h2>Transport clipboard</h2>
          {requests.map((request) => (
            <button
              className={`clip ${selected?.id === request.id ? "active" : ""}`}
              key={request.id}
              type="button"
              onClick={() => setSelectedId(request.id)}
            >
              <span className={`sev ${request.severity}`}>{request.severity}</span>
              <div className="id">{request.patientRef}</div>
              <div className="route">
                {request.origin} → {request.destination}
              </div>
              <div className="route">{request.status.replace("_", " ")}</div>
            </button>
          ))}

          {selected ? (
            <div className="detail">
              <h3>{selected.patientRef}</h3>
              <div>
                {selected.origin} → {selected.destination}
              </div>
              <p className="muted">{selected.status.replace("_", " ")}</p>
              {selected.status === "OPEN" && canMove ? (
                <>
                  <label>
                    Assign unit
                    <select
                      value={selectedUnits[selected.id] || units[0]?.id || ""}
                      onChange={(event) =>
                        setSelectedUnits((current) => ({
                          ...current,
                          [selected.id]: event.target.value,
                        }))
                      }
                    >
                      {units.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {unit.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="handoff" type="button" onClick={() => assign(selected.id)}>
                    Assign and send
                  </button>
                </>
              ) : null}
              {selected.status === "ASSIGNED" && canMove ? (
                <>
                  <label>
                    Handoff note
                    <textarea
                      value={notes[selected.id] || ""}
                      placeholder="Patient received. Transport clear."
                      onChange={(event) =>
                        setNotes((current) => ({
                          ...current,
                          [selected.id]: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <button className="handoff" type="button" onClick={() => handoff(selected.id)}>
                    Record handoff
                  </button>
                </>
              ) : null}
              {selected.handoffs.map((handoffItem) => (
                <p key={handoffItem.id}>
                  {handoffItem.actorName}: {handoffItem.note}
                </p>
              ))}
            </div>
          ) : null}

          {canCreate ? (
            <form className="detail" onSubmit={createRequest}>
              <h3>New request</h3>
              <div className="create-grid">
                <label>
                  Patient
                  <input name="patientRef" placeholder="LN-2048" required />
                </label>
                <label>
                  Origin
                  <input name="origin" placeholder="ED Bay 2" required />
                </label>
                <label>
                  Destination
                  <input name="destination" placeholder="CT" required />
                </label>
                <label>
                  Severity
                  <select name="severity" defaultValue="urgent">
                    <option value="routine">routine</option>
                    <option value="urgent">urgent</option>
                    <option value="stat">stat</option>
                  </select>
                </label>
                <button className="enter" type="submit">
                  Open request
                </button>
              </div>
            </form>
          ) : null}
          {error ? <p className="error">{error}</p> : null}
        </aside>
      </div>

      <footer className="roster">
        <span>On call</span>
        <span>
          <b>Hale</b> house
        </span>
        <span>
          <b>Ortega</b> transport
        </span>
        <span>
          <b>Chen</b> charge
        </span>
        {units.map((unit) => (
          <span key={unit.id}>
            {unit.name} · {unit.status}
          </span>
        ))}
      </footer>
    </div>
  );
}
