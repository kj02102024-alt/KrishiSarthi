import dotenv from "dotenv";

dotenv.config();

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_NVIDIA_MODEL = "meta/llama-3.3-70b-instruct";
const NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 500;
const MAX_KEY_ATTEMPTS = 10;

function boundedInteger(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, parsed));
}

function geminiError(message, code, properties = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, properties);
  return error;
}

function notConfiguredError() {
  return geminiError("Gemini is not configured on the server", "not_configured", {
    configured: false,
    status: 503,
  });
}

export function getGeminiModel() {
  return String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL)
    .trim()
    .replace(/^models\//, "");
}

function getTimeoutMs() {
  return boundedInteger(process.env.GEMINI_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 250, 60000);
}

function getMaxRetries() {
  return boundedInteger(process.env.GEMINI_MAX_RETRIES, DEFAULT_MAX_RETRIES, 0, 3);
}

function getRetryBaseMs() {
  return boundedInteger(process.env.GEMINI_RETRY_BASE_MS, DEFAULT_RETRY_BASE_MS, 1, 5000);
}

const EXTRACT_PROMPT = `You are an agricultural listing parser for KrishiSarthi. Extract produce listing details from the user's message (which may be in Hindi or English).
Return ONLY valid JSON matching this exact schema (no markdown, no code blocks):
{
  "item": "name of the crop or produce",
  "qty": "quantity with unit, e.g. '50 Kg' or '100 Quintal'",
  "price": <number, total price in rupees>,
  "location": "village, town, or district name"
}
If a field cannot be determined, use an empty string for strings and 0 for price.
Never guess or fill in example values. Do not include any text outside the JSON object.`;

/** Collect server-side Gemini keys without exposing them to callers or clients. */
export function getGeminiApiKeys() {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_1,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    ...(process.env.GEMINI_API_KEYS ? process.env.GEMINI_API_KEYS.split(",") : []),
  ];

  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith("GEMINI_API_KEY_") && value) candidates.push(value);
  }

  return Array.from(
    new Set(
      candidates
        .map((key) => (key ? String(key).trim() : ""))
        .filter((key) => key.length > 5)
    )
  );
}

export function getNvidiaApiKeys() {
  const candidates = [
    process.env.NVIDIA_API_KEY,
    process.env.NVIDIA_NIM_API_KEY,
    ...(process.env.NVIDIA_API_KEYS ? process.env.NVIDIA_API_KEYS.split(",") : []),
  ];
  return Array.from(
    new Set(
      candidates
        .map((key) => (key ? String(key).trim() : ""))
        .filter((key) => key.length > 5)
    )
  );
}

export function getNvidiaModel() {
  return String(process.env.NVIDIA_MODEL || DEFAULT_NVIDIA_MODEL).trim();
}

export function isNvidiaConfigured() {
  return getNvidiaApiKeys().length > 0;
}

export function isGeminiConfigured() {
  return isNvidiaConfigured() || getGeminiApiKeys().length > 0;
}

/** Safe for public config/health responses: metadata only, never key material. */
export function getGeminiConfigStatus() {
  const nvidiaKeys = getNvidiaApiKeys().length;
  const geminiKeys = getGeminiApiKeys().length;
  const usingNvidia = nvidiaKeys > 0;
  return {
    configured: usingNvidia || geminiKeys > 0,
    provider: usingNvidia ? "nvidia" : geminiKeys > 0 ? "gemini" : "none",
    model: usingNvidia ? getNvidiaModel() : getGeminiModel(),
    keyCount: usingNvidia ? nvidiaKeys : geminiKeys,
    nvidiaConfigured: usingNvidia,
    geminiConfigured: geminiKeys > 0,
    timeoutMs: getTimeoutMs(),
    maxTransientRetries: getMaxRetries(),
  };
}

let activeKeyIndex = 0;

export function getActiveApiKey() {
  const keys = getGeminiApiKeys();
  return keys.length ? keys[activeKeyIndex % keys.length] : null;
}

