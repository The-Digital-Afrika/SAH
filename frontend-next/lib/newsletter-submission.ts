import "server-only";
import { isIP } from "node:net";
import { newsletterLimiter, type NewsletterLimiter } from "./newsletter-rate-limit";

type Environment = Record<string, string | undefined>;
type Diagnostic = { event: "configuration" | "created" | "not_created" | "invalid_response" | "provider_auth" | "provider_limit" | "provider_rejected" | "provider_outage" | "timeout" | "network"; upstreamStatus?: number; providerCode?: string };
type Options = { fetchImpl?: typeof fetch; siteOrigin?: string; env?: Environment; limiter?: NewsletterLimiter; timeoutMs?: number; log?: (entry: Diagnostic) => void };
const unavailable = "Newsletter signup is temporarily unavailable. Please try again shortly.";
const received = "Thank you. Your newsletter request has been received.";
const invalid = "Please enter a valid email address and check your details.";

function reply(body: Record<string, unknown>, status = 200, retryAfter?: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } });
}

async function boundedText(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new RangeError("Body limit"); }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

export async function submitNewsletter(request: Request, {
  fetchImpl = fetch, siteOrigin, env = process.env, limiter = newsletterLimiter,
  timeoutMs = 10_000, log = entry => console.info("[newsletter]", entry),
}: Options = {}) {
  if (env.NEXT_PUBLIC_STAGING === "true") return reply({ error: "Submissions are disabled on staging." }, 403);
  const origin = request.headers.get("origin");
  const allowedOrigins = new Set([new URL(request.url).origin]);
  if (siteOrigin) {
    try { allowedOrigins.add(new URL(siteOrigin).origin); }
    catch { log({ event: "configuration" }); return reply({ error: unavailable }, 503); }
  }
  if (!origin || !allowedOrigins.has(origin) || request.headers.get("sec-fetch-site") === "cross-site")
    return reply({ error: "Please sign up from this website." }, 403);
  const forwarded = env.NEWSLETTER_TRUST_PROXY === "true" ? request.headers.get("x-real-ip") : null;
  const client = forwarded && isIP(forwarded) ? forwarded : null;
  const requestLimit = limiter.request(client);
  if (!requestLimit.allowed) return reply({ error: "Please wait a little before trying again." }, 429, requestLimit.retryAfter);
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") ?? "")) return reply({ error: "Invalid signup details." }, 415);
  if (Number(request.headers.get("content-length")) > 4096) return reply({ error: "Signup details are too long." }, 413);
  let values;
  try { values = JSON.parse(await boundedText(request.body, 4096)); }
  catch (error) { return reply({ error: error instanceof RangeError ? "Signup details are too long." : "Invalid signup details." }, error instanceof RangeError ? 413 : 400); }
  if (!values || typeof values !== "object" || Array.isArray(values)) return reply({ error: "Invalid signup details." }, 400);
  const { firstName = "", lastName = "", email, company = "" } = values;
  if (company || typeof firstName !== "string" || firstName.length > 100 || typeof lastName !== "string" || lastName.length > 100 ||
      /[\u0000-\u001f\u007f<>]/.test(firstName + lastName) || typeof email !== "string" || email.length > 254 ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.trim())) return reply({ error: invalid }, 400);
  const emailLimit = limiter.email(email);
  if (!emailLimit.allowed) return reply({ error: "Please wait a little before trying again." }, 429, emailLimit.retryAfter);
  const apiKey = env.MAILBLAZE_API_KEY?.trim();
  const listUid = env.MAILBLAZE_LIST_UID?.trim();
  if (!apiKey || apiKey.length > 4096 || /[\r\n]/.test(apiKey) || /^Bearer\s/i.test(apiKey) || !listUid || !/^[a-zA-Z0-9_-]{1,64}$/.test(listUid)) {
    log({ event: "configuration" });
    return reply({ error: unavailable }, 503);
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("Deadline")); }, timeoutMs);
  });
  try {
    const { response, result } = await Promise.race([
      (async () => {
        // Create only: no bulk, lookup, PUT, status flags, list-setting changes,
        // automatic retries or attempts to reactivate existing subscribers.
        const response = await fetchImpl(`https://control.mailblaze.com/api/lists/${encodeURIComponent(listUid)}/subscribers`, {
          method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
          headers: { Authorization: apiKey, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({ EMAIL: email.trim(), FNAME: firstName.trim(), LNAME: lastName.trim(), NAME: firstName.trim() }),
        });
        let result: Record<string, unknown> = {};
        try {
          if (!/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
            await response.body?.cancel();
            return { response, result };
          }
          const parsed = JSON.parse(await boundedText(response.body, 16_384));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) result = parsed;
        } catch { /* Unexpected provider bodies never count as creation. */ }
        return { response, result };
      })(), deadline,
    ]);
    if (timedOut) throw new Error("Deadline");
    const code = typeof result.code === "string" && /^\d{3}\.\d{3}$/.test(result.code) ? result.code : undefined;
    const diagnostic = { upstreamStatus: response.status, ...(code ? { providerCode: code } : {}) };
    if (response.status === 201 && result.status === "success" && ["000.000", "000.001"].includes(code ?? "")) {
      log({ event: "created", ...diagnostic });
      return reply({ submitted: true, message: received });
    }
    if (response.status === 409 || (response.status === 422 && ["140.006", "140.009", "140.015"].includes(code ?? ""))) {
      // Acknowledge the request, not membership. Match the creation response
      // so existing, unsubscribed or blacklisted status is not exposed.
      log({ event: "not_created", ...diagnostic });
      return reply({ submitted: true, message: received });
    }
    if ([401, 403].includes(response.status) || code === "100.006") {
      log({ event: "provider_auth", ...diagnostic });
      return reply({ error: unavailable }, 503);
    }
    if (response.status === 429) {
      log({ event: "provider_limit", ...diagnostic });
      const retry = Number(response.headers.get("retry-after"));
      return reply({ error: "Please wait a little before trying again." }, 429, Number.isFinite(retry) && retry > 0 ? Math.min(3600, Math.ceil(retry)) : 60);
    }
    if (response.status === 422 && ["140.004", "140.005", "140.012"].includes(code ?? "")) {
      log({ event: "provider_rejected", ...diagnostic });
      return reply({ error: invalid }, 400);
    }
    log({ event: response.status >= 500 ? "provider_outage" : "invalid_response", ...diagnostic });
    return reply({ error: unavailable }, response.status >= 500 ? 503 : 502);
  } catch {
    log({ event: timedOut ? "timeout" : "network" });
    return reply({ error: unavailable }, timedOut ? 504 : 503);
  } finally { clearTimeout(timer); }
}
