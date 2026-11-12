import { describe, expect, it } from 'vitest';
import { aiTextStream } from '../src/services/aiStream.js';

async function collect(response: Response) {
  let text = '';
  for await (const delta of aiTextStream(response)) text += delta;
  return text;
}
function splitResponse(text: string) {
  const bytes = new TextEncoder().encode(text);
  let pos = 0;
  return new Response(new ReadableStream({ pull(controller) {
    if (pos === bytes.length) controller.close();
    else controller.enqueue(bytes.slice(pos, ++pos));
  } }), { headers: { 'content-type': 'text/event-stream' } });
}

describe('AI provider streams', () => {
  it('decodes split UTF-8, CRLF, multiline SSE and ignores private reasoning', async () => {
    const source = ': heartbeat\r\nevent: message\r\ndata: {"choices":[{\r\ndata: "delta":{"reasoning_content":"SECRET","content":"Привет 👋"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"!"},"finish_reason":"stop"}]}\r\n\r\n';
    expect(await collect(splitResponse(source))).toBe('Привет 👋!');
  });
  it.each([
    'data: {"choices":[{"delta":{"content":"Начало"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Начало"},"finish_reason":"length"}]}\n\n',
    'data: {"choices":[{"delta":{"content":"   "}}]}\n\ndata: [DONE]\n\n',
    'data: {"error":{"message":"upstream rejected"}}\n\n',
    'data: {"choices":[{"delta":{"content":123}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"' + 'x'.repeat(2001) + '"}}]}\n\ndata: [DONE]\n\n',
    'data: ' + 'x'.repeat(65_537),
  ])('rejects incomplete, empty, malformed or oversized output', async source => {
    await expect(collect(new Response(source))).rejects.toThrow();
  });
  it('accepts JSON fallback, requires complete valid text and bounds bytes', async () => {
    const response = (choice: unknown) => new Response(JSON.stringify({ choices: [choice] }), { headers: { 'content-type': 'application/json' } });
    expect(await collect(response({ message: { content: 'Готово' }, finish_reason: 'stop' }))).toBe('Готово');
    await expect(collect(response({ message: { content: 'Часть' }, finish_reason: 'length' }))).rejects.toThrow();
    await expect(collect(response({ message: { content: ' ' } }))).rejects.toThrow();
    await expect(collect(response({ message: { content: 'x'.repeat(1_000_001) } }))).rejects.toThrow();
  });
  it('cancels the provider immediately on completion instead of awaiting socket EOF', async () => {
    let cancelled = false;
    const stream = new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Ответ"},"finish_reason":"stop"}]}\n\n'));
    }, cancel() { cancelled = true; } });
    expect(await collect(new Response(stream))).toBe('Ответ');
    expect(cancelled).toBe(true);
  });
});
