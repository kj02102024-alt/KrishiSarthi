import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import Listing from "../models/Listing.js";
import LogisticsBatch from "../models/LogisticsBatch.js";

import {
  callGemini,
} from "../services/geminiService.js";

const geminiService = await import("../services/geminiService.js");
const whatsappService = await import("../services/whatsappService.js");
const { sendTextMessage } = whatsappService;
const { default: chatRouter } = await import("../routes/chat.js");
const { default: translateRouter } = await import("../routes/translate.js");
const { default: webhookRouter } = await import("../routes/webhook.js");

const ORIGINAL_FETCH = global.fetch;
const ENV_KEYS = [
  "GEMINI_API_KEY",
  "GEMINI_API_KEY_1",
  "GEMINI_API_KEY_2",
  "GEMINI_API_KEY_3",
  "GEMINI_API_KEYS",
  "GEMINI_MODEL",
  "GEMINI_TIMEOUT_MS",
  "GEMINI_MAX_RETRIES",
  "GEMINI_RETRY_BASE_MS",
  "NVIDIA_API_KEY",
  "NVIDIA_NIM_API_KEY",
  "NVIDIA_API_KEYS",
  "NVIDIA_MODEL",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_TIMEOUT_MS",
  "WHATSAPP_MAX_RETRIES",
];

function clearIntegrationEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("GEMINI_API_KEY_")) delete process.env[key];
  }
}

afterEach(() => {
  global.fetch = ORIGINAL_FETCH;
  clearIntegrationEnv();
});

async function startTestServer(mountPath, router, { captureRawBody = true } = {}) {
  const app = express();
  app.use(express.json({
    verify: (req, _res, buffer) => {
      if (captureRawBody) req.rawBody = Buffer.from(buffer);
    },
  }));
  app.use(mountPath, router);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.close();
      await once(server, "close");
    },
  };
}

async function postJson(url, body, headers = {}) {
  const response = await ORIGINAL_FETCH(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Keep the raw response available for useful assertion failures.
  }
  return { status: response.status, body: json, text, headers: response.headers };
}

