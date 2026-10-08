import { FORMAT_RE, splitLongText, stripFormatting, unquote } from '@timba/shared';
import { describe, expect, it } from 'vitest';

describe('message formatting', () => {
  it('strips the old markers as before', () => {
    expect(stripFormatting('**жирный** __курсив__ ~~зачёрк~~ `код`')).toBe('жирный курсив зачёрк код');
    expect(stripFormatting('||секрет||')).toBe('▒▒▒▒▒▒');
    expect(stripFormatting('```\nconst a = 1;\n```')).toBe('\nconst a = 1;\n');
  });

  it('turns [text](url) into its text', () => {
    expect(stripFormatting('смотри [наш сайт](https://example.com/a?b=1) сегодня')).toBe('смотри наш сайт сегодня');
    // a bracket pair with a parenthesised address (wikipedia style)
    expect(stripFormatting('[Тест](https://ru.wikipedia.org/wiki/Тест_(значения))')).toBe('Тест');
  });

  it('leaves alone what is not a link', () => {
    for (const s of ['[a](javascript:alert(1))', '[a](/relative)', '[a] (https://x.y)', '[](https://x.y)', 'массив[0](1)']) {
      expect(stripFormatting(s)).toBe(s);
    }
  });

  it('quotes consecutive lines that start with "> "', () => {
    expect(stripFormatting('> первая\n> вторая\nобычная')).toBe('первая\nвторая\nобычная');
    expect(stripFormatting('вступление\n> цитата')).toBe('вступление\nцитата');
    expect(stripFormatting('> **жирная** цитата')).toBe('жирная цитата');
    expect(unquote('> a\n>\n> b')).toBe('a\n\nb');
  });

  it('does not take ordinary ">" for a quote', () => {
    for (const s of ['5 > 3', 'a>b', '>5 минут', '-> дальше', 'строка\nтекст > ещё']) {
      expect(stripFormatting(s)).toBe(s);
    }
  });

  it('a quote marker inside a code block stays code', () => {
    expect(stripFormatting('```\n> not a quote\n```')).toBe('\n> not a quote\n');
  });

  it('exposes the groups in a stable order for the renderer', () => {
    const m = [...'[t](https://a.b)'.matchAll(FORMAT_RE)][0]!;
    expect(m[7]).toBe('t');
    expect(m[8]).toBe('https://a.b');
    const q = [...'> x'.matchAll(FORMAT_RE)][0]!;
    expect(q[9]).toBe('> x');
  });

  it('stays fast on hostile input', () => {
    const started = Date.now();
    stripFormatting('['.repeat(20000));
    stripFormatting('[a'.repeat(20000));
    stripFormatting('>\n'.repeat(20000));
    stripFormatting('> a\n'.repeat(5000) + 'x'.repeat(20000));
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

describe('long texts', () => {
  it('splits a long text at paragraphs, lines, spaces, and words only when it must', () => {
    expect(splitLongText('коротко', 10)).toEqual(['коротко']);
    const para = `${'а'.repeat(60)}\n\n${'б'.repeat(60)}`;
    expect(splitLongText(para, 100)).toEqual(['а'.repeat(60), 'б'.repeat(60)]);
    const words = Array.from({ length: 30 }, (_, i) => `слово${i}`).join(' ');
    const parts = splitLongText(words, 50);
    expect(parts.every((p) => p.length <= 50)).toBe(true);
    expect(parts.join(' ')).toBe(words);
    expect(splitLongText('я'.repeat(25), 10)).toEqual(['я'.repeat(10), 'я'.repeat(10), 'я'.repeat(5)]);
  });
});
