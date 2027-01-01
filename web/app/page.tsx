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

const COLUMNS = [
  { key: "OPEN", label: "Open" },
  { key: "ASSIGNED", label: "Assigned" },
  { key: "HANDED_OFF", label: "Handed off" },
];

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [username, setUsername] = useState("charge");
  const [password, setPassword] = useState("lantern");
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selectedUnits, setSelectedUnits] = useState<Record<string, string>>({});

  async function refresh(token: string) {
    const [nextRequests, nextUnits] = await Promise.all([
      api<RequestItem[]>("/requests", {}, token),
      api<Unit[]>("/units", {}, token),
    ]);
    setRequests(nextRequests);
    setUnits(nextUnits);
  }

  useEffect(() => {
    const raw = window.localStorage.getItem("lantern-session");
    if (!raw) return;
    const saved = JSON.parse(raw) as Session;
    setSession(saved);
    refresh(saved.token).catch((err: Error) => setError(err.message));
  }, []);

  const metrics = useMemo(
    () => ({
      open: requests.filter((item) => item.status === "OPEN").length,
      assigned: requests.filter((item) => item.status === "ASSIGNED").length,
      handed: requests.filter((item) => item.status === "HANDED_OFF").length,
      stat: requests.filter((item) => item.severity === "stat").length,
    }),
    [requests],
  );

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
      await api(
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
      await refresh(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create request");
    }
  }

  async function assign(requestId: string) {
    if (!session) return;
    const unitId = selectedUnits[requestId] || units[0]?.id;
    if (!unitId) return;
    await api(
      `/requests/${requestId}/assign`,
      { method: "POST", body: JSON.stringify({ unitId }) },
      session.token,
    );
    await refresh(session.token);
  }

  async function handoff(requestId: string) {
    if (!session) return;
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
  }

  if (!session) {
    return (
      <div className="login-shell">
        <section className="login-brand">
          <div className="brand-mark">
            <span />
            Lantern After Hours
          </div>
          <div>
            <h1>Night operations, held in one board.</h1>
            <p>Transport, beds, and handoffs for the overnight desk.</p>
          </div>
          <p className="muted">Demo accounts: charge, transport, supervisor</p>
        </section>
        <section className="login-panel">
          <form className="login-card" onSubmit={login}>
            <h2>Sign in</h2>
            <p className="muted">Use the seeded night-desk accounts. Password: lantern</p>
            <label>
              Username
              <input value={username} onChange={(event) => setUsername(event.target.value)} />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <div style={{ marginTop: 22 }}>
              <button className="primary" type="submit">
                Enter the board
              </button>
            </div>
            {error ? <p className="error">{error}</p> : null}
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-mark">
          <span />
          Lantern
        </div>
        <h1>After Hours</h1>
        <div className="role-chip">{session.user.role.replace("_", " ")}</div>
        <p className="muted">{session.user.displayName}</p>
        <div className="unit-list">
          {units.map((unit) => (
            <div className="unit-chip" key={unit.id}>
              <strong>{unit.name}</strong>
              <span className="muted">
                {unit.kind} · {unit.status}
              </span>
            </div>
          ))}
        </div>
      </aside>

      <section className="workspace">
        <div className="topbar">
          <div>
            <p className="muted">Regional medical center</p>
            <h1 className="app-title">Night board</h1>
          </div>
          <button
            className="ghost"
            type="button"
            onClick={() => {
              window.localStorage.removeItem("lantern-session");
              setSession(null);
            }}
          >
            Sign out
          </button>
        </div>

        <div className="metrics">
          <div className="metric">
            <span>Open</span>
            <strong>{metrics.open}</strong>
          </div>
          <div className="metric">
            <span>Assigned</span>
            <strong>{metrics.assigned}</strong>
          </div>
          <div className="metric">
            <span>Handed off</span>
            <strong>{metrics.handed}</strong>
          </div>
          <div className="metric">
            <span>STAT</span>
            <strong>{metrics.stat}</strong>
          </div>
        </div>

        {session.user.role !== "TRANSPORT_LEAD" ? (
          <form className="panel" onSubmit={createRequest}>
            <h2>Open a transport request</h2>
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
              <button className="primary" type="submit">
                Create
              </button>
            </div>
            {error ? <p className="error">{error}</p> : null}
          </form>
        ) : null}

        <div className="board">
          {COLUMNS.map((column) => (
            <section className="column" key={column.key}>
              <h2>{column.label}</h2>
              {requests
                .filter((request) => request.status === column.key)
                .map((request) => (
                  <article className="request-card" key={request.id}>
                    <header>
                      <strong>{request.patientRef}</strong>
                      <span className={`pill ${request.severity}`}>{request.severity}</span>
                    </header>
                    <div className="route">
                      <span>{request.origin}</span>
                      <span>→</span>
                      <span>{request.destination}</span>
                    </div>
                    <span className={`pill ${request.status.toLowerCase()}`}>{column.label}</span>
                    {request.status === "OPEN" && session.user.role !== "CHARGE_NURSE" ? (
                      <div className="actions" style={{ marginTop: 14 }}>
                        <select
                          value={selectedUnits[request.id] || units[0]?.id || ""}
                          onChange={(event) =>
                            setSelectedUnits((current) => ({
                              ...current,
                              [request.id]: event.target.value,
                            }))
                          }
                        >
                          {units.map((unit) => (
                            <option key={unit.id} value={unit.id}>
                              {unit.name}
                            </option>
                          ))}
                        </select>
                        <button className="primary" type="button" onClick={() => assign(request.id)}>
                          Assign
                        </button>
                      </div>
                    ) : null}
                    {request.status === "ASSIGNED" && session.user.role !== "CHARGE_NURSE" ? (
                      <div style={{ marginTop: 14 }}>
                        <textarea
                          value={notes[request.id] || ""}
                          placeholder="Handoff note"
                          onChange={(event) =>
                            setNotes((current) => ({
                              ...current,
                              [request.id]: event.target.value,
                            }))
                          }
                        />
                        <button className="primary" type="button" onClick={() => handoff(request.id)}>
                          Record handoff
                        </button>
                      </div>
                    ) : null}
                    {request.handoffs.map((handoffItem) => (
                      <p className="handoff-note" key={handoffItem.id}>
                        {handoffItem.actorName}: {handoffItem.note}
                      </p>
                    ))}
                  </article>
                ))}
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
