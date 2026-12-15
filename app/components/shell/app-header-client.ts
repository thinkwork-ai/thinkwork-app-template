/**
 * Client for ThinkWork Studio's `/api/app-header` endpoints.
 * Cross-origin apps authenticate with `Authorization: Bearer <idToken>` and `credentials: "omit"`.
 */
import type { HeaderData } from "./app-header-model";

export class HeaderClientError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "HeaderClientError";
    this.status = status;
  }
}

export interface HeaderClient {
  load(input: { page: string; current?: string | null }): Promise<HeaderData>;
  savePins(pins: readonly string[]): Promise<string[]>;
  recordVisit(ref: string): Promise<void>;
}

export interface HeaderClientOptions {
  base: string;
  token?: string;
  fetch?: typeof fetch;
}

export function createHeaderClient(options: HeaderClientOptions): HeaderClient {
  const base = options.base.replace(/\/+$/, "");
  const send = options.fetch ?? ((...args) => fetch(...args));

  async function call<T>(
    path: string,
    init: { method: string; body?: unknown; keepalive?: boolean },
  ): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    let response: Response;
    try {
      response = await send(`${base}${path}`, {
        method: init.method,
        headers,
        credentials: options.token ? "omit" : "same-origin",
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        keepalive: init.keepalive,
      });
    } catch {
      throw new HeaderClientError(0, "Studio could not be reached.");
    }
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    if (!response.ok) {
      const message =
        typeof body?.error === "string" ? body.error : "Studio refused this.";
      throw new HeaderClientError(response.status, message);
    }
    return body as T;
  }

  return {
    load({ page, current }) {
      const query = new URLSearchParams({ page });
      if (current) query.set("current", current);
      return call<HeaderData>(`/api/app-header?${query}`, { method: "GET" });
    },
    async savePins(pins) {
      const saved = await call<{ pins: string[] }>("/api/app-header/pins", {
        method: "PUT",
        body: { pins },
      });
      return saved.pins;
    },
    async recordVisit(ref) {
      await call("/api/app-header/visits", {
        method: "POST",
        body: { ref },
        keepalive: true,
      });
    },
  };
}

/** No-op client used when Studio is offline or unconfigured in local development. */
export function createOfflineHeaderClient(): HeaderClient {
  return {
    async load() {
      throw new HeaderClientError(0, "Studio header offline.");
    },
    async savePins(pins) {
      return [...pins];
    },
    async recordVisit() {
      return undefined;
    },
  };
}
