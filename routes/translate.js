import { Router } from "express";
import { callGemini, isGeminiConfigured } from "../services/geminiService.js";

const router = Router();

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

function invalidProviderResponse(message = "Gemini returned an invalid translation response") {
  const error = new Error(message);
  error.code = "invalid_provider_response";
  return error;
}

function parseTranslations(rawResponse, expectedCount, originals) {
  const cleaned = String(rawResponse || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  if (!cleaned) throw invalidProviderResponse();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1) throw invalidProviderResponse();
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw invalidProviderResponse();
    }
  }

  if (!Array.isArray(parsed?.translations) || parsed.translations.length !== expectedCount) {
    throw invalidProviderResponse("Gemini returned the wrong number of translations");
  }
  if (!parsed.translations.every((entry) => typeof entry === "string")) {
    throw invalidProviderResponse("Gemini returned a non-string translation");
  }
  if (parsed.translations.some((entry, index) => originals[index] && !entry.trim())) {
    throw invalidProviderResponse("Gemini returned an empty translation");
  }
  return parsed.translations;
}

router.post(["/", "/translate"], async (req, res) => {
  const configured = isGeminiConfigured();
  const { targetLanguage, texts, text } = req.body || {};
  const items = Array.isArray(texts)
    ? texts.map((item) => String(item ?? ""))
    : text
      ? [String(text)]
      : [];

  if (typeof targetLanguage !== "string" || !targetLanguage.trim() || items.length === 0) {
    return res.status(400).json({
      success: false,
      error: "Missing targetLanguage or texts",
      code: "invalid_request",
      configured,
    });
  }
  if (items.length > 100 || items.some((item) => item.length > 5000)) {
    return res.status(400).json({
      success: false,
      error: "A maximum of 100 texts of 5000 characters each is supported",
      code: "invalid_request",
      configured,
    });
  }
  if (!configured) {
    return res.status(503).json({
      success: false,
      error: "Translation is unavailable because Gemini is not configured",
      code: "not_configured",
      configured: false,
    });
  }

  const cleanTarget = targetLanguage.trim();
  const languageLabel = LANGUAGE_NAMES[cleanTarget.toLowerCase()] || cleanTarget;
  const numbered = items.map((item, index) => `${index + 1}. ${item}`).join("\n");
  const prompt = `You are translating KrishiSarthi UI strings for Indian farmers.
Translate each numbered string into ${languageLabel} (${cleanTarget}).
Keep proper nouns, crop names, currency symbols, numbers, and HTML tags unchanged.
Return ONLY valid JSON matching this schema (no markdown, no backticks):
{
  "translations": ["string1", "string2", ...]
}
Return translations in the same order and exact length as the input list. Never substitute the source text for an untranslated item.

Input:
${numbered}`;

  try {
    const rawResponse = await callGemini({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    });
    const translations = parseTranslations(rawResponse, items.length, items);
    return res.json({
      success: true,
      translations,
      translatedText: translations[0] || "",
      source: "gemini",
      configured: true,
    });
  } catch (error) {
    const notConfigured = error?.code === "not_configured";
    const status = notConfigured ? 503 : error?.code === "timeout" ? 504 : 502;
    return res.status(status).json({
      success: false,
      error: notConfigured
        ? "Translation is unavailable because Gemini is not configured"
        : error?.code === "invalid_provider_response"
          ? error.message
          : "Translation provider could not complete the request",
      code: notConfigured ? "not_configured" : error?.code || "provider_error",
      configured: notConfigured ? false : configured,
    });
  }
});

export default router;