function metaSignature(rawBody, secret) {
  return `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

async function waitFor(check, description, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`Timed out waiting for ${description}`);
}

function metaMessagePayload(message) {
  return {
    object: "page",
    entry: [{
      changes: [{
        value: {
          contacts: [{ wa_id: message.from, profile: { name: "Webhook Farmer" } }],
          messages: [message],
        },
      }],
    }],
  };
}

test("Gemini missing configuration rejects without fabricated output or network access", async () => {
  clearIntegrationEnv();
  let fetchCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    throw new Error("Network must not be called");
  };

  await assert.rejects(
    callGemini({ contents: [{ parts: [{ text: "Hello" }] }] }),
    (error) => error?.code === "not_configured"
  );
  assert.equal(fetchCalled, false);
});

test("WhatsApp provider 2xx is accepted, never reported as delivered", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_TOKEN = "test-whatsapp-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-number-id";
  process.env.WHATSAPP_MAX_RETRIES = "0";
  let providerRequest;
  global.fetch = async (url, options) => {
    providerRequest = { url: String(url), options };
    return {
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: "wamid.test-accepted" }] }),
    };
  };

  const result = await sendTextMessage("9876543210", "Test message");
  assert.equal(result.success, true);
  assert.equal(result.status, "accepted");
  assert.equal(result.accepted, true);
  assert.equal(result.delivered, false);
  assert.equal(result.messageId, "wamid.test-accepted");
  const payload = JSON.parse(providerRequest.options.body);
  assert.equal(payload.to, "919876543210");
  assert.equal(providerRequest.options.headers.Authorization, "Bearer test-whatsapp-token");
});

test("WhatsApp order messages contain no escrow or payment-custody claims", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_TOKEN = "test-whatsapp-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-number-id";
  process.env.WHATSAPP_MAX_RETRIES = "0";
  const sentBodies = [];
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ messages: [{ id: "wamid.test" }] }),
  });
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    sentBodies.push(JSON.parse(options.body).text.body);
    return originalFetch(url, options);
  };

  await whatsappService.sendOrderConfirmation({
    orderId: "ORD-TEST",
    buyerName: "Buyer",
    buyerPhone: "9876543210",
    sellerName: "Seller",
    sellerPhone: "9876543211",
    item: "Wheat",
    qty: "10 Quintal",
    price: 1000,
  });
  await whatsappService.sendOrderStatusUpdate({
    orderId: "ORD-TEST",
    buyerPhone: "9876543210",
    item: "Wheat",
    qty: "10 Quintal",
    price: 1000,
    status: "Delivered",
  });

  assert.equal(sentBodies.length, 3);
  for (const body of sentBodies) assert.doesNotMatch(body, /escrow|payout|payment reserved|secured/i);
});

test("Gemini uses the supported default model and returns the provider response", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  let requestUrl = "";
  let requestOptions;
  global.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Provider answer" }] } }],
      }),
    };
  };

  const reply = await callGemini({ contents: [{ parts: [{ text: "Hello" }] }] });
  assert.equal(reply, "Provider answer");
  assert.match(requestUrl, /gemini-3\.5-flash-lite:generateContent/);
  assert.equal(requestOptions.headers["x-goog-api-key"], "test-server-key");
  assert.equal(requestUrl.includes("test-server-key"), false);
});

test("Gemini transient failures use bounded retries and never return mock content", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "1";
  process.env.GEMINI_RETRY_BASE_MS = "1";
  let attempts = 0;
  global.fetch = async () => {
    attempts += 1;
    return {
      ok: false,
      status: 503,
      text: async () => "temporarily unavailable",
    };
  };

  await assert.rejects(
    callGemini({ contents: [{ parts: [{ text: "Hello" }] }] }),
    (error) => error?.code !== "not_configured"
  );
  assert.equal(attempts, 2);
});

test("Gemini public configuration status is explicit without exposing secrets", () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MODEL = "gemini-2.5-flash";

  assert.equal(typeof geminiService.getGeminiConfigStatus, "function");
  assert.equal(typeof geminiService.isGeminiConfigured, "function");
  const status = geminiService.getGeminiConfigStatus();
  assert.equal(status.configured, true);
  assert.equal(status.model, "gemini-2.5-flash");
  assert.equal(status.keyCount, 1);
  assert.equal(geminiService.isGeminiConfigured(), true);
  assert.equal(JSON.stringify(status).includes("test-server-key"), false);
});

test("NVIDIA NIM API key routes text calls to integrate.api.nvidia.com without exposing secrets", async () => {
  clearIntegrationEnv();
  process.env.NVIDIA_API_KEY = "nvapi-test-key";
  process.env.NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";
  let calledUrl = "";
  let calledAuth = "";
  global.fetch = async (url, options = {}) => {
    calledUrl = String(url);
    calledAuth = options.headers?.Authorization || "";
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "NVIDIA NIM response" } }],
      }),
    };
  };

  const status = geminiService.getGeminiConfigStatus();
  assert.equal(status.configured, true);
  assert.equal(status.provider, "nvidia");
  assert.equal(status.model, "meta/llama-3.3-70b-instruct");
  assert.equal(JSON.stringify(status).includes("nvapi-test-key"), false);

  const reply = await callGemini({ contents: [{ parts: [{ text: "Test crop question" }] }] });
  assert.equal(reply, "NVIDIA NIM response");
  assert.equal(calledUrl, "https://integrate.api.nvidia.com/v1/chat/completions");
  assert.equal(calledAuth, "Bearer nvapi-test-key");
});

test("WhatsApp missing configuration returns not_configured and never succeeds", async () => {
  clearIntegrationEnv();
  let fetchCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    throw new Error("Network must not be called");
  };

  const result = await sendTextMessage("9876543210", "Test message");
  assert.notEqual(result, true);
  assert.equal(result.success, false);
  assert.equal(result.status, "not_configured");
  assert.equal(result.configured, false);
  assert.equal(result.accepted, false);
  assert.equal(result.delivered, false);
  assert.equal(fetchCalled, false);
});

test("Chat returns an explicit 503 when neither AI nor safe fallback applies", async () => {
  clearIntegrationEnv();
  global.fetch = async () => {
    throw new Error("Gemini must not be called without configuration");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "How should I treat a crop pest?",
      language: "en",
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.configured, false);
    assert.equal(response.body.code, "not_configured");
    assert.equal("reply" in response.body, false);
  } finally {
    await app.close();
  }
});

test("Legacy chat returns the required provider response envelope", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: "Real Gemini answer" }] } }],
    }),
  });
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "Give general crop care advice",
      language: "en",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      success: true,
      reply: "Real Gemini answer",
      source: "gemini",
      configured: true,
    });
  } finally {
    await app.close();
  }
});

test("Chat is also available at the /api/ai/chat alias", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: "Real Gemini answer" }] } }],
    }),
  });
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/ai/chat`, {
      message: "Give general crop care advice",
      language: "en",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.source, "gemini");
  } finally {
    await app.close();
  }
});

