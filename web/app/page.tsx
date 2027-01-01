"use client";

import { FormEvent, useEffect, useState } from "react";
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

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [username, setUsername] = useState("charge");
  const [password, setPassword] = useState("lantern");
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("Patient received by CT. Transport clear.");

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

  async function assign(requestId: string, unitId: string) {
    if (!session) return;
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
      { method: "POST", body: JSON.stringify({ note }) },
      session.token,
    );
    await refresh(session.token);
  }

  if (!session) {
    return (
      <main>
        <h1>Lantern After Hours</h1>
        <p className="muted">Sign in to the night board. Demo password: lantern</p>
        <form onSubmit={login}>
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
          <button type="submit">Sign in</button>
        </form>
        {error ? <p>{error}</p> : null}
      </main>
    );
  }

  return (
    <main>
      <div className="row">
        <div>
          <h1>Night board</h1>
          <p className="muted">
            {session.user.displayName} · {session.user.role}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            window.localStorage.removeItem("lantern-session");
            setSession(null);
          }}
        >
          Sign out
        </button>
      </div>

      {session.user.role !== "TRANSPORT_LEAD" ? (
        <form className="card" onSubmit={createRequest}>
          <h2>Open a transport request</h2>
          <input name="patientRef" placeholder="Patient ref" required />
          <input name="origin" placeholder="Origin" required />
          <input name="destination" placeholder="Destination" required />
          <select name="severity" defaultValue="urgent">
            <option value="routine">routine</option>
            <option value="urgent">urgent</option>
            <option value="stat">stat</option>
          </select>
          <button type="submit">Create request</button>
          {error ? <p>{error}</p> : null}
        </form>
      ) : null}

      {requests.map((request) => (
        <article className="card" key={request.id}>
          <div className="row">
            <strong>
              {request.patientRef} · {request.origin} → {request.destination}
            </strong>
            <span>{request.status}</span>
          </div>
          <p className="muted">
            {request.kind} · {request.severity}
          </p>
          {request.status === "OPEN" && session.user.role !== "CHARGE_NURSE" ? (
            <div>
              <select
                defaultValue={units[0]?.id}
                onChange={(event) => assign(request.id, event.target.value)}
              >
                {units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => assign(request.id, units[0]?.id)}>
                Assign first available unit
              </button>
            </div>
          ) : null}
          {request.status === "ASSIGNED" && session.user.role !== "CHARGE_NURSE" ? (
            <div>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
              <button type="button" onClick={() => handoff(request.id)}>
                Record handoff
              </button>
            </div>
          ) : null}
          {request.handoffs.map((handoffItem) => (
            <p key={handoffItem.id}>
              Handoff by {handoffItem.actorName}: {handoffItem.note}
            </p>
          ))}
        </article>
      ))}
    </main>
  );
}
