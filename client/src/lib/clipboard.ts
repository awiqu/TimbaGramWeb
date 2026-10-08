/** Copy text. navigator.clipboard needs HTTPS, so fall back to execCommand on plain HTTP (LAN). */
export async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through */
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/** The browser can put a picture on the clipboard (HTTPS and the async Clipboard API). */
export const canCopyImage = () => window.isSecureContext && typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

/** Copy a picture: browsers take PNG only, so any other format is redrawn as PNG first. */
export async function copyImage(url: string): Promise<boolean> {
  try {
    // the item gets a promise right away: Safari wants clipboard.write called within the tap itself
    const png = (async () => {
      const blob = await (await fetch(url, { credentials: 'include' })).blob();
      if (blob.type === 'image/png') return blob;
      const bmp = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close();
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
    })();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return true;
  } catch {
    return false;
  }
}
