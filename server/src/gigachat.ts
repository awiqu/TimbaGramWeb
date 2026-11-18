import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import { Readable } from 'node:stream';
import tls from 'node:tls';
import { config } from './config.js';

/**
 * GigaChat (Sber) — the same API the PupsoBank VK bot uses (gigachat_command.py).
 * Sber signs its endpoints with the "Russian Trusted Root CA" of the Ministry of Digital
 * Development, which is missing from the standard trust store. By the owner's choice this works
 * like the bot (verify=False): without GIGACHAT_CA_FILE the certificate of these two Sber hosts is
 * not checked. With GIGACHAT_CA_FILE set, that root is trusted and certificates are verified.
 */
const OAUTH_URL = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
const CHAT_URL = 'https://gigachat.devices.sberbank.ru/api/v1/chat/completions';

let agent: https.Agent | null = null;
function getAgent(): https.Agent {
  if (agent) return agent;
  const extra = config.gigachatCaFile ? fs.readFileSync(config.gigachatCaFile, 'utf8') : null;
  agent = extra
    ? new https.Agent({ keepAlive: true, ca: [...tls.rootCertificates, extra] })
    : new https.Agent({ keepAlive: true, rejectUnauthorized: false });
  return agent;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const gigachatAvailable = () => !!config.gigachatKey;

export class GigaChatHttpError extends Error {
  constructor(readonly status: number) {
    super(`GigaChat HTTP ${status}`);
  }
}

function request(
  url: string, headers: Record<string, string>, body: string, timeoutMs: number, signal?: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST', agent: getAgent(), signal,
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
    }, res => {
      const status = res.statusCode ?? 502;
      if (status !== 200) {
        res.destroy();
        reject(new GigaChatHttpError(status));
        return;
      }
      const stream = Readable.toWeb(res, {
        strategy: { highWaterMark: res.readableHighWaterMark, size: (chunk: Buffer) => chunk.byteLength },
      }) as ReadableStream<Uint8Array>;
      resolve(new Response(stream, { headers: { 'Content-Type': res.headers['content-type'] ?? '' } }));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('GigaChat timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

let token: { value: string; expiresAt: number } | null = null;

async function getToken(signal?: AbortSignal): Promise<string> {
  if (token && token.expiresAt - 60_000 > Date.now()) return token.value;
  // like the bot: the key is "client_id:secret"; an already encoded key is passed as is
  const key = config.gigachatKey;
  const basic = key.includes(':') ? Buffer.from(key).toString('base64') : key;
  const res = await request(
    OAUTH_URL,
    {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      RqUID: crypto.randomUUID(),
      Authorization: `Basic ${basic}`,
    },
    `scope=${encodeURIComponent(config.gigachatScope)}`,
    10_000,
    signal,
  );
  const json = await res.json() as { access_token?: unknown; expires_at?: unknown } | null;
  if (typeof json?.access_token !== 'string' || !json.access_token) throw new Error('Invalid GigaChat access token');
  token = { value: json.access_token, expiresAt: Number(json.expires_at) || Date.now() + 25 * 60_000 };
  return token.value;
}

async function completeGigaChat(messages: ChatMessage[], maxTokens: number, stream: boolean, signal?: AbortSignal): Promise<Response> {
  if (!gigachatAvailable()) throw new Error('GigaChat is not configured');
  const body = JSON.stringify({ model: 'GigaChat', messages, temperature: 0.7, max_tokens: maxTokens, stream });
  const send = (accessToken: string) => request(
    CHAT_URL,
    {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: stream ? 'text/event-stream, application/json' : 'application/json',
    },
    body,
    30_000,
    signal,
  );
  const accessToken = await getToken(signal);
  try {
    return await send(accessToken);
  } catch (error) {
    if (!(error instanceof GigaChatHttpError) || error.status !== 401) throw error;
    if (token?.value === accessToken) token = null;
    return send(await getToken(signal));
  }
}

export function streamGigaChat(messages: ChatMessage[], maxTokens: number, signal: AbortSignal): Promise<Response> {
  return completeGigaChat(messages, maxTokens, true, signal);
}

/** One completion for support. */
export async function askGigaChat(messages: ChatMessage[], maxTokens = 512): Promise<string> {
  const res = await completeGigaChat(messages, maxTokens, false);
  const json = await res.json() as { choices?: { message?: { content?: unknown } }[] } | null;
  const answer = json?.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw new Error('Empty GigaChat response');
  return answer.trim();
}
