import { isTelegramWebView, openExternalLink } from '../../../client/src/lib/externalLinks';

/** Keep documentation navigation in the current Telegram browser. */
export function handleDocumentationLink(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a[href]');
  if (!link || link.hasAttribute('download')) return;
  const href = link.getAttribute('href');
  if (!href || href.startsWith('#')) return;
  const url = new URL(href, document.baseURI);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  if (url.origin !== window.location.origin) {
    event.preventDefault();
    openExternalLink(url.href);
  } else if (isTelegramWebView() && (url.pathname !== location.pathname || url.search !== location.search)) {
    // A native document navigation also works when a WebView cannot load a
    // VitePress route chunk. The .html href remains usable without JavaScript.
    event.preventDefault();
    window.location.assign(url.href);
  }
}
