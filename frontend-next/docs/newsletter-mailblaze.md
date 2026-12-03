# Direct newsletter integration

All newsletter forms, the subscribe page and the popup use `POST /api/newsletter`. The server posts directly to `https://control.mailblaze.com/api/lists/{LIST_UID}/subscribers`. There is no WordPress form, HTML scraping, CMS request or plugin dependency in this path. The comment form uses it only after a successful comment and explicit newsletter consent; failed signup never reposts the comment. The existing form layouts, popup timing and storage key remain unchanged.

## Server configuration

Configure these privately in the server environment. Examples contain placeholders only; they are not working credentials:

```text
MAILBLAZE_API_KEY=<RAW_MAIL_BLAZE_API_KEY>
MAILBLAZE_LIST_UID=<EXISTING_APPROVED_LIST_UID>
```

Use the existing approved list, not a new list. No default list is hardcoded: missing/invalid configuration fails closed. Do not add a Bearer prefix, use `NEXT_PUBLIC_` names for credentials, put keys in browser code, or commit environment files. The server module uses the `server-only` boundary. `.env*` files are ignored by the frontend repository rules. No credentials were installed or real subscriber requests made during implementation.

The request uses the raw API key in `Authorization`, URL-encoded form data, and only `EMAIL`, `FNAME`, `LNAME` and `NAME`. `NAME` is the first name for campaign compatibility. List selection and status flags from browser input are ignored. The integration never calls bulk/upsert, update, unsubscribe, blacklist management, list-setting or status-change endpoints. There are no automatic retries. Existing subscriber conflicts and blacklisted addresses are not modified or reactivated. The list's existing single opt-in settings are preserved; no confirmation email is promised or requested.

## Responses and privacy

Creation is verified only for HTTP 201 plus the provider's success envelope and documented success code (`000.001` or `000.000`). Generic HTTP 200, malformed JSON, redirects and provider errors are not proof of creation. Creation, duplicate conflicts (`140.006`/`140.015`) and blacklist rejection (`140.009`) return the same neutral acknowledgement: “Thank you. Your newsletter request has been received.” `submitted: true` means the request has been handled, not that an existing address has been subscribed. No subscriber identifiers or membership/status information are returned. This acknowledgement also prevents the popup repeatedly asking an address which must not be reactivated.

Authentication/configuration failures, provider limits, invalid input, outages and network failures return safe generic errors. Local and provider throttling return HTTP 429 and a bounded `Retry-After`. The provider deadline is 10 seconds including response reading; the browser aborts after 15 seconds. Form and popup `finally` blocks reset loading states. API responses use `private, no-store`; provider fetches are uncached and do not follow redirects. Server diagnostics contain only a static event, HTTP status and a validated numeric provider code. Do not add request bodies, provider messages, exception objects, keys, names, email addresses, raw IP addresses or subscriber identifiers to logs.

## Abuse controls and deployment limits

- Same-origin/configured-origin validation, required Origin, and cross-site fetch rejection.
- Existing hidden company honeypot plus email/name validation and a 4 KiB streamed request limit. Provider JSON is capped at 16 KiB.
- A process-local global budget of 60 requests/minute, per-address budget of 3 attempts/hour, and trusted-client budget of 5 requests/10 minutes. Without a trusted client identity, a shared conservative budget of 20 requests/10 minutes applies instead.
- Rate-limit keys are salted HMACs held only in a bounded, expiring in-memory map; raw addresses/IPs are not retained in that map or logged. Restarting a worker resets its limits. Multiple workers have independent budgets: this is not a distributed limiter or a complete bot/DDoS defence.

Forwarded identity headers are ignored by default. Only set the optional server variable `NEWSLETTER_TRUST_PROXY` to true after confirming that ingress overwrites `X-Real-IP` with the real peer address and the app cannot be reached directly by untrusted clients. The app does not trust arbitrary `X-Forwarded-For` chains. This task makes no proxy/VPS changes. Shared rate limiting and additional edge challenges require a separate deployment review if traffic or worker count demands them. Keep `NEXT_PUBLIC_STAGING=true` on staging: both the public route and server helper reject staging submissions even when credentials are present.

## Validation

Tests mock every subscription request. They cover the create-only request/field mapping, privacy-equivalent duplicate/unsubscribed/blacklist responses, staging, origin/honeypot/body validation, missing configuration, quotas, provider errors, timeouts, safe logs, client abort/cleanup and form retry behaviour. Run:

```text
node --test tests/*.test.mjs
npx tsc --noEmit
npm run lint
npm run build
```

Builds do not create subscribers or require Mail Blaze credentials. Existing CMS restrictions can still block the unrelated content-search prebuild. Before an eventual deployment, the owner must privately supply the API key and existing list UID and verify key permissions and campaign field availability. A real provider acceptance check or account-setting inspection was deliberately not performed; it needs separate explicit authorization. Do not create subscribers or send emails as part of local validation.

Provider reference: [Mail Blaze API documentation](https://www.mailblaze.com/support/articles/api-documentation) and its public [API explorer](https://control.mailblaze.com/api/docs). The explorer's single-create operation supplies no detailed response schema beyond HTTP codes; success-envelope validation follows the documented envelope/return-code conventions. Mocked success is not a claim of live account verification.

Local validation: all 99 automated tests passed, including 18 newsletter server/client cases; TypeScript and ESLint on changed files passed. Full-project ESLint still reports seven pre-existing errors and one warning in unrelated files. Standard prebuild fails at the existing CMS content search sync with HTTP 401. Direct Next.js production compilation passed with the saved search snapshot, generating all 29 pages without Mail Blaze calls. The generated browser JavaScript contained neither Mail Blaze credential variable names nor the provider create-endpoint string. The three existing local commits and all form/popup markup were preserved. Nothing was committed, pushed, deployed, or changed in Mail Blaze or on the VPS.
