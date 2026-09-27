import { config } from './config.js';
import type { ChatMessage } from './gigachat.js';

/** polza.ai — an OpenAI compatible API; УмныйТим answers through it. */
export const polzaAvailable = () => !!config.polzaKey;

export interface Completion {
  text: string;
  /** output tokens, as billed by the provider */
  outputTokens: number;
  /** the answer hit max_tokens */
  truncated: boolean;
}

export async function complete(messages: ChatMessage[], maxTokens: number): Promise<Completion> {
  const res = await fetch(`${config.polzaBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.polzaKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.polzaModel, messages, max_tokens: maxTokens, temperature: 0.7 }),
    signal: AbortSignal.timeout(120_000),
  });
  const json = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string }; finish_reason?: string }[];
    usage?: { completion_tokens?: number };
  } | null;
  const choice = json?.choices?.[0];
  const text = choice?.message?.content;
  if (!res.ok || typeof text !== 'string') throw new Error(`polza ${res.status}`);
  // without a usage report count ~3 characters per token, never less than the text suggests
  const reported = Number(json?.usage?.completion_tokens);
  const outputTokens = Number.isFinite(reported) && reported >= 0 ? reported : Math.ceil(text.length / 3);
  return { text: text.trim(), outputTokens, truncated: choice?.finish_reason === 'length' };
}
