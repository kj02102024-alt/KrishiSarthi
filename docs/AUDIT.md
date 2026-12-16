# KrishiSarthi Existing Codebase Audit

Date: 2026-12-15

## Scope and method

The existing repository was inspected before implementation changes. The audit covered `package.json`, `server.js`, `.env.example`, all models, routes, services and public JavaScript, the complete 2,904-line `index.html`, Git state, dependency integrity, JavaScript syntax, a running server, HTTP responses and the browser console/UI. No `.env` contents were read or copied.

## Existing architecture

- Frontend: one HTML document containing layout, styles and two large scripts; Tailwind CDN and Font Awesome; supplementary classic scripts for translation and speech output; an ES module for Firebase phone authentication.
- Data access: browser-side Firestore listeners for local and wholesale listings, plus MongoDB/Mongoose through Express for WhatsApp listings, orders and pooling.
- Backend: Node.js/Express ES modules. Routes are mounted mostly beneath `/api`; static files are served from the repository root.
- Database: MongoDB is the principal backend store. Existing schemas cover users, local listings, orders, logistics bookings and farmer pools. Freight batches and several UI datasets are only in memory.
- Integrations: Firebase phone-auth client and partially initialized Firebase Admin, Gemini REST service, WhatsApp Cloud API service/webhook, browser speech recognition/synthesis.
- Runtime: `npm start` / `node --watch server.js`; no test, lint or build scripts.

## Current working features

- Server starts and `/health` responds. During the baseline run MongoDB reported `connected`.
- All existing backend JavaScript passes `node --check`; installed dependencies resolve without `npm ls` errors.
- Login/onboarding UI, language selectors, role selection and Firebase OTP client code exist.
- Dashboard shell, local market, wholesale, demands, logistics, orders, mandi and profile views exist visually.
- Existing WhatsApp listing ingestion can create Mongo listings when configured.
- Existing order creation/list/status endpoints and frontend tracking UI exist, although their trust model and claims are unsafe.
- Existing speech synthesis helper is reusable and includes language selection and browser workarounds.
- The logo, agricultural visual identity, responsive cards, loading skeletons and toast mechanism are useful foundations.

## Broken features and root causes

1. Local and wholesale browser reads fail with Firebase `permission-denied`; both listeners were observed failing in the browser console. The UI consequently shows zero records. Firestore also conflicts with the required MongoDB-primary architecture.
2. Buyer-demand submission calls `handleDemandSubmit`, but no implementation exists. Demands are five hardcoded records and “Fulfill Requirement” only displays a success toast.
3. Listing deletion is absent. Editing is split between Mongo and Firestore based on client-controlled source/id heuristics.
4. Freight batches are hardcoded separately in frontend and backend. Creating a route mutates process memory, disappears on restart and is duplicated in browser state even if the API fails.
5. Joining freight always adds 10 quintals in the browser, reports success after network failure, ignores HTTP error statuses, permits duplicate participation and cannot reliably prevent overbooking. The backend updates only an in-memory value and has no capacity filter/atomic write.
6. The purchase UI pretends bank escrow exists. Order records and WhatsApp messages state that payment is reserved/secured/released although no payment provider exists.
7. Order and logistics frontend error paths report local success after failed requests. Backend order/listing/logistics/pooling writes trust client-provided identities and prices.
8. Mandi cards are hardcoded but labelled “Live” and “Real-time”; timestamps and an authentic source are absent.
9. Gemini uses the non-existent/unsuitable configured model identifier `gemini-3.6-flash`, then returns fabricated farming, listing or translation fallbacks on missing keys and API failures. This can present made-up information as a valid answer.
10. WhatsApp sending returns `true` when credentials are missing and calls that a simulation; API responses can consequently claim dispatch success.
11. The classic inline auth handlers are duplicated and contain invalid comparisons against `'123456'`; the later ES module happens to overwrite them. This is conflicting dead code, not a valid OTP fallback.
12. `changeLanguage` has two competing implementations. Static dictionaries cover only a subset of visible strings; dynamic content, errors, modals and statuses are inconsistently translated.
13. Voice recognition has no shared stop/listening state, permission-specific feedback or consistent failure handling. The speech-synthesis helper is more complete than recognition.
14. Dynamic API/database values are interpolated into `innerHTML` and inline event handlers without escaping, creating stored-XSS and broken-markup paths.

## Security issues

- No backend authentication middleware or verified session protects marketplace, order, logistics, pooling, AI or translation APIs.
- No role authorization or ownership checks exist. Any caller can edit/delete any listing, create orders for another phone, update any order status, or create pools/routes as another user.
- `GET /api/orders` without a phone returns every order; order detail endpoints disclose buyer/seller phone numbers without authorization.
- Public listing payloads expose phone numbers; nearby-farmer responses expose hardcoded personal phone numbers.
- `express.static('.')` exposes backend source, models, routes, documentation and other repository files. It should serve only an explicit public directory.
- Webhook verification has a predictable fallback token and incoming webhook payloads have no Meta signature verification.
- There is no rate limiting, security-header middleware, controlled CORS policy, centralized error handling or consistent validation.
- JSON body limit is 20 MB, increasing abuse risk. Raw Gemini/provider errors are returned to clients.
- Firebase Admin initializes Firestore despite MongoDB being the required primary database and does not provide token verification to routes.

