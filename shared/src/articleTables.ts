import type { ReaderNode } from './types.js';

type Element = Exclude<ReaderNode, string>;
const field =
  /^(processor|graphics adapter|memory|display|mainboard|storage|soundcard|connections|networking|size|battery|operating system|camera|additional features|weight|price|keyboard|webcam|audio|communications|sensors|power supply|case|ports|connectivity|dimensions|soc|ram|gpu|cpu)\s*:?$/i;
function label(node: ReaderNode): string {
  if (typeof node === 'string') return node.trim();
  if (!/^(div|p|b|strong|span|a|em)$/.test(node.tag)) return '';
  const parts = node.children ?? [];
  return parts.length <= 4 ? parts.map(label).join(' ').trim() : '';
}
function pair(node: ReaderNode): ReaderNode[] | undefined {
  if (typeof node === 'string' || node.tag !== 'div') return;
  const fields = (node.children ?? []).filter((n) => typeof n !== 'string' || n.trim());
  if (
    fields.length >= 2 &&
    fields.length <= 4 &&
    field.test(label(fields[0])) &&
    !fields.slice(1).some((n) => field.test(label(n)))
  )
    return fields;
}
function cell(tag: string, children: ReaderNode[]): Element {
  return { tag, children };
}
function row(key: ReaderNode, value: ReaderNode[]): Element {
  return cell('tr', [cell('th', [key]), cell('td', value.length ? value : ['—'])]);
}

// Notebookcheck benchmarks end each result with its unit. Average rows omit the
// component line. Match runs of results, leaving isolated scores and prose alone.
const score = /^[\d.,]+(?:[ \u00a0]\d{3})*\s*(pt[s]?\.?|points?|fps|ms|MB\/s|GB\/s|MiB\/s|GFLOPS|W|dB\(A\))$/i;
function unit(node: ReaderNode) {
  return score
    .exec(label(node))?.[1]
    .toLowerCase()
    .replace(/^pt[s]?\.?$/, 'pt');
}
function shortLine(node: ReaderNode) {
  const text = label(node);
  return !!text && text.length <= 150 && !/[.!?:]$/.test(text) && !field.test(text) && !unit(node);
}
function packedResult(node: ReaderNode) {
  if (typeof node === 'string' || !['div', 'p'].includes(node.tag)) return;
  const fields = (node.children ?? []).filter((n) => typeof n !== 'string' || n.trim());
  if (fields.length < 2 || fields.length > 4) return;
  const value = fields.at(-1)!;
  const details = fields.slice(0, -1);
  if (unit(value) && details.every(shortLine)) return { details, value };
}
function benchmarks(nodes: ReaderNode[]) {
  const out: ReaderNode[] = [];
  let results: { details: ReaderNode[]; value: ReaderNode }[] = [];
  let start = 0,
    end = 0,
    cursor = 0;
  function flush() {
    if (results.length >= 2) {
      out.push(...nodes.slice(cursor, start));
      const rows = results.map(({ details, value }) =>
        cell('tr', [
          cell(
            'td',
            details.map((d, i) => cell(i ? 'div' : 'strong', [d])),
          ),
          cell('td', [value]),
        ]),
      );
      out.push(cell('table', [cell('tbody', rows)]));
      cursor = end;
    }
    results = [];
  }
  let pending: { node: ReaderNode; index: number }[] = [];
  for (const [index, node] of nodes.entries()) {
    if (typeof node === 'string' && !node.trim()) continue;
    const packed = packedResult(node);
    const value = packed?.value ?? node;
    const u = unit(value);
    if (!u) {
      if (!shortLine(node)) {
        flush();
        pending = [];
        continue;
      }
      pending.push({ node, index });
      if (pending.length > 2) {
        flush();
        pending.shift();
      }
      continue;
    }
    if (!packed && !pending.length) {
      flush();
      continue;
    }
    if (results.length && (unit(results[0].value) !== u || (packed && pending.length))) flush();
    if (!results.length) {
      if (!packed && pending.length === 2 && /^Average\b/i.test(label(pending[1].node))) pending.shift();
      start = packed ? index : pending[0].index;
    }
    results.push(packed ?? { details: pending.map((p) => p.node), value });
    end = index + 1;
    pending = [];
  }
  flush();
  return [...out, ...nodes.slice(cursor)];
}

// Some older Notebookcheck imports contain only nested divs, without class names.
// Use consecutive known labels as evidence. Never shift the next label into an empty cell.
export function notebookTables(nodes: ReaderNode[]): ReaderNode[] {
  nodes = benchmarks(nodes);
  const out: ReaderNode[] = [];
  let rows: Element[] = [];
  let original: ReaderNode[] = [];
  function flush() {
    if (rows.length >= 2) out.push(cell('table', [cell('tbody', rows)]));
    else out.push(...original);
    rows = [];
    original = [];
  }
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (typeof node === 'string' && !node.trim() && rows.length) {
      original.push(node);
      continue;
    }
    const fields = pair(node);
    if (fields) {
      rows.push(row(fields[0], fields.slice(1)));
      original.push(node);
      continue;
    }
    if (field.test(label(node))) {
      original.push(node);
      while (typeof nodes[i + 1] === 'string' && !String(nodes[i + 1]).trim()) original.push(nodes[++i]);
      const next = nodes[i + 1];
      const value =
        next !== undefined &&
        !field.test(label(next)) &&
        !pair(next) &&
        (typeof next === 'string' || /^(div|p|a|strong|b|em)$/.test(next.tag));
      if (value) original.push(nodes[++i]);
      rows.push(row(node, value ? [next] : []));
      continue;
    }
    flush();
    if (typeof node !== 'string' && /^(div|section)$/.test(node.tag) && node.children)
      out.push({ ...node, children: notebookTables(node.children) });
    else out.push(node);
  }
  flush();
  return out;
}
