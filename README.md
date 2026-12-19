# KrishiSarthi - Enterprise Agricultural Marketplace

## Project Status

This is a **working enterprise agricultural marketplace** with the following status:

### ✅ Implemented Application Features

- **Authentication (`routes/auth.js`, `services/otpService.js`)**:
  - Phone-based OTP verification for Indian mobile numbers (6-digit `crypto.randomInt`, per-record salted HMAC-SHA256 hash, 5-minute TTL, max 3 attempts, 30s resend cooldown, single-use consumption, rate limiting).
  - `GET /api/auth/otp/status` - Check OTP delivery provider status
  - `POST /api/auth/otp/send` - Request OTP via configured SMS webhook or WhatsApp Cloud API
  - `POST /api/auth/otp/verify` - Verify OTP and establish HTTP-only HMAC session cookie
  - `POST /api/auth/demo` - Development-only demo login (returns `404` when `NODE_ENV=production`)
  - `GET /api/auth/session` - Restore current session
  - `POST /api/auth/logout` - Clear session cookie
  - `GET /api/users/me` - User profile
  - `PATCH /api/users/me` - Update profile
  - `GET /api/dashboard` - Role-specific dashboard with summaries
  - `GET /api/listings` - Local marketplace with filters and pagination
  - `GET /api/wholesale` - Wholesale lots with crop/hub filtering
  - `GET /api/demands` - Buyer demands (Open status by default)
  - `POST /api/demands` - Create buyer demand
  - `PATCH /api/demands/:id` - Update demand status
  - `DELETE /api/demands/:id` - Delete demand
  - `GET /api/demands/:id/responses` - View responses
  - `PATCH /api/demands/:id/responses/:responseId` - Accept/reject/withdraw response
  - `GET /api/orders` - Order history with buyer/seller filtering
  - `POST /api/orders` - Place order (with inventory reservation)
  - `PATCH /api/orders/:id` - Update order status
  - `PATCH /api/orders/:id/status` - Status transition only
  - `DELETE /api/orders/:id` - Cancel order with inventory restoration
  - `GET /api/logistics/batches` - Logistics route discovery
  - `POST /api/logistics/batches` - Create freight route
  - `POST /api/logistics/batches/:id/join` - Join freight pool
  - `DELETE /api/logistics/participants/:id` - Cancel participation
  - `GET /api/mandi` - Mandi rates (sample data when no API configured)
  - `GET /api/config/public` - System configuration status

- **WhatsApp Webhook Infrastructure**:
  - `GET /webhook` - Verification with `hub.mode`/`hub.verify_token`/`hub.challenge`
  - `POST /webhook` - Meta `X-Hub-Signature-256` verified incoming message & status callback handling
  - Full marketplace workflows (`services/whatsappMarketplace.js`): `LINK <code>`, `LANG <code>`, `SELL` (conversational + AI draft with confirmation), `MY LISTINGS`, `EDIT`, `DELETE`, `BUY`, `WHOLESALE`, `ORDER`, `MY ORDERS`, `STATUS`, `CONFIRM/REJECT/DISPATCH/TRANSIT/DELIVER`, `DEMAND`, `DEMANDS`, `ROUTES`, `JOIN`
  - Interactive buttons/lists (`sendInteractiveButtons`, `sendInteractiveList`) and delivery status logging (`WhatsAppMessageLog`)
  - Audio note transcription via Gemini (when `GEMINI_API_KEY` is configured)

- **Security Middleware**:
  - Content Security Policy (CSP), X-Content-Type-Options, X-Frame-Options
  - Configured CORS (origin whitelisting, OPTIONS preflight)
  - Rate limiting (AI paths: 20/min, regular API: 120/min)
  - Body sanitization (removes $, ., __proto__, constructor, prototype)
  - Database availability check middleware
  - Ownership resource verification utilities

- **Database Models** (single authoritative MongoDB):
  - User (phone, role, source, location, language, avatarUrl)
  - Listing (item, qty, price, location, availability, farmerId)
  - Order (orderId, buyer, seller, listing, status, timeline, paymentLabel)
  - Demand (buyer, crop, quantity, unit, targetRate, location, status)
  - WholesaleLot (crop, description, quantity, unitPrice, price, location, hub)
  - LogisticsBatch (origin, destination, route, capacity, pooledQuantity)
  - LogisticsParticipant (bookingId, batch, user, crop, quantity, status)
  - Notification (user, type, title, message, link, read, readAt)
  - DemandResponse (demand, farmer, quantity, proposedRate, notes, status)
  - MandiRate (crop, rate, source - sample data when no provider)

- **Core Services**:
  - OTP service (generate, hash, verify, persistent MongoDB store, cooldown)
  - WhatsApp service (sendTextMessage, isWhatsAppConfigured, config status)
  - Gemini AI service (chatWithAssistant, extractListingFromText, isConfigured)
  - Session management ( JWT-based, 7-day TTL, httpOnly cookie)
  - Audio transcription (pending Gemini config)
  - Mandi rate management (optional API provider)

### ⚠️ Features Awaiting External Credentials

- **WhatsApp Business Messaging**: 
  - Outgoing messages require `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` 
  - Meta Cloud API integration (free eligibility varies by account type)
  - Incoming webhook processing works without credentials (stores to DB, AI replies)
  - Outgoing `sendTextMessage` returns `"not configured"` if credentials missing
  - To enable: Configure Meta Developer Portal, obtain access token and phone number ID

