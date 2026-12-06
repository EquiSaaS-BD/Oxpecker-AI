/**
 * Voice "brain" — the ONE LLM call per turn that understands the caller and
 * drafts the conversational part of the reply.
 *
 * It reuses the platform's EXISTING providers and env config (same keys and
 * validity rules as /api/ai/chat): Azure OpenAI first, then Groq, then Gemini.
 * Structured facts the assistant speaks (doctor names, fees, booking) are
 * NEVER produced here — they come from doctor-search.ts in conversation.ts.
 *
 * MEASURED on the provisioned Azure deployment (gpt-5-mini):
 *   reasoning_effort "low"      4.0–4.3 s   (128–256 reasoning tokens)
 *   reasoning_effort "minimal"  1.9–2.7 s   (0 reasoning tokens, same quality)
 *   no reasoning param          3.9–5.0 s and ALL output tokens consumed by
 *                               reasoning → empty reply
 *   temperature                 HTTP 400 on gpt-5-mini
 * So the request shape is resolved from the API's own error responses instead
 * of guessing from the deployment's name (a custom deployment name hosting a
 * reasoning model used to return 400 → brain silently dead).
 */
import { fetchWithTimeout, VOICE_LIMITS } from "./limits";

export interface BrainMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface BrainUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface BrainResult<T> {
  json: T;
  raw: string;
  provider: string;
  ms: number;
  usage: BrainUsage;
}

/** Extract the first balanced JSON object from a model reply (tolerates fences). */
export function parseJsonObject(text: string): any | null {
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function looksReasoning(name: string): boolean {
  return /(^|[^a-z0-9])(gpt-5|o1|o3|o4)([^a-z0-9]|$)|reasoning/i.test(name);
}

// --- Azure OpenAI -----------------------------------------------------------

interface ResolvedAzureParams {
  reasoning_effort?: string;
  temperature?: number;
  tokensField: "max_completion_tokens" | "max_tokens";
}

let azureParams: ResolvedAzureParams | null = null;

async function azureChat(
  messages: BrainMessage[],
  maxTokens: number,
  timeoutMs: number
): Promise<{ content: string; usage: BrainUsage; status400?: string }> {
  if (!process.env.AZURE_OPENAI_API_KEY || !process.env.AZURE_OPENAI_ENDPOINT) {
    throw new Error("Azure OpenAI not configured");
  }
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT.replace(/\/+$/, "");
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || "gpt-5-mini";
  const apiVersion = process.env.AZURE_OPENAI_API_VERSION || "2024-08-01-preview";
  const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
  const effort = process.env.VOICE_LLM_REASONING_EFFORT || "minimal";
  if (!azureParams) {
    azureParams = looksReasoning(deployment)
      ? { reasoning_effort: effort, tokensField: "max_completion_tokens" }
      : { temperature: 0.3, tokensField: "max_tokens" };
  }
  const call = async () => {
    const p = azureParams!;
    // Reasoning tokens count toward the cap, so leave headroom for them.
    const tokens = p.reasoning_effort ? maxTokens + 500 : maxTokens;
    // Only the resolved sampling params go on the wire (not tokensField).
    const sampling: Record<string, unknown> = {
      ...(p.reasoning_effort ? { reasoning_effort: p.reasoning_effort } : { temperature: p.temperature }),
    };
    return fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "api-key": process.env.AZURE_OPENAI_API_KEY as string, "Content-Type": "application/json" },
        body: JSON.stringify({ messages, [p.tokensField]: tokens, ...sampling }),
      },
      timeoutMs
    );
  };
  let res = await call();
  if (res.status === 400) {
    // Resolve the request shape from the API's own complaint, once.
    const errText = await res.text().catch(() => "");
    const p = azureParams!;
    let fixed = false;
    if (/temperature/i.test(errText)) {
      azureParams = { reasoning_effort: effort, tokensField: p.tokensField };
      fixed = true;
    } else if (/reasoning_effort/i.test(errText)) {
      azureParams = { temperature: 0.3, tokensField: p.tokensField };
      fixed = true;
    } else if (/max_completion_tokens/i.test(errText)) {
      azureParams = { ...p, tokensField: "max_tokens" };
      fixed = true;
    } else if (/max_tokens/i.test(errText)) {
      azureParams = { ...p, tokensField: "max_completion_tokens" };
      fixed = true;
    }
    if (fixed) res = await call();
  }
  if (!res.ok) throw new Error(`Azure OpenAI ${res.status}`);
  const data: any = await res.json();
  const usage = data?.usage || {};
  return {
    content: data?.choices?.[0]?.message?.content || "",
    usage: { inputTokens: usage.prompt_tokens || 0, outputTokens: usage.completion_tokens || 0 },
  };
}

