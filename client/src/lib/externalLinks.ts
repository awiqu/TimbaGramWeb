type TelegramWebApp = {
  initData?: string;
  platform?: string;
  openLink?: (url: string) => void;
  openTelegramLink?: (url: string) => void;
};

function telegramWebApp(): TelegramWebApp | undefined {
  const app = (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
  // Loading the SDK alone does not mean the page is running as a Telegram Mini App.
  return app && (app.initData || (app.platform && app.platform !== 'unknown')) ? app : undefined;
}

export function isTelegramWebView(): boolean {
  return !!telegramWebApp() || /Telegram/i.test(navigator.userAgent);
}

/** Open from the user's click, with a same-window fallback for browsers that block popups. */
export function openExternalLink(address: string): void {
  let url: URL;
  try {
    url = new URL(address, window.location.href);
  } catch {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  const app = telegramWebApp();
  if (app) {
    try {
      if (url.hostname === 't.me' && app.openTelegramLink) {
        app.openTelegramLink(url.href);
        return;
      }
      if (url.origin !== window.location.origin && app.openLink) {
        app.openLink(url.href);
        return;
      }
    } catch {
      // Older Telegram clients may expose a method without supporting it.
    }
  }
  if (!isTelegramWebView()) {
    // `noopener` makes window.open return null even on success, so open an empty
    // window first and sever its opener before navigating to untrusted content.
    try {
      const tab = window.open('about:blank', '_blank');
      if (tab) {
        try {
          tab.opener = null;
          tab.location.replace(url.href);
          return;
        } catch {
          tab.close();
        }
      }
    } catch {
      // Some embedded browsers throw instead of returning null for a popup.
    }
  }
  window.location.assign(url.href);
}
