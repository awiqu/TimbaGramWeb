import { Readability } from '@mozilla/readability';

import { load } from 'cheerio';
import Parser from 'rss-parser';
import {
  MAX_MESSAGE_LENGTH,
  MAX_ATTACHMENTS,
  type ArticlePart,
  type AutopostConfig as Config,
} from '@timba/shared';
import { assertFetchable, fetchPage } from '../linkPreview.js';
import { txt } from '../strings.js';

function absolute(href: string | undefined, base: URL) {
  if (!href || href.startsWith('#')) return '';
  try {
    const u = new URL(href, base);
    assertFetchable(u);
    u.hash = '';
    for (const k of [...u.searchParams.keys()])
      if (/^(utm_|fbclid$|gclid$|yclid$)/i.test(k)) u.searchParams.delete(k);
    return u.href.length <= 2048 ? u.href : '';
  } catch {
    return '';
  }
}
async function page(address: string) {
  const p = await fetchPage(
    new URL(address),
    'text/html,application/xml,application/rss+xml,application/atom+xml,*/*;q=0.1',
    3_000_000,
    true,
    { timeoutMs: 10000 },
  );
  const charset =
    /charset=["']?([\w-]+)/i.exec(p.contentType + ' ' + p.body.subarray(0, 1024).toString())?.[1] || 'utf-8';
  return { html: new TextDecoder(charset).decode(p.body), base: p.url };
}
export async function discover(c: Config) {
  const { html, base } = await page(c.url);
  const $ = load(html);
  const feed = absolute(
    $('link[rel=alternate][type*="rss"],link[rel=alternate][type*="atom"]').first().attr('href'),
    base,
  );
  const entries: { url: string; stamp: number }[] = [];
  const add = (url: string, date?: string) => {
    if (url && url !== base.href && !entries.some((x) => x.url === url) && entries.length < 250)
      entries.push({ url, stamp: Date.parse(date || '') || Date.now() - entries.length });
  };
  if (c.mode !== 'html' && (feed || /<(rss|feed|rdf:RDF)\b/i.test(html) || c.mode === 'rss')) {
    try {
      const xml = feed ? await page(feed) : { html, base };
      const result = await new Parser().parseString(xml.html);
      for (const item of result.items) add(absolute(item.link, xml.base), item.isoDate || item.pubDate);
    } catch (e) {
      if (c.mode === 'rss') throw e;
    }
  }
  if (!entries.length && c.mode !== 'rss') {
    $(c.card || 'article, h2, h3, .post-title, .entry-title, [itemprop="headline"]').each((_, el) => {
      const card = $(el);
      const a = card.is('a') ? card : card.find(c.link || 'h2 a,h3 a,[rel=bookmark]').first();
      const time = card.find('time').first();
      add(absolute((a.length || c.link ? a : card.find('a').first()).attr('href'), base), time.attr('datetime'));
    });
  }
  if (!entries.length) throw Error(txt.auto.empty);
  return entries.sort((a, b) => b.stamp - a.stamp);
}

export function splitArticle(blocks: ArticlePart[]) {
  const parts: ArticlePart[] = [];
  const max = MAX_MESSAGE_LENGTH - 18;
  let current: ArticlePart = { text: '', images: [] };
  function flush() {
    if (current.text || current.images.length) parts.push(current);
    current = { text: '', images: [] };
  }
  for (const b of blocks) {
    if (b.images.length && current.text) flush();
    for (const img of b.images) {
      if (current.images.length === MAX_ATTACHMENTS) flush();
      current.images.push(img);
    }
    let rest = b.text.trim();
    if (current.text && current.text.length + rest.length + 2 > max) flush();
    while (rest.length > max) {
      const head = rest.slice(0, max);
      let end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? ')) + 1;
      if (end < max / 2) end = head.lastIndexOf(' ');
      if (end <= 0) end = /[\uD800-\uDBFF]$/.test(head) ? max - 1 : max;
      current.text = rest.slice(0, end);
      flush();
      rest = rest.slice(end).trimStart();
    }
    if (rest) current.text += (current.text ? '\n\n' : '') + rest;
  }
  flush();
  if (parts.length > 1) parts.forEach((p, i) => (p.text += '\n\n' + (i + 1) + '/' + parts.length));
  return parts;
}

export async function article(c: Config, url: string) {
  const { html, base } = await page(url);
  const $ = load(html);
  $(
    'script,style,noscript,nav,aside,footer,form,iframe,.comments,.advertisement,.related,.share,[role=navigation]',
  ).remove();
  if (c.remove) $(c.remove).remove();
  if ($('meta[itemprop=isAccessibleForFree][content=false]').length) throw Error(txt.auto.incomplete);
  const field = (s: string) => {
    const a = $(s).first();
    return (a.attr('content') || a.attr('datetime') || a.text()).trim();
  };
  const title = field(c.title || 'h1') || field('meta[property="og:title"]') || field('title');
  const author = c.author ? field(c.byline || '[rel=author],meta[name=author],[itemprop=author]') : '';
  const date = field(c.date || 'time,meta[property="article:published_time"]');
  const root = c.body
    ? $(c.body).first()
    : $('[itemprop=articleBody],.entry-content,.post-content,.topic-content').first();
  let content = root.html() ?? (c.body ? null : $('article').first().html());
  if (!content && !c.body) {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM($.html(), { url: base.href });
    try {
      content = new Readability(dom.window.document, { maxElemsToParse: 30000 }).parse()?.content || null;
    } finally {
      dom.window.close();
    }
  }
  if (!content || !title) throw Error(txt.auto.incomplete);
  const doc = load(content);
  if (doc('[itemprop=isAccessibleForFree][content=false], .paywall, [data-paywall]').length)
    throw Error(txt.auto.incomplete);
  doc('h1,[rel=author],time').remove();
  const images: string[] = [];
  doc('img').each((_, el) => {
    const img = doc(el);
    const src = absolute(img.attr('data-src') || img.attr('data-original') || img.attr('src'), base);
    if (c.images && src && (!c.image || img.is(c.image)) && !images.includes(src)) {
      if (images.length >= 40) throw Error(txt.auto.large);
      images.push(src);
      img.replaceWith('\n\u0001' + images.length + '\u0002\n');
    } else img.remove();
  });
  doc('p,br,div,li,h2,h3,h4,blockquote,figcaption,tr,pre').each((_, e) => {
    doc(e).before('\n').after('\n');
  });
  if (title.length > 2000 || author.length > 500 || date.length > 500) throw Error(txt.auto.large);
  const blocks: ArticlePart[] = [
    { text: [title, [author, date].filter(Boolean).join(' · ')].filter(Boolean).join('\n'), images: [] },
  ];
  for (const line of doc('body').text().split(/\n+/)) {
    const value = line.replace(/\s+/g, ' ').trim();
    const img = /^\u0001(\d+)\u0002$/.exec(value);
    if (img && images[Number(img[1]) - 1]) blocks.push({ text: '', images: [images[Number(img[1]) - 1]] });
    else if (value && value !== title) blocks.push({ text: value, images: [] });
  }
  const body = blocks
    .slice(1)
    .map((b) => b.text)
    .join(' ')
    .trim();
  if (!body || /(?:читать далее|read more|продолжение доступно по подписке)\s*$/i.test(body))
    throw Error(txt.auto.incomplete);
  if (body.length > 200000 || blocks.filter((b) => b.images.length).length > 40) throw Error(txt.auto.large);
  const haystack = (title + ' ' + body).toLowerCase();
  const matches = (s: string) =>
    s
      .toLowerCase()
      .split(',')
      .some((w) => w.trim() && haystack.includes(w.trim()));
  blocks.push({ text: (c.name || base.hostname) + ' · ' + url, images: [] });
  return { parts: splitArticle(blocks), allowed: (!c.include || matches(c.include)) && !matches(c.exclude) };
}
