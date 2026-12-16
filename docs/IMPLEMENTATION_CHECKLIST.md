# KrishiSarthi Prioritized Implementation Checklist

This checklist consolidates the verified audit findings. Items are marked complete only after focused tests and regression checks pass.

## Phase 1 — Database consolidation and data-model correction

- [ ] Make MongoDB/Mongoose the only marketplace datastore; remove all browser Firestore reads/writes and Firebase Admin Firestore initialization.
- [ ] Preserve legacy documents while adding numeric `quantity`, explicit `unit`, `unitPrice`, availability and owner references; provide a non-destructive migration script for legacy string quantities/prices.
- [ ] Standardize users, local listings, wholesale lots, demands/responses, orders, logistics batches, participants and notifications with timestamps, validation and indexes.
- [ ] Add consistent pagination, search/filter behavior and API response/error envelopes.
- [ ] Keep legacy read aliases where practical without introducing duplicate route logic.

## Phase 2 — Authentication, security and authorization

- [ ] Verify Firebase ID tokens with Firebase Admin when configured.
- [ ] Add an explicitly labelled development login only outside production; issue persistent, signed, HTTP-only sessions and implement logout/session restore.
- [ ] Enforce backend roles and ownership on every mutation and protected read; never trust client user IDs, roles, prices or seller IDs.
- [ ] Restrict public phone exposure and all order/profile/logistics records to authorized participants.
- [ ] Add security headers, restricted CORS, rate limits, bounded JSON bodies, request validation and centralized errors.
- [ ] Serve only `public/`; block backend source, docs, `.env` and repository metadata.
- [ ] Require webhook secrets and verify Meta `X-Hub-Signature-256` using the raw request body.
- [ ] Persist unique Meta message IDs for idempotency and use durable processing/outbox semantics for webhooks and notifications; acknowledge only validated events.
- [ ] Collect GPS coordinates only after explicit user action and identify them as browser-provided, not address verification.

## Phase 3 — Local market, wholesale and demands

- [ ] Local listing create/browse/details/edit/delete with role and ownership checks, image URL validation, availability and voice-assisted forms.
- [ ] Local search, crop/location/price filters, sorting and pagination.
- [ ] Wholesale create/browse/details/edit/delete with quintal quantities, rate per quintal, hub and harvest/availability metadata.
- [ ] Buyer-demand create/edit/delete, buyer ownership and role enforcement.
- [ ] Farmer supply responses with proposed quantity/rate; transparent crop/quantity/rate/location matching and response status handling.

## Phase 4 — Orders and purchase workflow

- [ ] Create orders from trusted listing/lot records with server-verified seller, availability, unit price and computed total.
- [ ] Atomically reserve/decrement available quantity; reject self-purchase, overselling and invalid quantities.
- [ ] Add unique IDs, buyer/seller references, delivery details, status history and legal status transitions.
- [ ] Restrict list/detail/status operations to buyer or seller with role-appropriate transitions and cancellation rules.
- [ ] Label the current flow `Demo order confirmation — no online payment collected`; remove escrow/payment-reserved claims everywhere.

## Phase 5 — Persistent logistics and atomic freight pooling

- [ ] Persistent route creation with origin, destination, vehicle/carrier/contact, capacity, cost, comparison cost when supplied, schedule and status.
- [ ] Browse/filter/details with computed pooled and remaining capacity and safe participant summaries.
- [ ] Join with user-selected crop/quantity using an atomic capacity condition and a unique batch/user participant constraint.
- [ ] Prevent duplicates, oversubscription, joins after dispatch/cancellation and invalid quantities.
- [ ] Participant booking status/history, owner cancellation with capacity restoration and route status history/cancellation rules.
- [ ] Remove fake carrier availability, live GPS language and unsupported savings; no success UI until the server confirms.

## Phase 6 — Gemini, translation, voice and WhatsApp

- [ ] Use a supported configurable Gemini model, honest missing-key/provider errors and no fabricated fallback responses.
- [ ] Build assistant context from actual listings, demands, routes, orders and sample/live-labelled mandi data; prevent invented current values.
- [ ] Keep a deterministic application-data helper when Gemini is unavailable and label it as non-AI help.
- [ ] Centralize nine-language translations for navigation, forms, cards, dialogs, statuses, validation and toasts with English fallback.
- [ ] Add shared speech-recognition state, interim transcripts, stop action, permission/error messages and text fallback; retain the working speech-output helper.
- [ ] Return WhatsApp `not_configured`, `accepted` or `failed` accurately; provider acceptance must not be described as delivery.

## Phase 7 — Frontend integration and UI/UX

- [ ] Preserve the agricultural identity, logo, card styling and useful UI patterns while splitting browser code into ES modules.
- [ ] Add desktop sidebar, mobile drawer/navigation and consistent responsive layouts without horizontal overflow.
- [ ] Complete dashboard counts from API data, recent orders/activities and quick actions.
- [ ] Complete all market, demand, logistics, order and profile workflows with safe DOM rendering (no untrusted HTML/inline handlers).
- [ ] Add accessible dialogs, focus trapping/restoration, Escape close, labels, keyboard navigation and confirmation dialogs.
- [ ] Add loading/empty/error/success states, non-blocking toasts, responsive forms and capacity/order visualizations.
- [ ] Clearly label demo/sample/unavailable data and integration configuration states.

## Phase 8 — Verification, documentation and deployment readiness

- [ ] Add isolated automated tests for auth, roles, ownership, marketplace CRUD, demand responses, orders, inventory, pooling races/capacity and integration failures.
- [ ] Run syntax checks, dependency checks and the full test suite; record real output.
- [ ] Exercise desktop and mobile browser workflows, console/network errors, language switching and voice fallback.
- [ ] Verify private files are unreachable and no secret appears in frontend responses.
- [ ] Update README, `.env.example`, API/feature docs, migration notes and test report.
- [ ] Update `docs/AUDIT.md` with resolved, partial and outstanding items plus exact startup commands.
- [ ] Run an independent final code review and resolve security/logic findings before reporting completion.