## Database and API problems

- Local and wholesale data models are split across two databases with incompatible field names (`item/crop`, string quantities, ambiguous price semantics).
- `Listing.qty` and order quantities are strings; numeric quantities and units cannot be validated or atomically decremented.
- Order price is ambiguous between unit price and total; totals are not calculated server-side from a referenced listing.
- Order statuses do not match the requested workflow and there is no seller/buyer ObjectId ownership model.
- Logistics batches have no Mongoose model; participants are not unique records and booking quantities are strings.
- Farmer pools mix fake distance/rating/trade data with DB records and can silently succeed only in memory.
- Pagination and indexes for common search/filter combinations are incomplete. API response envelopes and errors are inconsistent.
- Equivalent routes are mounted at multiple aliases (`/api`, `/api/orders`, etc.), making routing difficult to reason about.

## UI/UX problems

- The existing UI is a useful visual prototype but lacks desktop sidebar navigation, dashboard demand/activity summaries, recent activity, detailed views and several required forms.
- Local listings have no search, location/price filters, sorting, description, unit, image, availability or details view.
- Wholesale lacks harvest/availability metadata and full CRUD. Demand lacks delivery date, notes, responses and transparent matching.
- Freight lacks complete route fields, route details, user-selected quantity, reliable participants and status history.
- Profile lacks settings/location editing, demands, purchases and logistics participation summaries.
- Modals lack consistent focus management, Escape handling and accessible dialog semantics. Several controls rely on inline handlers.
- Mobile uses a minimum-width tab bar rather than a purpose-built navigation pattern; auth content can exceed short viewports.
- Sample carriers, “verified” labels, live statuses, rates, savings and GPS defaults are presented as real without evidence.
- There is no production build pipeline; Tailwind’s development CDN emits a production warning in normal use.

## Recommended implementation strategy

1. Keep the Node/Express/Mongoose stack, existing Mongo data, WhatsApp/Gemini integration points, Firebase phone-auth mechanics, logo, visual identity and reusable speech output.
2. Make MongoDB the only application datastore. Add backward-compatible Mongoose fields rather than deleting existing records. Serve a dedicated public frontend only.
3. Add verified Firebase sessions and an explicitly labelled development-auth mode. Use secure signed HTTP-only cookies, backend role checks and ownership checks.
4. Introduce consistent models, validation, errors and pagination for local listings, wholesale lots, demands/responses, logistics/participants, orders and notifications. Use conditional atomic updates for inventory and freight capacity.
5. Preserve existing API paths as aliases where practical while adding the required resource groups. Remove success-on-network-failure behavior.
6. Replace fabricated integration fallbacks with explicit `configured: false` / `demo` states. Use real Gemini only when configured; provide deterministic, data-grounded application help without claiming it is AI when it is not.
7. Provide sample mandi data labelled as sample, with timestamps and an official source link; support a real source only when configured.
8. Refactor the monolithic browser code into ES modules while retaining the established design language. Add complete workflows, centralized translations, voice controls and accessible responsive UI.
9. Add automated API/data-integrity tests using an isolated test database, then exercise browser workflows at desktop and mobile sizes. Never run mutation tests against the existing Atlas data.

## Audit conclusion

The project is a promising UI prototype with reusable integration code, but it is not currently a trustworthy marketplace. The primary architectural correction is consolidation behind authenticated MongoDB-backed APIs. A wholesale visual rewrite is not required; a systematic frontend modularization is required because competing Firebase/Mongo flows, unsafe HTML interpolation and success-on-error handlers affect nearly every workflow.

## Parallel-review reconciliation

The independent backend and frontend reviews confirmed the findings above and added several implementation constraints that were verified against the same source paths:

- The orders router mounted at `/api` can intercept `/api/nearby` and `/api/pools` through its `GET /:id` alias before the pooling router. Resource-specific mounting and route-contract tests are required.
- Meta message-ID idempotency and durable processing are missing in addition to webhook HMAC verification. A persistent deduplication record/outbox is required for reliable webhook handling; immediate in-process work can be lost on restart.
- The legacy `123456` comparisons are broken duplicate handlers, not evidence that `123456` is accepted as an OTP. The later Firebase module normally overwrites those handlers. The modular implementation removes them rather than treating them as a bypass.
- Legacy GPS collection occurs automatically at startup, before a clear user action. The replacement requests coordinates only after the user presses the location control and labels them as browser-provided rather than verified addresses.
- Static/route-derived distances, ratings, trade counts, prices and savings must not be converted into apparently real values during migration. Only explicitly labelled seed fixtures may be used for demonstrations.
- Firebase web configuration must have one initialization path. Marketplace data listeners are removed entirely; Firebase remains only for phone authentication and backend ID-token verification.

These additions are incorporated into `docs/IMPLEMENTATION_CHECKLIST.md`; they do not change the primary repair strategy.
