/**
 * Message formatting, Telegram style:
 * **жирный**  __курсив__  ~~зачёркнутый~~  `код`  ```блок кода```  ||спойлер||
 * [текст ссылки](https://адрес)  и цитата — строки, начинающиеся с «> ».
 *
 * New kinds are appended to the regex: code that reads the groups by position keeps working.
 */
export const FORMAT_RE =
  /```([\s\S]+?)```|`([^`\n]+)`|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\||\[([^[\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)|(?<![^\n])(>(?: [^\n]*)?(?![^\n])(?:\n>(?: [^\n]*)?(?![^\n]))*)\n?/g;

/** A quote block without its "> " markers. */
export const unquote = (block: string) => block.replace(/^> ?/gm, '');

/** Text without the markers, spoilers hidden — for chat list previews and notifications. */
export function stripFormatting(text: string): string {
  return text.replace(FORMAT_RE, (whole, pre, code, b, i, s, spoiler, linkLabel, _linkUrl, quote) => {
    if (spoiler !== undefined) return '▒'.repeat(Math.min(Math.max(spoiler.length, 3), 12));
    // the line break that ended the quote stays, so the next line does not stick to it
    if (quote !== undefined) return stripFormatting(unquote(quote)) + (whole.endsWith('\n') ? '\n' : '');
    return pre ?? code ?? linkLabel ?? stripFormatting(b ?? i ?? s ?? '');
  });
}

/** #hashtags: a letter must be in the tag, and "C#" or "page/#part" are not tags. */
export const HASHTAG_RE = /(?<![\p{L}\p{N}_#&/])#(?=[\p{N}_]*\p{L})[\p{L}\p{N}_]{1,64}/gu;

/** Lower-case hashtags of a search query, like ["#новости"]. */
export const queryHashtags = (q: string) => [...new Set(q.toLowerCase().match(HASHTAG_RE) ?? [])];
