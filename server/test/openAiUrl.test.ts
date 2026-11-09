import { expect, it } from 'vitest';
import { openAiEndpoint } from '../src/services/openAiUrl.js';

it.each([
  ['https://provider.example/v1', 'https://provider.example/v1'],
  ['https://provider.example/v1/', 'https://provider.example/v1'],
  ['https://provider.example/v1/audio/transcriptions', 'https://provider.example/v1'],
  ['https://provider.example/v1/audio/transcriptions/', 'https://provider.example/v1'],
  ['https://provider.example/openai/v1/audio/transcriptions', 'https://provider.example/openai/v1'],
  ['https://provider.example/api/v1/chat/completions', 'https://provider.example/api/v1'],
  ['http://127.0.0.1:3008', 'http://127.0.0.1:3008'],
])('derives chat and voice endpoints from %s', (input, root) => {
  expect(openAiEndpoint(input, 'chat/completions')).toBe(root+'/chat/completions');
  expect(openAiEndpoint(input, 'audio/transcriptions')).toBe(root+'/audio/transcriptions');
});
it('preserves query parameters and does not interpret operation names inside the host', () => {
  expect(openAiEndpoint('https://audio.example/custom/v1/audio/transcriptions?api-version=1#ignored', 'chat/completions'))
    .toBe('https://audio.example/custom/v1/chat/completions?api-version=1');
});
