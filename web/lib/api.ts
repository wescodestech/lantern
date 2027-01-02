const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

export type Session = {
  token: string;
  user: { username: string; role: string; displayName: string };
};

function errorMessage(body: string, status: number) {
  try {
    const { message } = JSON.parse(body) as { message?: string | string[] };
    if (message) return Array.isArray(message) ? message.join(", ") : message;
  } catch {
    // Not JSON: fall through to the raw body.
  }
  return body || `Request failed (${status})`;
}

export async function api<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    throw new Error(errorMessage(await response.text(), response.status));
  }
  return response.json() as Promise<T>;
}
