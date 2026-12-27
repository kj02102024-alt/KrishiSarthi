# KrishiSarthi — Render Presentation Deployment

## Deployment Summary

| Item | Value |
|------|-------|
| Git branch | `presentation-deploy` |
| Deployment commit | `ae5a4d7` (local, not yet pushed) |
| Render service | **New separate service** — do NOT modify existing `krishi-sarthi` production service |
| Database | **Separate presentation MongoDB** — do NOT use production database |
| NODE_ENV | `production` |
| PRESENTATION_MODE | `true` (presentation service only) |
| Production service | `krishi-sarthi` — `PRESENTATION_MODE=false`, unchanged |

---

## Phase 1 — Pre-Deployment Inspection (Complete)

### Git Status
- Branch: `main` (unchanged, production-safe)
- Local commit on `main`: `0ef0ea4` (up to date with `origin/main`)
- Uncommitted changes on `main`: None (all changes moved to `presentation-deploy` branch)
- New branch: `presentation-deploy` at commit `ae5a4d7`

### Render Configuration
- Existing service: `krishi-sarthi` (free plan, Node runtime)
- Existing URL: `https://krishisarthi-xb2y.onrender.com`
- Existing `render.yaml`: Has `PRESENTATION_MODE=false` — **not modified**
- Build command: `npm install --include=dev && npm run build`
- Start command: `node server.js`
- Health check: `/health`

### Environment Variables (Names Only — Values Never Printed)
Required on the presentation service:
- `NODE_ENV=production`
- `TRUST_PROXY=true`
- `SESSION_SECRET` (Render generates automatically)
- `OTP_SECRET` (Render generates automatically)
- `MONGODB_URI` (separate presentation database — **not production**)
- `SMS_OTP_WEBHOOK_URL` (unset for presentation)
- `SMS_OTP_API_KEY` (unset for presentation)
- `WHATSAPP_TOKEN` (unset — WhatsApp not live)
- `WHATSAPP_PHONE_NUMBER_ID` (unset)
- `WHATSAPP_VERIFY_TOKEN` (unset)
- `WHATSAPP_APP_SECRET` (unset)
- `WHATSAPP_OTP_TEMPLATE` (unset)
- `WHATSAPP_OTP_TEMPLATE_LANG=en_US`
- `WHATSAPP_API_VERSION=v20.0`
- `GEMINI_API_KEY` (unset — Gemini not needed for presentation)
- `ALLOW_DEMO_AUTH=false`
- `PRESENTATION_MODE=true` **(presentation service only)**

### Current Deployed vs Local Commit
- Deployed on production (`main`): `0ef0ea4`
- Presentation branch (`presentation-deploy`): `ae5a4d7` (includes presentation mode + i18n fixes)

---

## Phase 2 — Safe Presentation Deployment

### Why a Separate Render Service

The existing production service (`krishi-sarthi`) must remain untouched:
1. `NODE_ENV=production` with `PRESENTATION_MODE=false` — presentation mode is off
2. Production authentication and data must be preserved
3. No unreviewed changes should be pushed to `main`

A separate Render presentation service allows:
- Independent environment configuration
- Isolated MongoDB database
- `PRESENTATION_MODE=true` without affecting production
- Clean rollback (delete the service, production unaffected)

### Manual Render Dashboard Steps

**You must perform these steps in the Render web dashboard.** I cannot access Render directly.

1. **Log in to Render dashboard** at https://dashboard.render.com

2. **Create a new Web Service:**
   - Click "New +" → "Web Service"
   - Select repository: `kj02102024-alt/KrishiSarthi`
   - Select branch: `presentation-deploy`
   - Runtime: Node
   - Plan: Free

3. **Configure the service:**
   - Name: `krishisarthi-presentation` (or similar)
   - Build Command: `npm install --include=dev && npm run build`
   - Start Command: `node server.js`
   - Health Check Path: `/health`

