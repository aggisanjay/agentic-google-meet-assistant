import {
  getSessionToken,
  isSessionTokenExpired,
  refresh,
} from "@descope/nextjs-sdk/client";
import { sessionRequests } from "./session";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export const withSession = sessionRequests({
  getSessionToken,
  isSessionTokenExpired,
  refresh,
});

export async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {},
): Promise<T> {
  const send = (bearer?: string) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const body =
      typeof options.body === "function" ? options.body() : options.body;
    return fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  const res = options.token
    ? await withSession(options.token, send)
    : await send();
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Request failed");
  return data;
}