export function rotateToNextApiKey(reason = "rate limit or quota") {
  const keys = getGeminiApiKeys();
  if (keys.length <= 1) return activeKeyIndex;

  const previousIndex = activeKeyIndex % keys.length;
  activeKeyIndex = (activeKeyIndex + 1) % keys.length;
  console.warn(
    `[Gemini] Rotating API key from index ${previousIndex} to ${activeKeyIndex % keys.length} (${reason})`
  );
  return activeKeyIndex;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaOrRateLimit(status, errorText = "") {
  return (
    status === 429 ||
    (status === 403 && /quota|limit|exhaust/i.test(errorText)) ||
    /resource_exhausted|quota|rate_limit|rate limit|too many requests|over quota|exceeded your current quota/i.test(errorText)
  );
}

function isRetryableTransientStatus(status, errorText = "") {
  return (
    [500, 502, 503, 504].includes(status) ||
    /high demand|overloaded|unavailable|try again|econnreset|etimedout/i.test(errorText)
  );
}

/** Make one bounded Gemini REST request. Provider error bodies are not returned to clients. */
export async function generateOnce(model, payload, apiKey) {
  const keyToUse = apiKey || getActiveApiKey();
  if (!keyToUse) throw notConfiguredError();

  const modelToUse = String(model || getGeminiModel()).trim().replace(/^models\//, "");
  if (!/^[a-zA-Z0-9._-]+$/.test(modelToUse)) {
    throw geminiError("GEMINI_MODEL is invalid", "invalid_model", { status: 500 });
  }

  let response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelToUse)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": keyToUse,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(getTimeoutMs()),
      }
    );
  } catch (cause) {
    const timedOut = cause?.name === "TimeoutError" || cause?.name === "AbortError";
    throw geminiError(
      timedOut ? "Gemini request timed out" : "Could not reach Gemini",
      timedOut ? "timeout" : "network_error",
      { status: timedOut ? 504 : 502, isTransient: true, cause }
    );
  }

  if (!response.ok) {
    let errorText = "";
    try {
      errorText = await response.text();
    } catch {
      // The status code is sufficient for an honest provider error.
    }

    const isQuota = isQuotaOrRateLimit(response.status, errorText);
    const isTransient = isRetryableTransientStatus(response.status, errorText);
    const isNotFound = response.status === 404;
    const code = isNotFound
      ? "model_not_found"
      : isQuota
        ? "quota_exhausted"
        : isTransient
          ? "provider_unavailable"
          : "provider_error";

    throw geminiError(
      isNotFound
        ? `Gemini model ${modelToUse} is unavailable`
        : `Gemini provider returned HTTP ${response.status}`,
      code,
      {
        status: response.status,
        isNotFound,
        isQuota,
        isTransient,
      }
    );
  }

  let data;
  try {
    data = await response.json();
  } catch (cause) {
    throw geminiError("Gemini returned an invalid response", "invalid_provider_response", {
      status: 502,
      cause,
    });
  }

  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
}

function extractTextFromGeminiPayload(payload) {
  const contents = Array.isArray(payload?.contents) ? payload.contents : [];
  const chunks = [];
  for (const content of contents) {
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    for (const part of parts) {
      if (part?.inlineData) return { hasInlineData: true, text: "" };
      if (typeof part?.text === "string" && part.text.trim()) chunks.push(part.text);
    }
  }
  return { hasInlineData: false, text: chunks.join("\n\n") };
}

async function callNvidiaOnce(promptText, apiKey, { jsonMode = false } = {}) {
  const modelToUse = getNvidiaModel();
  let response;
  try {
    response = await fetch(NVIDIA_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelToUse,
        messages: [{ role: "user", content: promptText }],
        temperature: 0.2,
        max_tokens: 1024,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: AbortSignal.timeout(getTimeoutMs()),
    });
  } catch (cause) {
    const timedOut = cause?.name === "TimeoutError" || cause?.name === "AbortError";
    throw geminiError(
      timedOut ? "NVIDIA AI request timed out" : "Could not reach NVIDIA AI",
      timedOut ? "timeout" : "network_error",
      { status: timedOut ? 504 : 502, isTransient: true, cause }
    );
  }

  if (!response.ok) {
    let errorText = "";
    try {
      errorText = await response.text();
    } catch {
      // status code is sufficient
    }
    const isQuota = isQuotaOrRateLimit(response.status, errorText);
    const isTransient = isRetryableTransientStatus(response.status, errorText);
    const isNotFound = response.status === 404;
    const code = isNotFound
      ? "model_not_found"
      : isQuota
        ? "quota_exhausted"
        : isTransient
          ? "provider_unavailable"
          : "provider_error";
    throw geminiError(`NVIDIA AI provider returned HTTP ${response.status}`, code, {
      status: response.status,
      isNotFound,
      isQuota,
      isTransient,
    });
  }

  let data;
  try {
    data = await response.json();
  } catch (cause) {
    throw geminiError("NVIDIA AI returned an invalid response", "invalid_provider_response", {
      status: 502,
      cause,
    });
  }

  const content = data?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

