# KrishiSarthi Completion Progress Log

## Work Completed

### P0 — Authentication, Security & Database Integrity
- Audited and repaired `services/otpService.js`:
  - Replaced un-salted `sha256` with per-record 16-byte salt + HMAC-SHA256 (`OTP_SECRET` / `SESSION_SECRET`).
  - Kept strict `Buffer.from(..., 'hex')` length-checked `crypto.timingSafeEqual` comparison.
  - Fixed resend cooldown bug (now tracks `lastSentAt` with 30s default cooldown instead of comparing `expiryAt`).
  - Added atomic attempt reservation (`findOneAndUpdate` with `$inc: { attempts: 1 }`) and atomic single-use consumption (`findOneAndDelete` with `consumed: false`).
  - Added TTL index on `expiryAt` (5-minute expiry).
  - Implemented real OTP delivery adapter (`SMS_OTP_WEBHOOK_URL` + `SMS_OTP_API_KEY` or WhatsApp Cloud API `sendOtpMessage` / `WHATSAPP_OTP_TEMPLATE`) that fails closed (`503 OTP_PROVIDER_NOT_CONFIGURED`) when unconfigured and never prints or returns OTPs in API responses.
- Rewrote `routes/auth.js`:
  - Added `GET /api/auth/otp/status`, `POST /api/auth/otp/send`, `POST /api/auth/otp/verify`, and backward-compatible `POST /api/auth/otp`.
  - Applied `authOtpRateLimit` (`15` requests / 15 min window per IP).
  - Prevented role escalation on existing users during OTP login.
  - Removed broken/unmounted `/api/auth/firebase` expectations and kept `POST /api/auth/demo` strictly non-production (`NODE_ENV !== 'production'`).
- Updated `routes/config.js` to expose `otp` provider status, `integrations`, and `payments` (`online: false`) without leaking secrets.
- Updated `middleware/security.js` CSP (`script-src 'self'`, `connect-src 'self'`) and added `authOtpRateLimit`.
- Updated `models/User.js` and `utils/serializers.js` with `phoneVerified`, `phoneVerifiedAt`, `whatsappLinked`, `whatsappLinkedAt`.
- Updated frontend login (`public/index.html`, `public/js/authService.js`, `public/js/app.js`, `public/js/appUtils.js`) to call `/api/auth/otp/send` and `/api/auth/otp/verify`, enforce resend cooldown timer, and display honest OTP provider status.

### P1 & P2 — Real WhatsApp Cloud API & Bidirectional Marketplace Sync
- Extended `services/whatsappService.js` with `sendInteractiveButtons`, `sendInteractiveList`, `sendOtpMessage` (with `WHATSAPP_OTP_TEMPLATE` support), and `sendRouteStatusUpdate`.
- Created `models/WhatsAppLinkCode.js`, `models/WhatsAppSession.js`, and `models/WhatsAppMessageLog.js`.
- Added `POST /api/users/me/whatsapp-link` in `routes/users.js` and WhatsApp Link card in `public/js/pages/profile.js`.
- Implemented `services/whatsappMarketplace.js` sharing the exact same MongoDB models (`User`, `Listing`, `WholesaleLot`, `Demand`, `Order`, `LogisticsBatch`, `LogisticsParticipant`) and atomic inventory/capacity logic:
  - Secure account linking (`LINK <code>`).
  - Language selection (`LANG <code>` for all 9 languages).
  - Conversational step-by-step listing creation (`SELL`) + natural-language/AI draft with mandatory confirmation (`confirm_listing` / `CONFIRM`) before publishing.
  - Listing management (`MY LISTINGS`, `EDIT <ref> price|qty <val>`, `DELETE <ref>`).
  - Produce & wholesale search (`BUY <crop> [in <location>]`, `WHOLESALE [crop]`).
  - Atomic order placement (`ORDER <ref> <qty> [address]`) with seller interactive notification (`Confirm Order` / `Reject Order`).
  - Order tracking & status updates (`MY ORDERS`, `STATUS <orderId>`, `CONFIRM/REJECT/DISPATCH/TRANSIT/DELIVER <orderId>`).
  - Buyer demands (`DEMAND ...`, `DEMANDS`) and shared freight (`ROUTES ...`, `JOIN <batchId> <qty> <crop>`).
- Updated `routes/webhook.js` to handle `interactive` replies, `statuses` callbacks persisted to `WhatsAppMessageLog`, `X-Hub-Signature-256` validation, and `WhatsAppWebhookMessage` deduplication.

### P3 & P4 — Website Marketplace, Sync & Multilingual Fixes
- Wired `routes/orders.js` to trigger best-effort `sendOrderConfirmation` and `sendOrderStatusUpdate` over WhatsApp.
- Wired `routes/logistics.js` to notify joined participants in-app and over WhatsApp on route status updates, and prevented participant cancellation after departure.
- Fixed `routes/demands.js` concurrent acceptance race condition (`findOneAndUpdate` on `Open` demand + `Pending` response).
- Fixed `public/js/pages/orders.js` filter parameter (`orderType` instead of `direction`) and aligned status filter options with backend `Order` enum (`Order Placed`, `Confirmed`, `Dispatched`, `In Transit`, `Delivered`, `Cancelled`).
- Fixed `public/js/pages/logistics.js` status progression and filter options to match backend `LogisticsBatch` enum.
- Added missing order status translation keys in `public/js/i18n.js`.

## Current Status
- `npm run build` passes (398ms).
- `npm test` passes all **85/85** tests (`tests/*.test.js` and `frontend-tests/*.test.js`).
- Browser QA was started on `http://localhost:4175` and stopped when the user took over the browser tab; automated API/integration/frontend-unit coverage is complete.

## Remaining External Blockers
1. **Production SMS OTP Provider**: `.env` does not set `SMS_OTP_WEBHOOK_URL` (no free unauthenticated SMS gateway exists for Indian `+91` numbers; WhatsApp Cloud API is configured as the fallback OTP channel when `WHATSAPP_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` are valid).
2. **WhatsApp Webhook Signature Secret**: `.env` has `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and `WHATSAPP_VERIFY_TOKEN`, but `WHATSAPP_APP_SECRET` is not set in `.env` (required by `POST /webhook` to verify Meta `X-Hub-Signature-256` headers) and `WHATSAPP_OTP_TEMPLATE` is unset (required for business-initiated OTPs outside Meta's 24-hour customer service window).
3. **Live Mandi API**: `MANDI_API_URL` is unset, so `/api/mandi` serves clearly labeled sample data.