4. **Add Environment Variables** (one by one, never paste values here):

   | Key | Value |
   |-----|-------|
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `true` |
   | `SESSION_SECRET` | (Render auto-generates, leave as-is) |
   | `OTP_SECRET` | (Render auto-generates, leave as-is) |
   | `MONGODB_URI` | **Separate presentation MongoDB URI** — do NOT use production |
   | `PRESENTATION_MODE` | `true` |
   | `ALLOW_DEMO_AUTH` | `false` |
   | `WHATSAPP_OTP_TEMPLATE_LANG` | `en_US` |
   | `WHATSAPP_API_VERSION` | `v20.0` |

   Leave these unset/empty:
   - `SMS_OTP_WEBHOOK_URL`
   - `SMS_OTP_API_KEY`
   - `WHATSAPP_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_VERIFY_TOKEN`
   - `WHATSAPP_APP_SECRET`
   - `WHATSAPP_OTP_TEMPLATE`
   - `GEMINI_API_KEY`

5. **Save and deploy.** Render will build and deploy automatically.

6. **Record the presentation URL** — Render assigns a URL like `https://krishisarthi-presentation.onrender.com`

### Safety Verification

Before presenting, confirm:
- [ ] Presentation service is on branch `presentation-deploy`, NOT `main`
- [ ] `PRESENTATION_MODE=true` is set ONLY on the presentation service
- [ ] Existing `krishi-sarthi` service still has `PRESENTATION_MODE=false`
- [ ] Presentation service uses a separate MongoDB database (not production)
- [ ] Production service is unreachable from presentation service

---

## Phase 3 — Database and Showcase Data

### MongoDB Setup

Create a separate MongoDB database for the presentation service. Do NOT point `MONGODB_URI` at the production database.

### Seed Showcase Data

After the presentation service is deployed and connected to its database:

1. Open the Render shell for the presentation service
2. Run: `npm run seed -- --yes`
3. This seeds:
   - Farmer: `9000000001` — Demo Farmer, Sitapur
   - Consumer: `9000000002` — Demo Buyer, Lucknow
   - Trader: `9000000003` — Demo Trader, Kanpur
   - Demo listings, demands, and logistics batch (all marked `isDemo: true`)

**Never run `npm run seed` against the production database.**

### Verification Checklist

