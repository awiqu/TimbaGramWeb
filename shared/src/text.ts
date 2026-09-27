/**
 * Message formatting, Telegram style:
 * **жирный**  __курсив__  ~~зачёркнутый~~  `код`  ```блок кода```  ||спойлер||
 */
export const FORMAT_RE = /```([\s\S]+?)```|`([^`\n]+)`|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\|/g;

/** Text without the markers, spoilers hidden — for chat list previews and notifications. */
export function stripFormatting(text: string): string {
  return text.replace(FORMAT_RE, (_m, pre, code, b, i, s, spoiler) => {
    if (spoiler !== undefined) return '▒'.repeat(Math.min(Math.max(spoiler.length, 3), 12));
    return pre ?? code ?? stripFormatting(b ?? i ?? s ?? '');
  });
}