/** Call NVIDIA NIM (preferred when NVIDIA_API_KEY is set for text) or Gemini with bounded retries. */
export async function callGemini(payload) {
  const { hasInlineData, text } = extractTextFromGeminiPayload(payload);
  const nvidiaKeys = getNvidiaApiKeys();
  const jsonMode = payload?.generationConfig?.responseMimeType === "application/json";

  if (!hasInlineData && text && nvidiaKeys.length > 0) {
    const maxRetries = getMaxRetries();
    let lastNvidiaError;
    for (const key of nvidiaKeys.slice(0, MAX_KEY_ATTEMPTS)) {
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          return await callNvidiaOnce(text, key, { jsonMode });
        } catch (error) {
          lastNvidiaError = error;
          if ([400, 404, 422].includes(error.status)) break;
          if (error.isTransient && attempt < maxRetries) {
            await sleep(getRetryBaseMs() * 2 ** attempt);
            continue;
          }
          break;
        }
      }
    }
    // Fall back to Gemini if configured; otherwise surface the NVIDIA error honestly.
    if (getGeminiApiKeys().length === 0) {
      throw lastNvidiaError || geminiError("NVIDIA AI request failed", "provider_error", { status: 502 });
    }
  }

  const keys = getGeminiApiKeys();
  if (!keys.length) throw notConfiguredError();

  const configuredKeyAttempts = boundedInteger(
    process.env.GEMINI_MAX_KEY_ATTEMPTS,
    keys.length,
    1,
    MAX_KEY_ATTEMPTS
  );
  const keyAttempts = Math.min(keys.length, configuredKeyAttempts);
  const maxRetries = getMaxRetries();
  let lastError;

  for (let keyAttempt = 0; keyAttempt < keyAttempts; keyAttempt += 1) {
    const currentKey = keys[activeKeyIndex % keys.length];

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await generateOnce(getGeminiModel(), payload, currentKey);
      } catch (error) {
        lastError = error;

        // Model and request errors are not fixed by retrying or changing credentials.
        if (error.isNotFound || error.code === "invalid_model" || [400, 404, 422].includes(error.status)) {
          throw error;
        }

        if (error.isQuota) break;
        if (error.isTransient && attempt < maxRetries) {
          await sleep(getRetryBaseMs() * 2 ** attempt);
          continue;
        }
        break;
      }
    }

    if (keyAttempt < keyAttempts - 1) {
      rotateToNextApiKey(lastError?.isQuota ? "quota exhausted" : "provider request failed");
    }
  }

  throw lastError || geminiError("Gemini request failed", "provider_error", { status: 502 });
}

const LANGUAGE_NAMES = {
  en: "English",
  hi: "Hindi",
  pb: "Punjabi",
  pa: "Punjabi",
  mr: "Marathi",
  gu: "Gujarati",
  bn: "Bengali",
  te: "Telugu",
  ta: "Tamil",
  kn: "Kannada",
};

export async function chatWithAssistant(message, language = "en") {
  const langKey = String(language || "en").toLowerCase();
  const languageLabel = LANGUAGE_NAMES[langKey] || "English";
  return callGemini({
    contents: [
      {
        parts: [
          {
            text: `You are KrishiSarthi, an agricultural assistant for Indian farmers.
Reply in ${languageLabel}. Keep general crop-care and pest-management guidance practical, concise, and within 2 to 4 spoken sentences.
Do not invent or claim access to current mandi prices, produce listings, buyer demands, orders, vehicles, routes, availability, or delivery status. If asked for application or live data that is not supplied, say that you cannot verify it and direct the farmer to the relevant KrishiSarthi section.
Do not use markdown formatting.

Farmer Query: ${message}`,
          },
        ],
      },
    ],
  });
}

export async function extractListingFromText(message) {
  return callGemini({
    contents: [
      {
        parts: [
          {
            text: `${EXTRACT_PROMPT}\n\nFarmer message: "${message}"`,
          },
        ],
      },
    ],
  });
}

export async function transcribeAudio(audioBuffer, mimeType = "audio/ogg") {
  if (!audioBuffer || audioBuffer.length === 0) return "";

  const base64Data = Buffer.isBuffer(audioBuffer)
    ? audioBuffer.toString("base64")
    : Buffer.from(audioBuffer).toString("base64");

  const transcription = await callGemini({
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || "audio/ogg",
              data: base64Data,
            },
          },
          {
            text: "Transcribe this farmer's voice note verbatim in the spoken language. Do not add a summary, answer, translation, or any words that were not spoken.",
          },
        ],
      },
    ],
  });

  return String(transcription || "").trim();
}
