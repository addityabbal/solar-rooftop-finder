// Shared helpers for the Pages Functions. Files starting with "_" are not routes.

export interface Env {
  RESULTS: KVNamespace;
  DB: D1Database;
  /** owner/name of the GitHub repo whose build-pincode workflow builds new pincodes. */
  GH_REPO?: string;
  /** Fine-grained token: this repo only, "Actions: write". Set with `wrangler pages secret put GH_TOKEN`. */
  GH_TOKEN?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** "true" opens the quote form. Kept apart from the Turnstile keys, which also guard the search. */
  LEADS_OPEN?: string;
  DAILY_BUILD_CAP?: string;
}

export const PIN = /^[1-9][0-9]{5}$/;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

// ------------------------------------------------------------------ human check (Cloudflare Turnstile)
// A visitor passes once, then a signed cookie remembers it for 30 minutes. The check is on only when
// both Turnstile keys are set, so the site keeps working before they are.

const COOKIE = "solar_human";
const PASS_SECONDS = 30 * 60;

export const checkOn = (env: Env): boolean => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);

/** The key comes from the Turnstile secret, so there is no second secret to set up. */
async function sign(text: string, env: Env): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(`${COOKIE}:${env.TURNSTILE_SECRET_KEY}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function passCookie(env: Env): Promise<string> {
  const until = Math.floor(Date.now() / 1000) + PASS_SECONDS;
  return `${COOKIE}=${until}.${await sign(String(until), env)}; Max-Age=${PASS_SECONDS}; Path=/api; HttpOnly; Secure; SameSite=Strict`;
}

export async function hasPassed(request: Request, env: Env): Promise<boolean> {
  const value = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`).exec(request.headers.get("Cookie") ?? "");
  if (!value || Number(value[1]) < Date.now() / 1000) return false;
  const expected = await sign(value[1], env);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ value[2].charCodeAt(i);
  return diff === 0;
}

/** Asks Cloudflare whether a token is real, unused and was issued on this site. */
export async function verifyHuman(token: unknown, request: Request, env: Env): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 2048 || !env.TURNSTILE_SECRET_KEY) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.append("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  if (!res.ok) return false;
  const data = (await res.json()) as { success?: boolean; hostname?: string };
  // Cloudflare's public test secrets report a placeholder hostname.
  const testKey = /^[123]x0000/.test(env.TURNSTILE_SECRET_KEY);
  return data.success === true && (testKey || data.hostname === new URL(request.url).hostname);
}
