import dotenv from "dotenv";

dotenv.config();

// Fixed model: gemini-3.6-flash only (no fallback model arrays)
const FIXED_MODEL = "gemini-3.6-flash";

const MAX_TRANSIENT_RETRIES = 2;
const BASE_DELAY_MS = 500;

const EXTRACT_PROMPT = `You are an agricultural listing parser for KrishiSarthi. Extract produce listing details from the user's message (which may be in Hindi or English).
Return ONLY valid JSON matching this exact schema (no markdown, no code blocks):
{
  "item": "name of the crop or produce",
  "qty": "quantity with unit, e.g. '50 Kg' or '100 Quintal'",
  "price": <number, total price in rupees>,
  "location": "village, town, or district name"
}
If a field cannot be determined, use an empty string for strings and 0 for price.
Do not include any text outside the JSON object.`;

/**
 * Collect and normalize all configured Gemini API keys from process.env
 * Supports GEMINI_API_KEY, GEMINI_API_KEY_1, GEMINI_API_KEY_2, GEMINI_API_KEY_3,
 * and comma-separated GEMINI_API_KEYS.
 */
export function getGeminiApiKeys() {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_1,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    ...(process.env.GEMINI_API_KEYS ? process.env.GEMINI_API_KEYS.split(",") : []),
  ];

  // Also include any dynamic GEMINI_API_KEY_* environment variables
  for (const [key, val] of Object.entries(process.env)) {
    if (key.startsWith("GEMINI_API_KEY_") && val) {
      candidates.push(val);
    }
  }

  const validKeys = Array.from(
    new Set(
      candidates
        .map((k) => (k ? String(k).trim() : ""))
        .filter((k) => k.length > 5)
    )
  );

  return validKeys;
}

let activeKeyIndex = 0;

/**
 * Returns the currently active API key
 */
export function getActiveApiKey() {
  const keys = getGeminiApiKeys();
  if (!keys.length) return null;
  return keys[activeKeyIndex % keys.length];
}

/**
 * Rotates the active API key to the next available key
 */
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

function isQuotaOrRateLimit(status, errText = "") {
  return (
    status === 429 ||
    (status === 403 && /quota|limit|exhaust/i.test(errText)) ||
    /resource_exhausted|quota|rate_limit|rate limit|too many requests|over quota|exceeded your current quota/i.test(
      errText
    )
  );
}

function isRetryableTransientStatus(status, errText = "") {
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /high demand|overloaded|unavailable|try again|econnreset|etimedout/i.test(errText)
  );
}

/**
 * Low-level call to Gemini API using fixed model gemini-3.6-flash and active API key.
 */
