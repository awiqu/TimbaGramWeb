/** Accept either an API root or a complete OpenAI-compatible operation URL. */
export function openAiEndpoint(configured: string, operation: 'audio/transcriptions' | 'chat/completions'): string {
  const url = new URL(configured.trim());
  const root = url.pathname.replace(/\/+$/, '').replace(/\/(?:audio\/transcriptions|chat\/completions)$/, '');
  url.pathname = `${root}/${operation}`;
  url.hash = '';
  return url.toString();
}