- **Gemini AI Assistant**:
  - `GEMINI_API_KEY` and `GEMINI_MODEL` environment variables
  - AI listing extraction, agricultural queries, natural-language understanding
  - Without configuration, messages fall back to deterministic responses
  - To enable: Obtain Gemini API key from Google AI Studio

- **Mandi API Provider**:
  - `MANDI_API_URL` and `MANDI_API_KEY` for real mandi price data
  - Without configuration, sample/user-entered rates displayed
  - To configure: Obtain official mandi price API access

- **Session Secret**:
  - `SESSION_SECRET` must be at least 32 characters in production
  - Generated randomly for deployment

### 🔧 Configuration Required for Full Operation

Edit `.env` with your values:

```env
# Required
MONGODB_URI=mongodb+srv://USERNAME:***@CLUSTERmongodb.net/krishisarthi
MONGODB_DB_NAME=krishisarthi
SESSION_SECRET=generate_a_32_plus_character_secret

# Development
NODE_ENV=development
PORT=3000
APP_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
ALLOW_DEMO_AUTH=true

# OTP (MongoDB-backed, persistent)
OTP_SECRET=generate_a_32_plus_character_secret
OTP_EXPIRY_MINUTES=5
OTP_MAX_ATTEMPTS=3
OTP_RESEND_COOLDOWN_SECONDS=30
SMS_OTP_WEBHOOK_URL=
SMS_OTP_API_KEY=

# Gemini AI (backend only)
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash

# WhatsApp Business Cloud API (Meta) - Optional
# Create at https://developers.facebook.com/products/whatsapp/
WHATSAPP_TOKEN=your_whatsapp_cloud_api_access_token
WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id
WHATSAPP_VERIFY_TOKEN=your_random_webhook_verification_token
WHATSAPP_APP_SECRET=your_meta_app_secret_for_signature_validation
WHATSAPP_API_VERSION=v20.0
WHATSAPP_OTP_TEMPLATE=
WHATSAPP_OTP_TEMPLATE_LANG=en_US

# Optional mandi provider
MANDI_API_URL=
MANDI_API_KEY=

# Rate limiting defaults (usually no need to change)
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=120
AI_RATE_LIMIT_MAX=20
```

### 🚫 Known Limitations

- No real WhatsApp message sending without Meta API credentials
- No real payment processing (demo/cash-on-delivery workflow only)
- No live mandi price API without provider configuration
- Gemini AI features unavailable without API key
- Demo authentication mode for development only (not for production)

### � development

- Run: `npm start` (requires MongoDB)
- Test OTP flow: `POST /api/auth/otp` with phone, then verify with OTP
- Test demo auth: `POST /api/auth/demo` with name/phone/role/language
- Whats webhook test: Configure Meta webhook URL to `http://localhost:3000/webhook` with verify token
- All API responses include `{ success, error?, code?, configured? }` structure

### Project Structure

```
/routes/      - 16 route modules (auth, webhook, orders, demands, logistics, list, mandi, users, config, dashboard, chat, translate, pooling, wholesale, localMarket)
/services/    - OTP service, WhatsApp service, Gemini AI
/middleware/  - Security, database, auth
/utils/       - HTTP helpers, serializers, orders, pagination
/models/      - User, Listing, Order, Demand, WholesaleLot, LogisticsBatch, LogisticsParticipant, Notification, DemandResponse
/app.js       - Express app creation with middleware registration
/server.js    - Server startup with MongoDB connection
/.env.example - Configuration template (no real credentials)
```

### API Response Format

All API responses follow a consistent format:
```json
{
  "success": true,     // true if operation succeeded
  "error?: string,     // Error message if failed
  "code?: string,      // Error code (VALIDATION_ERROR, NOT_FOUND, etc.)
  "configured?: boolean// true if optional feature is configured
}
```

### WhatsApp Integration Notes

- **Incoming messages**: Processed through webhook, extracted for listing intent or AI queries, persisted to MongoDB, replies sent via `sendTextMessage`
- **Outgoing messages**: `sendTextMessage()` function - works only when WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID are set
- **Account linking**: `findOrCreateFarmer()` links WhatsApp ID to user phone number
- **No fake data**: The system honestly returns `"not configured"` when WhatsApp credentials are absent
- **Meta signature verification**: Required for production webhook acceptance (`WHATSAPP_APP_SECRET`)

### API Testing

All routes can be tested with `curl` or Postman. Example flows:

1. **OTP auth**: `POST /api/auth/demo {name, phone, role, language}` → gets session
2. **Create listing**: `POST /api/auth/otp {phone}` → send OTP → verify OTP → create listing
3. **Buyer demand**: `POST /api/demands {crop, quantity, unit, location}` (requires auth)
4. **Place order**: `POST /api/orders {listingId, deliveryAddress, orderType}` (requires auth, reserves inventory)
5. **WhatsApp simulator**: See `services/otpService.js` and `routes/webhook.js` for the message processing flow

### Migration from Firebase

If you previously used Firebase authentication:

1. Remove any Firebase SDK references from frontend
2. Ensure all authentication now uses `POST /api/auth/otp` flow
3. Remove FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY from `.env`
4. OTP verification now uses persistent MongoDB store instead of Firebase Auth
5. Demo mode uses phone-based OTP instead of Firebase custom tokens

### Contact and Support

For questions about configuring the WhatsApp Business API, mandi provider, or Gemini AI, refer to the respective provider documentation or consult with the project owner.

---

*KrishiSarthi - Connecting farmers, buyers, and wholesale traders through a secure, full-stack agricultural marketplace.*