// --- Fallbacks (same env validity rules as /api/ai/chat) -------------------

function hasGroq(): boolean {
  const k = process.env.GROQ_API_KEY || "";
  return k.startsWith("gsk_") && k.length > 20 && !k.includes("placeholder");
}

function hasGemini(): boolean {
  const k = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  return k.startsWith("AIzaSy") && k.length > 20 && !k.includes("placeholder");
}

async function openAiCompatibleChat(
  url: string,
  headers: Record<string, string>,
  model: string,
  temperature: number,
  messages: BrainMessage[],
  maxTokens: number,
  timeoutMs: number
): Promise<{ content: string; usage: BrainUsage }> {
  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
    },
    timeoutMs
  );
  if (!res.ok) throw new Error(`Provider ${res.status}`);
  const data: any = await res.json();
  const usage = data?.usage || {};
  return {
    content: data?.choices?.[0]?.message?.content || "",
    usage: { inputTokens: usage.prompt_tokens || 0, outputTokens: usage.completion_tokens || 0 },
  };
}

/** Names of the providers that would be tried — for diagnostics only. */
export function brainProviderChain(): string[] {
  const chain: string[] = [];
  if (process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_ENDPOINT) chain.push("azure");
  if (hasGroq()) chain.push("groq");
  if (hasGemini()) chain.push("gemini");
  return chain;
}

/**
 * One structured completion. Tries the configured providers in order and
 * returns the first reply that parses as a JSON object; null when every
 * provider fails (the caller then falls back to a deterministic reply and
 * says so honestly).
 */
export async function askBrainJson<T>(
  messages: BrainMessage[],
  opts: { maxTokens?: number; timeoutMs?: number } = {}
): Promise<BrainResult<T> | null> {
  const maxTokens = opts.maxTokens ?? VOICE_LIMITS.maxReplyTokens;
  const timeoutMs = opts.timeoutMs ?? VOICE_LIMITS.llmTimeoutMs;
  const t0 = Date.now();

  const attempts: Array<{ name: string; run: () => Promise<{ content: string; usage: BrainUsage }> }> = [];
  if (process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_ENDPOINT) {
    attempts.push({ name: "azure", run: () => azureChat(messages, maxTokens, timeoutMs) });
  }
  if (hasGroq()) {
    attempts.push({
      name: "groq",
      run: () =>
        openAiCompatibleChat(
          "https://api.groq.com/openai/v1/chat/completions",
          { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
          process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
          0.3,
          messages,
          maxTokens,
          timeoutMs
        ),
    });
  }
  if (hasGemini()) {
    attempts.push({
      name: "gemini",
      run: () =>
        openAiCompatibleChat(
          "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
          { Authorization: `Bearer ${process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY}` },
          process.env.GEMINI_MODEL || "gemini-2.0-flash",
          0.25,
          messages,
          maxTokens,
          timeoutMs
        ),
    });
  }

  for (const a of attempts) {
    try {
      const { content, usage } = await a.run();
      const json = parseJsonObject(content);
      if (json && typeof json === "object") {
        return { json: json as T, raw: content, provider: a.name, ms: Date.now() - t0, usage };
      }
      console.warn(`[Oxpecker Voice] brain provider ${a.name} returned non-JSON`);
    } catch (err) {
      console.warn(
        `[Oxpecker Voice] brain provider ${a.name} failed: ${err instanceof Error ? err.message : err}`
      );
    }
  }
  return null;
}
