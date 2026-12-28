// Bounded AI contextual text backfill generator for Edra V9 fixtures.
//
// Safety contract:
//   - Generates ONLY contextual text (`concern_message`, `announcement_body`, `academic_note`) AFTER deterministic
//     V9 records exist.
//   - NEVER generates attendance, payments, exams, roles, memberships, UUIDs/IDs, dates, statuses, or relational structure.
//   - NEVER writes to the database; outputs a reviewable JSON text payload strictly validated for schema & redaction safety.
//   - Uses GOOGLE_GENERATIVE_AI_API_KEY and GOOGLE_GENERATIVE_AI_MODEL (default: gemma-4-31b-it) via native fetch,
//     never printing or logging the API key. Works offline with deterministic fallback templates without any key.

import { buildOfflineTextPayload } from "./compiler.mjs";
import {
  TEXT_LIMITS,
  V9_TEXT_PAYLOAD_SCHEMA,
  V9_TEXT_PAYLOAD_SCHEMA_VERSION,
  checkTextSafety,
  validateV9TextPayload,
} from "./schema.mjs";

export const DEFAULT_GOOGLE_MODEL = "gemma-4-31b-it";
export const DEFAULT_TIMEOUT_MS = 60_000;
const MODEL_NAME_PATTERN = /^[a-zA-Z0-9._-]{2,80}$/;

/** Resolves model configuration from env without exposing the API key in returned summaries. */
export function resolveModelConfig(env = process.env) {
  const apiKey = typeof env.GOOGLE_GENERATIVE_AI_API_KEY === "string" ? env.GOOGLE_GENERATIVE_AI_API_KEY.trim() : "";
  const rawModel = typeof env.GOOGLE_GENERATIVE_AI_MODEL === "string" ? env.GOOGLE_GENERATIVE_AI_MODEL.trim() : "";
  const model = rawModel || DEFAULT_GOOGLE_MODEL;
  if (!MODEL_NAME_PATTERN.test(model)) {
    throw new Error("GOOGLE_GENERATIVE_AI_MODEL must be a valid model identifier (e.g. gemma-4-31b-it).");
  }
  return {
    apiKey,
    hasApiKey: apiKey.length > 0,
    model,
  };
}

/**
 * Builds the redacted, chronological context prompt for bounded text generation.
 * Refuses to send any prompt context that fails redaction safety checks (UUIDs, phones, emails, secrets).
 */
export function buildTextGenerationPrompt({ fixtureKey, horizon, textSlots, promptNote = "" }) {
  const safeSlots = textSlots.map((slot) => ({
    slotKey: slot.slotKey,
    kind: slot.kind,
    expectsCorrection: Boolean(slot.expectsCorrection),
    maxLength: slot.kind === "concern_message"
      ? TEXT_LIMITS.concernMessage
      : slot.kind === "academic_note"
        ? TEXT_LIMITS.academicNote
        : TEXT_LIMITS.announcementBody,
    chronology: slot.chronology,
    context: slot.context,
  }));

  const serializedContext = JSON.stringify({
    fixtureKey,
    effectiveDate: horizon.referenceDate,
    historyThroughDate: horizon.historyThroughDate,
    timezone: horizon.timezone,
    academicYear: {
      startsOn: horizon.academicYear.startsOn,
      endsOn: horizon.academicYear.endsOn,
    },
    slots: safeSlots,
  }, null, 2);

  // Defense in depth: ensure no raw UUID, phone, email, or secret is ever shipped in the outbound prompt.
  const promptSafety = checkTextSafety(serializedContext, "prompt.context");
  if (promptSafety.length > 0) {
    throw new Error(`Refused to send unredacted prompt context (${promptSafety.map((i) => i.code).join(", ")}).`);
  }

  const extra = promptNote?.trim() ? `\nAdditional style note: ${promptNote.trim().slice(0, 300)}\n` : "";
  return [
    "You are generating realistic, concise contextual English text for an educational academy development fixture (Edra V9).",
    "",
    "STRICT BOUNDARIES:",
    "- Generate ONLY text fields for the exact slotKey entries listed below (concern_message, announcement_body, academic_note).",
    "- NEVER output or invent IDs, UUIDs, dates, statuses, roles, memberships, attendance, payments, coupons, exams, scores, SQL, or HTML.",
    "- NEVER include phone numbers, email addresses, API keys, passwords, tokens, or real personal data.",
    "- Ground every message, announcement, and note in the provided effectiveDate, historyThroughDate, chronological order (priorMessages), role, and topicHint.",
    "- Concern replies must naturally follow the priorMessages sequence in chronological order.",
    "- Announcement slots MUST include `title` (<= 150 chars) and `text` (<= 5000 chars); if `expectsCorrection` is true, ALSO include `correctionTitle` and `correctionBody`.",
    "- Concern message and academic note slots MUST include ONLY `{ slotKey, kind, text }`.",
    extra,
    "Return ONLY one valid JSON object matching this exact top-level shape (no markdown commentary outside JSON):",
    JSON.stringify({
      schema: V9_TEXT_PAYLOAD_SCHEMA,
      schemaVersion: V9_TEXT_PAYLOAD_SCHEMA_VERSION,
      fixtureKey,
      slots: [
        { slotKey: "announcement:example", kind: "announcement_body", title: "...", text: "..." },
        { slotKey: "concern:example:msg-01", kind: "concern_message", text: "..." },
        { slotKey: "note:example", kind: "academic_note", text: "..." },
      ],
    }),
    "",
    "DETERMINISTIC CHRONOLOGICAL CONTEXT (read-only):",
    serializedContext,
  ].join("\n");
}