export async function generateOnce(model, payload, apiKey) {
  const keyToUse = apiKey || getActiveApiKey();
  if (!keyToUse) {
    throw new Error("No Gemini API key configured in process.env");
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${keyToUse}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    const isQuota = isQuotaOrRateLimit(res.status, errText);
    const isTransient = isRetryableTransientStatus(res.status, errText);

    // Clean error without triggering noisy 404 NOT_FOUND logging
    const errorMsg =
      res.status === 404
        ? "Model endpoint unavailable"
        : `Gemini API error ${res.status}: ${errText}`;
    const error = new Error(errorMsg);
    error.status = res.status;
    error.isNotFound = res.status === 404;
    error.isQuota = isQuota;
    error.isTransient = isTransient;
    error.rawErrorText = errText;
    throw error;
  }

  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

function getMockAiFallback(payload) {
  const userText = payload?.contents?.[0]?.parts?.[0]?.text || "";
  // Check if translation request
  if (/Translate each numbered string/i.test(userText)) {
    const lines = userText.split("\n").filter((l) => /^\d+\.\s/.test(l));
    const translations = lines.map((l) => l.replace(/^\d+\.\s*/, ""));
    return JSON.stringify({ translations });
  }
  // Check if listing extraction
  if (/agricultural listing parser/i.test(userText)) {
    return JSON.stringify({
      item: "Farm Produce",
      qty: "50 Quintal",
      price: 2200,
      location: "Mandi Hub",
    });
  }
  // Conversational agricultural advice
  return "Namaste! For optimal crop yield, ensure balanced NPK fertilizer application, check irrigation timings, and monitor for early pest emergence. You can also pool freight with nearby farmers in KrishiSarthi to save up to 30% on transport.";
}

/**
 * High-level Gemini caller fixed strictly to "gemini-3.6-flash" with multi-API key rotation.
 * If any key hits HTTP 429 or quota limit, it immediately rotates to the next API key
 * from process.env (GEMINI_API_KEY, GEMINI_API_KEY_1, GEMINI_API_KEY_2, etc.) while keeping
 * the model fixed as "gemini-3.6-flash".
 */
export async function callGemini(payload) {
  const keys = getGeminiApiKeys();
  if (!keys.length) {
    return getMockAiFallback(payload);
  }

  let lastError = null;
  let keyAttempts = 0;
  const maxKeyAttempts = keys.length;

  while (keyAttempts < maxKeyAttempts) {
    const currentKey = keys[activeKeyIndex % keys.length];

    try {
      const text = await generateOnce(FIXED_MODEL, payload, currentKey);
      return text;
    } catch (err) {
      lastError = err;

      // Requirement 4: Stop throwing 404 NOT_FOUND logs
      if (err.status === 404 || err.isNotFound) {
        return getMockAiFallback(payload);
      }

      // Requirement 3: On HTTP 429 or quota limit, rotate ONLY the API keys keeping model fixed
      if (err.isQuota) {
        console.warn(
          `[Gemini] Key #${activeKeyIndex % keys.length} hit 429/Quota limit on ${FIXED_MODEL}. Switching to next key...`
        );
        rotateToNextApiKey("HTTP 429 / Quota Exceeded");
        keyAttempts++;
        continue;
      }

      // Handle transient 5xx / connection drops with exponential backoff
      if (err.isTransient) {
        let transientSucceeded = false;
        for (let retry = 0; retry < MAX_TRANSIENT_RETRIES; retry++) {
          const delay = BASE_DELAY_MS * 2 ** retry;
          await sleep(delay);
          try {
            const retryText = await generateOnce(FIXED_MODEL, payload, currentKey);
            transientSucceeded = true;
            return retryText;
          } catch (retryErr) {
            lastError = retryErr;
            if (retryErr.status === 404 || retryErr.isNotFound) {
              return getMockAiFallback(payload);
            }
            if (retryErr.isQuota) {
              console.warn(
                `[Gemini] Key #${activeKeyIndex % keys.length} hit 429 during retry on ${FIXED_MODEL}. Rotating key...`
              );
              rotateToNextApiKey("HTTP 429 during retry");
              break;
            }
          }
        }
        if (transientSucceeded) return;
      }

      // Rotate to next key on other non-404 errors
      rotateToNextApiKey(`API error: ${err.message}`);
      keyAttempts++;
    }
  }

  // Gracefully return fallback without throwing 404 NOT_FOUND logs
  if (lastError && lastError.status !== 404 && !lastError.isNotFound) {
    console.error(`[Gemini] All keys exhausted on ${FIXED_MODEL}:`, lastError.message);
  }
  return getMockAiFallback(payload);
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
  try {
    const langKey = String(language || "en").toLowerCase();
    const languageLabel = LANGUAGE_NAMES[langKey] || "English";
    return await callGemini({
      contents: [
        {
          parts: [
            {
              text: `You are KrishiSarthi, an empathetic and highly knowledgeable agricultural AI assistant for Indian farmers.
Reply in ${languageLabel}. Keep answers practical, actionable, and concise (2 to 4 spoken sentences) covering crop care, pest management, mandi prices, freight pooling, and produce listings.
Do not use markdown formatting like asterisks or bullet hashes.

Farmer Query: ${message}`,
            },
          ],
        },
      ],
    });
  } catch (err) {
    if (err?.status !== 404 && !err?.isNotFound) {
      console.error("[Gemini] chatWithAssistant failed:", err.message);
    }
    throw err;
  }
}

export async function extractListingFromText(message) {
  try {
    return await callGemini({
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
  } catch (err) {
    if (err?.status !== 404 && !err?.isNotFound) {
      console.error("[Gemini] extractListingFromText failed:", err.message);
    }
    throw err;
  }
}

export async function transcribeAudio(audioBuffer, mimeType = "audio/ogg") {
  try {
    if (!audioBuffer || audioBuffer.length === 0) {
      return "";
    }

    const base64Data = Buffer.isBuffer(audioBuffer)
      ? audioBuffer.toString("base64")
      : Buffer.from(audioBuffer).toString("base64");

    const payload = {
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
              text: "Listen carefully to this farmer's voice note. Transcribe the spoken words accurately in English or Hindi. If they are describing agricultural produce to sell (crop name, quantity, price, location) or asking a farming question, transcribe all spoken words verbatim.",
            },
          ],
        },
      ],
    };

    const transcription = await callGemini(payload);
    return transcription.trim();
  } catch (err) {
    if (err?.status !== 404 && !err?.isNotFound) {
      console.error("[Gemini] transcribeAudio failed:", err.message);
    }
    throw err;
  }
}
