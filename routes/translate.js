import { Router } from "express";
import { callGemini } from "../services/geminiService.js";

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

router.post(["/", "/translate"], async (req, res) => {
  try {
    const { targetLanguage, texts, text } = req.body || {};

    // Support both single text or array of texts
    const items = Array.isArray(texts)
      ? texts.map((t) => String(t ?? ""))
      : text
      ? [String(text)]
      : [];

    if (!targetLanguage || items.length === 0) {
      return res.status(400).json({
        error: "Missing targetLanguage or texts",
      });
    }

    const languageLabel =
      LANGUAGE_NAMES[String(targetLanguage).toLowerCase()] || targetLanguage;

    // Numbered list generation for better LLM precision
    const numbered = items
      .map((item, i) => `${i + 1}. ${item}`)
      .join("\n");

    const prompt = `You are translating KrishiSarthi UI strings for Indian farmers.
Translate each numbered string into ${languageLabel} (${targetLanguage}).
Keep proper nouns, crop names, currency symbols, numbers, and HTML tags unchanged.
Return ONLY valid JSON matching this schema (no markdown, no backticks):
{
  "translations": ["string1", "string2", ...]
}
Return translations in the same order and length as the input list.

Input:
${numbered}`;

    const rawResponse = await callGemini({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
      },
    });

    let cleaned = String(rawResponse || "")
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();

    let parsed = { translations: [] };
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start !== -1 && end !== -1) {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      }
    }

    let translations = Array.isArray(parsed?.translations)
      ? parsed.translations.map((t) => String(t ?? ""))
      : [];

    // Fallback: If length mismatches, merge translated ones with originals
    if (translations.length !== items.length) {
      translations = items.map((original, i) => translations[i] || original);
    }

    res.json({
      translations,
      translatedText: translations[0] || "",
    });
  } catch (error) {
    console.warn("Translation route fallback:", error.message);
    // Return original items on error so the frontend never breaks
    const fallbackItems = Array.isArray(req.body?.texts) ? req.body.texts : [req.body?.text || ""];
    res.json({ translations: fallbackItems, translatedText: fallbackItems[0] || "" });
  }
});

export default router;