test("Chat navigation fallback is explicitly non-AI when Gemini is absent", async () => {
  clearIntegrationEnv();
  global.fetch = async () => {
    throw new Error("Gemini must not be called for navigation");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/ai/chat`, {
      message: "How do I open the orders section?",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.source, "application-data");
    assert.equal(response.body.configured, false);
    assert.match(response.body.reply, /non-ai/i);
    assert.match(response.body.reply, /Orders/);
  } finally {
    await app.close();
  }
});

test("Chat never invents listings when the database is unavailable", async () => {
  clearIntegrationEnv();
  global.fetch = async () => {
    throw new Error("Gemini must not invent application data");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "Show current produce listings and prices",
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.code, "application_data_unavailable");
    assert.equal(response.body.configured, false);
    assert.equal("reply" in response.body, false);
  } finally {
    await app.close();
  }
});

test("Chat demand requests fail honestly because no demand datastore exists", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  global.fetch = async () => {
    throw new Error("Gemini must not invent demands");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "Show current buyer demands",
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, "application_data_unavailable");
    assert.equal(response.body.configured, true);
  } finally {
    await app.close();
  }
});

function queryFixture(rows) {
  return {
    sort() { return this; },
    limit() { return this; },
    maxTimeMS() { return this; },
    lean: async () => rows,
  };
}

test("Chat listing fallback formats only records returned by MongoDB", async () => {
  clearIntegrationEnv();
  const originalReadyState = mongoose.connection.readyState;
  const originalFind = Listing.find;
  mongoose.connection.readyState = 1;
  Listing.find = () => queryFixture([{
    item: "Database Wheat",
    qty: "5 Quintal",
    price: 1234,
    location: "Database District",
  }]);
  global.fetch = async () => {
    throw new Error("Gemini must not replace database records");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "Show current produce listings and prices",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.source, "application-data");
    assert.equal(response.body.configured, false);
    assert.match(response.body.reply, /Database Wheat/);
    assert.match(response.body.reply, /5 Quintal/);
    assert.match(response.body.reply, /1234/);
    assert.match(response.body.reply, /Database District/);
    assert.match(response.body.reply, /Non-AI/);
  } finally {
    await app.close();
    mongoose.connection.readyState = originalReadyState;
    Listing.find = originalFind;
  }
});

test("Chat route fallback uses persistent batches without claiming live carrier availability", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  const originalReadyState = mongoose.connection.readyState;
  const originalFind = LogisticsBatch.find;
  mongoose.connection.readyState = 1;
  LogisticsBatch.find = () => queryFixture([{
    batchId: "BATCH-DATABASE",
    origin: "Database Pickup",
    destination: "Database Drop",
    capacity: 100,
    pooledQuantity: 25,
    schedule: "2027-01-01T00:00:00.000Z",
    status: "Scheduled",
  }]);
  global.fetch = async () => {
    throw new Error("Gemini must not invent routes or vehicles");
  };
  const app = await startTestServer("/api", chatRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/chat`, {
      message: "Show available routes",
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.source, "application-data");
    assert.match(response.body.reply, /Database Pickup/);
    assert.match(response.body.reply, /Database Drop/);
    assert.match(response.body.reply, /75 Quintal remaining/);
    assert.match(response.body.reply, /not live GPS or independently verified carrier availability/);
  } finally {
    await app.close();
    mongoose.connection.readyState = originalReadyState;
    LogisticsBatch.find = originalFind;
  }
});

