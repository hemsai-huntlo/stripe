const DEFAULT_BASE = "https://api.metronome.com";

export function metronomeBaseUrl(): string {
  return process.env.METRONOME_BASE_URL ?? DEFAULT_BASE;
}

/**
 * Fetch wrapper for Metronome API.
 * Metronome sandbox accepts the Stripe sandbox secret key as Bearer token.
 */
export async function metronomeFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const base = metronomeBaseUrl().replace(/\/$/, "");
  const url = path.startsWith("http") ? path : `${base}${path.startsWith("/") ? "" : "/"}${path}`;
  const headers = new Headers(init.headers);
  if (!headers.has("Authorization")) {
    const key = process.env.STRIPE_SECRET_KEY ?? "";
    headers.set("Authorization", `Bearer ${key}`);
  }
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(url, { ...init, headers });
}