/** Extracts raw JSON from a model reply, tolerating optional markdown JSON fences. */
export function extractJsonFromModelOutput(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Model returned an empty text payload.");
  }
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through to clean error
      }
    }
    throw new Error("Model output is not valid JSON.");
  }
}

/**
 * Generates a bounded V9 contextual text payload for already-compiled deterministic records.
 *   - `mode: "offline"`: deterministic offline fallback templates, zero network, no API key required.
 *   - `mode: "model"`: calls Google Generative Language API (`gemma-4-31b-it` by default) and strictly validates
 *     schema + slot coverage + safety/redaction rules before returning.
 */
export async function generateV9TextPayload({
  compiled,
  mode = "model",
  env = process.env,
  promptNote = "",
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetcher = fetch,
}) {
  if (!compiled?.textSlots?.length || !compiled?.metadata?.horizon) {
    throw new Error("Deterministic V9 records must be compiled before generating contextual text.");
  }

  const { fixtureKey, metadata, textSlots } = compiled;
  const { horizon } = metadata;

  if (mode === "offline") {
    const payload = buildOfflineTextPayload({ fixtureKey, horizon, textSlots });
    const check = validateV9TextPayload(payload, textSlots);
    if (!check.valid) {
      throw new Error(`Offline fallback text payload failed validation: ${check.errors.map((e) => `${e.path}: ${e.message}`).join("; ")}`);
    }
    return {
      payload,
      mode: "offline",
      model: null,
      durationMs: 0,
      usage: null,
    };
  }

  if (mode !== "model") {
    throw new Error(`Unknown text generation mode "${mode}"; expected "model" or "offline".`);
  }

  const { apiKey, hasApiKey, model } = resolveModelConfig(env);
  if (!hasApiKey) {
    throw new Error(
      "GOOGLE_GENERATIVE_AI_API_KEY is required for model-assisted text generation. Set it in web/.env.local or pass --offline to use deterministic fallback templates.",
    );
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300_000) {
    throw new Error("--timeout-ms must be an integer between 1000 and 300000.");
  }

  const prompt = buildTextGenerationPrompt({ fixtureKey, horizon, textSlots, promptNote });
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const started = Date.now();

  let reply;
  try {
    reply = await fetcher(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4,
          maxOutputTokens: 4096,
        },
      }),
    });
  } catch (error) {
    const reason = error?.name === "TimeoutError" ? `timed out after ${timeoutMs}ms` : "network request failed";
    throw new Error(`Google Generative AI request (${model}) ${reason}.`);
  }

  if (!reply.ok) {
    const hint = reply.status === 429
      ? " (quota or rate limit)"
      : reply.status === 401 || reply.status === 403
        ? " (check API key permissions)"
        : "";
    throw new Error(`Google Generative AI (${model}) returned HTTP ${reply.status}${hint}.`);
  }

  let body;
  try {
    body = await reply.json();
  } catch {
    throw new Error(`Google Generative AI (${model}) returned a non-JSON HTTP response.`);
  }

  const candidate = body?.candidates?.[0];
  if (!candidate) {
    throw new Error(`Google Generative AI (${model}) returned no completion candidates.`);
  }
  if (candidate.finishReason && candidate.finishReason !== "STOP") {
    throw new Error(`Google Generative AI (${model}) did not finish cleanly (finishReason: ${candidate.finishReason}).`);
  }

  const rawText = (candidate.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("");

  const parsed = extractJsonFromModelOutput(rawText);

  // Attach authoritative horizon and provenance metadata (never trusted from the model).
  const normalized = {
    schema: parsed?.schema,
    schemaVersion: parsed?.schemaVersion,
    fixtureKey: parsed?.fixtureKey,
    horizon: {
      referenceDate: horizon.referenceDate,
      historyThroughDate: horizon.historyThroughDate,
      timezone: horizon.timezone,
      source: horizon.source,
    },
    provenance: {
      mode: "model",
      model,
    },
    slots: parsed?.slots,
  };

  const validation = validateV9TextPayload(normalized, textSlots);
  if (!validation.valid) {
    const detail = validation.errors.slice(0, 8).map((e) => `${e.path} [${e.code}]: ${e.message}`).join("; ");
    throw new Error(`Model text payload failed strict validation (${validation.errors.length} issue(s)): ${detail}`);
  }
  if (normalized.fixtureKey !== fixtureKey) {
    throw new Error(`Model text payload fixtureKey "${normalized.fixtureKey}" does not match "${fixtureKey}".`);
  }

  return {
    payload: normalized,
    mode: "model",
    model,
    durationMs: Date.now() - started,
    usage: {
      inputTokens: body.usageMetadata?.promptTokenCount ?? null,
      outputTokens: body.usageMetadata?.candidatesTokenCount ?? null,
      thinkingTokens: body.usageMetadata?.thoughtsTokenCount ?? null,
    },
  };
}