test("Translation missing configuration returns 503 instead of echoing source text", async () => {
  clearIntegrationEnv();
  global.fetch = async () => {
    throw new Error("Gemini must not be called without configuration");
  };
  const app = await startTestServer("/api/translate", translateRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/translate`, {
      targetLanguage: "hi",
      texts: ["Hello farmer"],
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.code, "not_configured");
    assert.equal(response.body.configured, false);
    assert.equal("translations" in response.body, false);
  } finally {
    await app.close();
  }
});

test("Translation returns only validated Gemini translations", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ translations: ["नमस्ते किसान"] }) }] },
      }],
    }),
  });
  const app = await startTestServer("/api/translate", translateRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/translate`, {
      targetLanguage: "hi",
      text: "Hello farmer",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      success: true,
      translations: ["नमस्ते किसान"],
      translatedText: "नमस्ते किसान",
      source: "gemini",
      configured: true,
    });
  } finally {
    await app.close();
  }
});

test("Translation rejects mismatched provider output without partial source fallback", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ translations: ["केवल एक"] }) }] },
      }],
    }),
  });
  const app = await startTestServer("/api/translate", translateRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/translate`, {
      targetLanguage: "hi",
      texts: ["First string", "Second string"],
    });
    assert.equal(response.status, 502);
    assert.equal(response.body.success, false);
    assert.equal(response.body.code, "invalid_provider_response");
    assert.equal("translations" in response.body, false);
  } finally {
    await app.close();
  }
});

test("Translation provider failures never return the original text as a translation", async () => {
  clearIntegrationEnv();
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";
  global.fetch = async () => ({
    ok: false,
    status: 503,
    text: async () => "unavailable",
  });
  const app = await startTestServer("/api/translate", translateRouter);
  try {
    const response = await postJson(`${app.baseUrl}/api/translate`, {
      targetLanguage: "hi",
      texts: ["Untranslated source"],
    });
    assert.equal(response.status, 502);
    assert.equal(response.body.success, false);
    assert.equal("translations" in response.body, false);
    assert.equal("translatedText" in response.body, false);
  } finally {
    await app.close();
  }
});

test("Webhook verification requires WHATSAPP_VERIFY_TOKEN", async () => {
  clearIntegrationEnv();
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await ORIGINAL_FETCH(
      `${app.baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=anything&hub.challenge=challenge`
    );
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.success, false);
    assert.equal(body.code, "not_configured");
  } finally {
    await app.close();
  }
});

test("Webhook verification uses the runtime configured token", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_VERIFY_TOKEN = "runtime-test-verify-token";
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await ORIGINAL_FETCH(
      `${app.baseUrl}/webhook?hub.mode=subscribe&hub.verify_token=runtime-test-verify-token&hub.challenge=real-challenge`
    );
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "real-challenge");
  } finally {
    await app.close();
  }
});

test("Webhook POST requires WHATSAPP_APP_SECRET", async () => {
  clearIntegrationEnv();
  const payload = { object: "page", entry: [] };
  const rawBody = JSON.stringify(payload);
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await postJson(`${app.baseUrl}/webhook`, payload, {
      "X-Hub-Signature-256": metaSignature(rawBody, "test-app-secret"),
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.code, "not_configured");
  } finally {
    await app.close();
  }
});

test("Webhook rejects an invalid Meta signature", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_APP_SECRET = "test-app-secret";
  const payload = { object: "page", entry: [] };
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await postJson(`${app.baseUrl}/webhook`, payload, {
      "X-Hub-Signature-256": `sha256=${"0".repeat(64)}`,
    });
    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.code, "invalid_signature");
  } finally {
    await app.close();
  }
});

test("Webhook accepts a valid signature over the exact raw body", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_APP_SECRET = "test-app-secret";
  const payload = { object: "page", entry: [] };
  const rawBody = JSON.stringify(payload);
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await postJson(`${app.baseUrl}/webhook`, payload, {
      "X-Hub-Signature-256": metaSignature(rawBody, "test-app-secret"),
    });
    assert.equal(response.status, 200);
    assert.equal(response.text, "EVENT_RECEIVED");
  } finally {
    await app.close();
  }
});

test("Webhook refuses signed events when raw request bytes are unavailable", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_APP_SECRET = "test-app-secret";
  const payload = { object: "page", entry: [] };
  const rawBody = JSON.stringify(payload);
  const app = await startTestServer("/", webhookRouter, { captureRawBody: false });
  try {
    const response = await postJson(`${app.baseUrl}/webhook`, payload, {
      "X-Hub-Signature-256": metaSignature(rawBody, "test-app-secret"),
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.code, "raw_body_required");
  } finally {
    await app.close();
  }
});

test("Webhook never announces a listing when MongoDB is disconnected", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_APP_SECRET = "test-app-secret";
  process.env.WHATSAPP_TOKEN = "test-whatsapp-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-number-id";
  process.env.WHATSAPP_MAX_RETRIES = "0";
  process.env.GEMINI_API_KEY = "test-server-key";
  process.env.GEMINI_MAX_RETRIES = "0";

  const outboundBodies = [];
  global.fetch = async (url, options = {}) => {
    if (String(url).includes("generativelanguage.googleapis.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  item: "Wheat",
                  qty: "50 Kg",
                  price: 2200,
                  location: "Webhook District",
                }),
              }],
            },
          }],
        }),
      };
    }
    if (String(url).includes("graph.facebook.com")) {
      outboundBodies.push(JSON.parse(options.body).text.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: "wamid.outbound" }] }),
      };
    }
    throw new Error(`Unexpected provider URL: ${url}`);
  };

  const originalCreate = Listing.create;
  let createCalled = false;
  Listing.create = async () => {
    createCalled = true;
    throw new Error("Disconnected listing writes are forbidden");
  };
  const payload = metaMessagePayload({
    id: "wamid.disconnected-listing",
    from: "919876543210",
    type: "text",
    text: { body: "sell 50 kg wheat at ₹2200 in Webhook District" },
  });
  const rawBody = JSON.stringify(payload);
  const app = await startTestServer("/", webhookRouter);
  try {
    const response = await postJson(`${app.baseUrl}/webhook`, payload, {
      "X-Hub-Signature-256": metaSignature(rawBody, "test-app-secret"),
    });
    assert.equal(response.status, 200);
    await waitFor(() => outboundBodies.length > 0, "WhatsApp processing");
    assert.equal(createCalled, false);
    assert.doesNotMatch(outboundBodies[0], /Listing Published|now live/i);
    assert.match(outboundBodies[0], /not published|could not be saved|unavailable/i);
  } finally {
    await app.close();
    Listing.create = originalCreate;
  }
});

test("Webhook deduplicates repeated Meta message IDs", async () => {
  clearIntegrationEnv();
  process.env.WHATSAPP_APP_SECRET = "test-app-secret";
  process.env.WHATSAPP_TOKEN = "test-whatsapp-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "test-phone-number-id";
  process.env.WHATSAPP_MAX_RETRIES = "0";

  let outboundCount = 0;
  global.fetch = async (_url, options = {}) => {
    if (options.body) {
      outboundCount += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ messages: [{ id: "wamid.outbound" }] }),
      };
    }
    throw new Error("Unexpected provider request");
  };

  const payload = metaMessagePayload({
    id: "wamid.duplicate-event",
    from: "919876543210",
    type: "image",
    image: { id: "media-id" },
  });
  const rawBody = JSON.stringify(payload);
  const app = await startTestServer("/", webhookRouter);
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await postJson(`${app.baseUrl}/webhook`, payload, {
        "X-Hub-Signature-256": metaSignature(rawBody, "test-app-secret"),
      });
      assert.equal(response.status, 200);
    }
    await waitFor(() => outboundCount > 0, "first webhook delivery");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(outboundCount, 1);
  } finally {
    await app.close();
  }
});
