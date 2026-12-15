import type { ReaderNode, ReaderDocument } from '@timba/shared';
import type { AnyNode } from 'domhandler';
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

// Store structure, never the source HTML or remote image URLs.
function readTree(nodes: AnyNode[], base: URL, images: Map<AnyNode, number>, depth = 0): ReaderNode[] {
  if (depth > 60) throw Error(txt.auto.large);
  const out: ReaderNode[] = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      out.push(n.data);
      continue;
    }
    if (n.type !== 'tag') continue;
    if (n.name === 'img') {
      if (images.has(n)) out.push({ tag: 'img', image: images.get(n) });
      continue;
    }
    const children = readTree(n.children, base, images, depth + 1);
    if (n.name === 'a') {
      const href = absolute(n.attribs.href, base);
      if (href && !children.some((c) => typeof c !== 'string' && c.tag === 'img'))
        out.push({ tag: 'a', href, children });
      else for (const child of children) out.push(child);
    } else if (
      /^(p|div|section|h[2-6]|b|strong|i|em|s|del|u|ul|ol|li|blockquote|pre|code|br|hr|table|caption|thead|tbody|tfoot|tr|th|td|figure|figcaption|sup|sub)$/.test(
        n.name,
      )
    ) {
      const cell: Exclude<ReaderNode, string> = { tag: n.name, children };
      if (n.name === 'td' || n.name === 'th') {
        for (const key of ['colSpan', 'rowSpan'] as const) {
          const span = Number(n.attribs[key.toLowerCase()]);
          if (Number.isInteger(span) && span > 1 && span <= 100) cell[key] = span;
        }
      }
      out.push(cell);
    } else for (const child of children) out.push(child);
  }
  return out;
}
const sites = [
  {
    host: 'habr.com',
    body: '#post-content-body, .article-formatted-body',
    skip: '.tm-article-snippet__stats, .tm-article-snippet__hubs, .tm-article-snippet__author, .tm-article-snippet__reading-time, .tm-article-presenter__meta, .tm-article-snippet__coverage, .tm-user-info',
  },
  {
    host: 'vc.ru',
    body: '.content__body, .content-body, .content__blocks',
    skip: '.content-header, .content-footer, .content-info, .author, .comments-link',
  },
  {
    host: 'notebookcheck.net',
    body: '.tx-nbc2fe-pi1',
    skip: '#toc, .toc, .table-of-contents, .nbc-toc, .news_footer, .socialshare, .authorinfo, .nbc-author',
  },
  {
    host: 'beincrypto.com',
    body: '.entry-content, .article-content, .post-content',
    skip: '.post-meta, .related-posts, .article-author, .share-buttons',
  },
  {
    host: 'smart-lab.ru',
    body: '.topic-content, .topic__content',
    skip: '.topic-info, .topic-tags, .topic-footer, .vote, .topic-author',
  },
];
export async function article(c: Config, url: string) {
  const { html, base } = await page(url);
  const site = sites.find((s) => base.hostname === s.host || base.hostname.endsWith('.' + s.host));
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
  const description = (field('meta[property="og:description"]') || field('meta[name=description]'))
    .replace(/\s+/g, ' ')
    .slice(0, 600);
  if (site) $(site.skip).remove();
  $(
    '.avatar, .user-avatar, [class*="__avatar"], [class*="__share"], .social-buttons, .post-stats, .breadcrumbs, .tags, .reading-time, .post-views, .recommendations, button, svg',
  ).remove();
  const specific = site ? $(site.body).first() : null;
  const root = c.body
    ? $(c.body).first()
    : specific?.length
      ? specific
      : $('[itemprop=articleBody],.entry-content,.post-content,.topic-content').first();
  let content =
    (root.is('table,dl') ? $.html(root) : root.html()) ?? (c.body ? null : $('article').first().html());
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
  // Keep the original child nodes (including links and images) when converting non-table layouts.
  doc('dl').each((_, el) => {
    const table = doc('<table><tbody></tbody></table>');
    const body = table.find('tbody');
    let valid = true;
    doc(el)
      .children()
      .each((_, part) => {
        if (part.name === 'dt')
          body.append(doc('<tr><th></th><td></td></tr>').find('th').append(doc(part).contents().clone()).parent());
        else if (part.name === 'dd' && body.children().length)
          body
            .find('td')
            .last()
            .append(doc('<div></div>').append(doc(part).contents().clone()));
        else valid = false;
      });
    if (valid && body.children().length) doc(el).replaceWith(table);
  });
  const roles: Record<string, string> = {
    table: 'table',
    grid: 'table',
    rowgroup: 'tbody',
    row: 'tr',
    columnheader: 'th',
    rowheader: 'th',
    cell: 'td',
    gridcell: 'td',
  };
  doc('[role=table],[role=grid]').each((_, el) => {
    const grid = doc(el);
    if (!grid.find('[role=row]').length) return;
    grid
      .find('[role]')
      .addBack()
      .each((_, part) => {
        const role = doc(part).attr('role') || '';
        if (part.type === 'tag' && Object.hasOwn(roles, role)) part.name = roles[role];
      });
  });
  if (site?.host === 'notebookcheck.net') {
    doc('ul,ol').each((_, el) => {
      const list = doc(el);
      const links = list.find('a[href^="#"]');
      if (links.length >= 3 && links.text().replace(/\s/g, '') === list.text().replace(/\s/g, '')) list.remove();
    });
    doc('.specs_element, .specs-row, .specs_row').each((_, el) => {
      const line = doc(el);
      if (line.closest('table').length) return;
      const key = line.children('.specs_element_caption,.specs_label,.specs-label,.label').first();
      if (!key.length) return;
      const table = line.prev('table[data-reader-specs]');
      if (!table.length) line.before('<table data-reader-specs><tbody></tbody></table>');
      const row = doc('<tr><th></th><td></td></tr>');
      row.find('th').append(key.contents());
      key.remove();
      row.find('td').append(line.contents());
      line.prev().children('tbody').append(row);
      line.remove();
    });
  }
  const images: string[] = [];
  const positions = new Map<AnyNode, number>();
  doc('img').each((_, el) => {
    const img = doc(el);
    const src = absolute(
      img.attr('data-src') ||
        img.attr('data-original') ||
        img.attr('data-lazy-src') ||
        img.attr('src') ||
        img.attr('srcset')?.split(' ')[0],
      base,
    );
    if (
      /(?:avatar|gravatar|userpic|tracking.pixel|\/emoji\/)/i.test(src) ||
      Number(img.attr('width') || 999) < 64 ||
      Number(img.attr('height') || 999) < 48
    ) {
      img.remove();
      return;
    }
    if (c.images && src && (!c.image || img.is(c.image)) && !images.includes(src)) {
      if (images.length >= 40) throw Error(txt.auto.large);
      positions.set(el, images.length);
      images.push(src);
    } else img.remove();
  });
  // Some publishers only provide a lead image in Open Graph.
  if (!positions.size && c.images && !c.image) {
    const cover = absolute(field('meta[property="og:image"]'), base);
    if (cover && !/avatar|userpic|logo/i.test(cover)) {
      doc('body').prepend('<img>');
      positions.set(doc('body img').first()[0], 0);
      images.push(cover);
    }
  }
  const document: ReaderDocument = {
    title,
    byline: [author, date].filter(Boolean).join(' · '),
    nodes: readTree(doc('body').contents().toArray(), base, positions),
  };
  for (const [el, i] of positions) doc(el).replaceWith('\n\u0001' + (i + 1) + '\u0002\n');
  doc('tr').each((_, el) => {
    const cells = doc(el).children('th,td');
    if (!cells.length || doc(el).find('table').length || doc(el).text().includes('\u0001')) return;
    const values = cells.toArray().map((cell) => doc(cell).text().replace(/\s+/g, ' ').trim() || '—');
    doc(el).text(values.join(' | '));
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
    .filter(Boolean)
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
  const teaser = {
    title: title.slice(0, 250),
    description: description || body.slice(0, 600),
    words: body.split(/\s+/).length,
    length: title.length + body.length,
  };
  return {
    document,
    teaser,
    origin: base.origin,
    images,
    blocks,
    parts: splitArticle(blocks),
    allowed: (!c.include || matches(c.include)) && !matches(c.exclude),
  };
}
