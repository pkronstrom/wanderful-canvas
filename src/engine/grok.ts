import type { OAuthAuth } from "@earendil-works/pi-ai";

/**
 * The sign-in with a Grok or X subscription. xAI has no way to register an app. The apps that offer this, some of them with code from xAI,
 * share the client of Grok Build, and each says its own name as `referrer`. The engine would say "pi" there, so this step is ours.
 */
const CLIENT = "b1a00492-073a-47ea-816f-4c329264a828";
const NAME = "wanderful";

async function ask(path: string, fields: Record<string, string>, signal: AbortSignal) {
  const response = await fetch(`https://auth.x.ai/oauth2/${path}`, { method: "POST", headers: { accept: "application/json", "user-agent": "wanderful/0" }, body: new URLSearchParams({ client_id: CLIENT, ...fields }), signal, redirect: "error" });
  return { ok: response.ok, body: ((await response.json().catch(() => undefined)) ?? {}) as Record<string, unknown> };
}
const wait = (seconds: number, signal: AbortSignal) => new Promise<void>((done, stopped) => {
  signal.throwIfAborted();
  const stop = () => { clearTimeout(timer); stopped(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener("abort", stop); done(); }, seconds * 1000);
  signal.addEventListener("abort", stop, { once: true });
});

export const signInWithGrok: OAuthAuth["login"] = async ({ signal, notify }) => {
  const { ok, body: device } = await ask("device/code", { scope: "openid profile email offline_access grok-cli:access api:access", referrer: NAME }, signal);
  if (!ok || typeof device.device_code !== "string" || typeof device.user_code !== "string" || typeof device.verification_uri !== "string") throw new Error("xAI did not start the sign-in.");
  const whole = device.verification_uri_complete;
  notify({ type: "device_code", userCode: device.user_code, verificationUri: typeof whole === "string" && whole ? whole : device.verification_uri });
  let pause = Number(device.interval) > 0 ? Number(device.interval) : 5;
  const end = Date.now() + (Number(device.expires_in) || 900) * 1000;
  while (Date.now() < end) {
    await wait(pause, signal);
    const { ok, body } = await ask("token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: device.device_code }, signal);
    if (ok) {
      if (typeof body.access_token !== "string" || typeof body.refresh_token !== "string") throw new Error("xAI answered without a sign-in.");
      // Renewed five minutes early, as the engine does.
      return { type: "oauth", access: body.access_token, refresh: body.refresh_token, expires: Date.now() + ((Number(body.expires_in) || 3600) - 300) * 1000 };
    }
    if (body.error === "slow_down") pause += 5;
    else if (body.error !== "authorization_pending") throw new Error(body.error === "expired_token" ? "The code is too old. Start again." : "xAI refused the sign-in.");
  }
  throw new Error("The code is too old. Start again.");
};
