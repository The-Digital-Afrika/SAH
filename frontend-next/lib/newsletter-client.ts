export const SIGNUP_COMPLETE_KEY = "home-school:mailblaze-signup-complete";
const unavailable = "Your signup could not be sent. Please try again.";
class SignupError extends Error {}

export async function subscribeToNewsletter(values: { firstName: string; lastName?: string; email: string; company?: string }) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch("/api/newsletter", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values), signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.submitted !== true) throw new SignupError(typeof result?.error === "string" ? result.error : unavailable);
    try { window.localStorage.setItem(SIGNUP_COMPLETE_KEY, "true"); } catch { /* Storage is optional. */ }
    return typeof result.message === "string" ? result.message : "Your newsletter request has been received.";
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Signup took too long. Please try again shortly.");
    throw error instanceof SignupError ? error : new Error(unavailable);
  } finally { window.clearTimeout(timeout); }
}
