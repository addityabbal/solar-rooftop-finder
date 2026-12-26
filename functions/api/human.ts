// POST /api/human  { token }  -> confirms a Turnstile pass and remembers it in a 30-minute cookie.
// Nothing about the visitor is stored, and the pincode is not part of the check.
import { type Env, checkOn, json, passCookie, verifyHuman } from "../_shared";

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!checkOn(env)) return json({ ok: true });
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  let human = false;
  try {
    human = await verifyHuman(body?.token, request, env);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
  if (!human) return json({ error: "human_check" }, 403);
  return json({ ok: true }, 200, { "Set-Cookie": await passCookie(env) });
};
