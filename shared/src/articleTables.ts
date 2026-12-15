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

// Some older Notebookcheck imports contain only nested divs, without class names.
// Use consecutive known labels as evidence. Never shift the next label into an empty cell.
export function notebookTables(nodes: ReaderNode[]): ReaderNode[] {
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
