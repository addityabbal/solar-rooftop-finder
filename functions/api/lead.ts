// POST /api/lead  { pin, name?, phone, monthly_bill_inr?, consent: true, turnstile_token }
// Saves an opt-in quote request. The consent text stored is exactly what the person agreed to.
import { type Env, PIN, checkOn, json, verifyHuman } from "../_shared";

export const CONSENT_TEXT =
  "I agree that my name, mobile number and monthly bill can be stored and shared with solar installers so they can call me about a quote for my roof.";

const open = (env: Env): boolean => checkOn(env) && env.LEADS_OPEN === "true";

export const onRequestGet: PagesFunction<Env> = async ({ env }) =>
  json({ enabled: open(env), siteKey: env.TURNSTILE_SITE_KEY ?? null, consentText: CONSENT_TEXT });

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!open(env)) return json({ error: "Quote requests are not open yet." }, 503);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "Invalid request." }, 400);

  const pin = String(body.pin ?? "");
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  const phone = String(body.phone ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const bill = body.monthly_bill_inr === undefined || body.monthly_bill_inr === "" ? null : Number(body.monthly_bill_inr);
  if (!PIN.test(pin)) return json({ error: "Enter a valid pincode." }, 400);
  if (!/^[6-9]\d{9}$/.test(phone)) return json({ error: "Enter a 10-digit Indian mobile number." }, 400);
  if (bill !== null && (!Number.isFinite(bill) || bill < 0 || bill > 10_000_000)) {
    return json({ error: "Enter your monthly bill in rupees, or leave it empty." }, 400);
  }
  if (body.consent !== true) return json({ error: "Please tick the consent box." }, 400);

  // Cloudflare Turnstile blocks bots.
  if (!(await verifyHuman(body.turnstile_token, request, env))) return json({ error: "Human check failed. Please try again." }, 403);

  await env.DB.prepare(
    "INSERT INTO leads(pin, name, phone, monthly_bill_inr, consent_text) VALUES(?, ?, ?, ?, ?)",
  )
    .bind(pin, name || null, phone, bill === null ? null : Math.round(bill), CONSENT_TEXT)
    .run();
  return json({ ok: true }, 201);
};