- [ ] MongoDB connects successfully (check `/health` endpoint)
- [ ] Three showcase accounts exist in the database
- [ ] OTP send/verify works through presentation mode
- [ ] Role authorization works (Farmer can't access Trader endpoints, etc.)
- [ ] Marketplace listing persists after creation
- [ ] Orders persist after placement
- [ ] Freight pooling persists after joining

---

## Phase 4 — Deployment Verification

### Before Deploying

- [x] All 85 tests pass (`npm test`)
- [x] Production build succeeds (`npm run build`)
- [x] Backend starts successfully (`node server.js`)
- [x] Health endpoint `/health` returns 200
- [x] API URLs and CORS configured

### Deploy Only to Presentation Service

1. Push the `presentation-deploy` branch to GitHub:
   ```
   git push origin presentation-deploy
   ```
2. Render auto-detects the new branch and deploys
3. Wait for build to complete
4. Verify the presentation URL is reachable

**Do not claim deployment succeeded until the public URL returns 200 on `/health`.**

---

## Phase 5 — Live End-to-End Test

Perform these tests using the deployed presentation URL:

| # | Test | Expected Result | Actual Result |
|---|------|-----------------|---------------|
| 1 | Open website | Homepage loads, login screen visible | |
| 2 | Farmer login (9000000001) | OTP send returns 200 with presentation OTP | |
| 3 | Enter OTP | Authenticated as Farmer, session cookie set | |
| 4 | Create produce listing | Listing created, returns 201 | |
| 5 | Verify in marketplace | Listing visible on Local Market page | |
| 6 | Consumer login (9000000002) | Authenticated as Consumer | |
| 7 | Find listing and place order | Order created, stock decremented | |
| 8 | Trader login (9000000003) | Authenticated as Trader, wholesale visible | |
| 9 | Test freight pooling | Route joined, capacity reserved | |
| 10 | Switch languages | UI text changes to selected language | |
| 11 | Logout and login again | Session cleared, re-authentication works | |
| 12 | Refresh page | Data persists, session restored | |
| 13 | Mobile viewport | Layout responsive, no overflow | |

Record actual HTTP status codes and any errors.

---

## Phase 6 — WhatsApp Status

**WhatsApp is NOT live on the presentation service.**

| Item | Status | Blocker |
|------|--------|---------|
| WhatsApp OTP delivery | Not configured | `WHATSAPP_TOKEN` unset, token expired |
| WhatsApp webhook | Not configured | `WHATSAPP_APP_SECRET` unset, no public webhook URL |
| WhatsApp SELL flow | Code-verified only | Works with mocked provider in tests; live blocked by expired Meta token |

Presentation OTP replaces WhatsApp OTP delivery for the demo. The OTP value is returned in the API response (visible to the presenter) and entered manually on the client.

**Do not claim real WhatsApp messaging works.** It is a separately reported feature with the precise blocker documented above.

---

## Showcase Login Instructions

### Farmer
1. Open the presentation URL
2. Enter phone: `9000000001`
3. Click "Send verification OTP"
4. The API response includes the OTP (presentation mode — check server logs or the response body)
5. Enter the 6-digit OTP
6. Click "Verify & Access Platform"
7. You are logged in as Farmer with access to: dashboard, create listing, my listings, orders, freight pooling

### Consumer/Retailer
1. Enter phone: `9000000002`
2. Follow same OTP flow
3. You are logged in as Consumer with access to: marketplace, place orders, order tracking, buyer demands

### Trader
1. Enter phone: `9000000003`
2. Follow same OTP flow
3. You are logged in as Trader with access to: wholesale marketplace, bulk listings, buyer demands, orders

### Language Switching
1. Use any language selector on the page
2. Choose from: English, Hindi, Punjabi, Marathi, Gujarati, Bengali, Telugu, Tamil, Kannada
3. UI text updates instantly

---

## Rollback Instructions

If anything goes wrong:

1. **Stop the presentation service** in Render dashboard (suspend or delete the service)
2. **Production service is unaffected** — it was never modified
3. **To redeploy:** Push a fixed commit to `presentation-deploy` and re-deploy the presentation service
4. **To abandon:** Delete the presentation service and its database; production remains intact

---

## Files Modified (on `presentation-deploy` branch)

| File | Change |
|------|--------|
| `services/otpService.js` | Presentation mode OTP delivery; `getPresentationModeStatus()` |
| `routes/auth.js` | Presentation status endpoint; removed production NODE_ENV block |
| `routes/config.js` | Presentation status in public config |
| `public/js/i18n.js` | Complete translations for pb, mr, gu, bn |
| `public/js/translator.js` | Added `optional`/`required` to English DICTIONARY (pre-existing) |
| `render.yaml` | Added `PRESENTATION_MODE=false` (production only) |
| `.env.example` | Added `PRESENTATION_MODE=false` |
| `docs/COLLEGE_PRESENTATION_READINESS.md` | Presentation guide |
| `docs/RENDER_PRESENTATION_DEPLOYMENT.md` | This deployment document |

---

## Immediate Action Required From You

1. **Push the branch:** `git push origin presentation-deploy`
2. **Create the Render service** following the manual steps above
3. **Set `MONGODB_URI`** to a separate presentation database
4. **Set `PRESENTATION_MODE=true`** on the presentation service
5. **Run `npm run seed -- --yes`** in the Render shell
6. **Verify the presentation URL** is reachable

Do NOT push to `main`. Do NOT modify the existing `krishi-sarthi` production service.
