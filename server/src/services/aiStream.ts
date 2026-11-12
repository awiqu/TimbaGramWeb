import { MAX_AI_TEXT_LENGTH } from '@timba/shared';

/** Bound provider output, ignore reasoning tokens, and require a complete text answer. */
export async function* aiTextStream(response: Response): AsyncGenerator<string> {
  if (!response.body) throw new Error('missing body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const maxBytes = 1_000_000, maxEvent = 65_536;
  let bytes = 0, length = 0;
  try {
    if (response.headers.get('content-type')?.includes('application/json')) {
      const parts: Uint8Array[] = [];
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > maxBytes) throw new Error('response too large');
        parts.push(part.value);
      }
      const json = JSON.parse(Buffer.concat(parts).toString('utf8')) as { choices?: { message?: { content?: unknown }; finish_reason?: string }[] };
      const choice = json.choices?.[0], text = choice?.message?.content;
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_AI_TEXT_LENGTH || (choice?.finish_reason && choice.finish_reason !== 'stop')) throw new Error('incomplete answer');
      yield text;
      return;
    }

    let buffer = '', event: string[] = [], eventLength = 0, completed = false, nonempty = false;
    function parseEvent() {
      if (!event.length) return null;
      const data = event.join('\n'); event = []; eventLength = 0;
      if (data === '[DONE]') { completed = true; return null; }
      const parsed = JSON.parse(data) as { choices?: { delta?: { content?: unknown }; finish_reason?: string }[]; error?: unknown };
      if (parsed.error) throw new Error('provider error');
      const choice = parsed.choices?.[0], delta = choice?.delta?.content;
      if (delta != null && typeof delta !== 'string') throw new Error('invalid content');
      if (choice?.finish_reason) {
        if (choice.finish_reason !== 'stop') throw new Error('truncated answer');
        completed = true;
      }
      if (typeof delta !== 'string' || !delta) return null;
      length += delta.length; nonempty ||= !!delta.trim();
      if (length > MAX_AI_TEXT_LENGTH) throw new Error('answer too long');
      return delta;
    }
    while (!completed) {
      const part = await reader.read();
      bytes += part.value?.byteLength ?? 0;
      if (bytes > maxBytes) throw new Error('response too large');
      buffer += decoder.decode(part.value, { stream: !part.done });
      if (part.done) buffer += '\n\n';
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end).replace(/\r$/, ''); buffer = buffer.slice(end + 1);
        if (!line) {
          const delta = parseEvent();
          if (delta) yield delta;
          if (completed) break;
        } else if (line.startsWith('data:')) {
          const data = line.slice(5).replace(/^ /, '');
          eventLength += data.length;
          if (eventLength > maxEvent) throw new Error('event too large');
          event.push(data);
        }
      }
      if (buffer.length > maxEvent) throw new Error('line too large');
      if (part.done) break;
    }
    if (!completed || !nonempty) throw new Error('incomplete answer');
  } finally {
    await reader.cancel().catch(() => {});
  }
}
