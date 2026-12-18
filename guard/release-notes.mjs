// Puts a short summary above Speakeasy's release notes. Speakeasy lists every
// method a change reaches, so one new enum value can take 19 lines; the summary
// takes one. Speakeasy's list stays, folded, below it.

export const MARKER = '<!-- sdk-release:summary v1 -->';
const MAX_PLACES = 4;

const SECTION = /^## (\w+) SDK Changes:\s*$/;
const ENTRY = /^\s*[*-]\s+`([^`]+)`:\s*(?:`([^`]+)`\s*)?(?:\*\*(\w+)\*\*)?(.*)$/;
const NESTED = /^\s+[*-]\s+`([^`]+)`\s*\*\*(\w+)\*\*(.*)$/;

export function parseChanges(lines) {
  const changes = [];
  let method = null;
  for (const line of lines) {
    const nested = line.match(NESTED);
    if (nested && method) {
      changes.push(change(method, nested[1], nested[2], nested[3]));
      continue;
    }
    const entry = line.match(ENTRY);
    if (!entry) continue;
    method = entry[1];
    if (entry[3]) changes.push(change(method, entry[2] ?? null, entry[3], entry[4]));
  }
  return changes;
}

function change(method, path, kind, rest) {
  return { method, path, kind, breaking: /breaking/i.test(rest ?? '') };
}

const segments = (s) => s.replaceAll('->', '.').split('.').filter(Boolean);

export function place(method) {
  const parts = segments(method.replace(/\(\)$/, ''));
  return (parts.length > 2 ? parts.slice(1, -1) : parts.slice(-1)).join('.');
}

export function field(path) {
  const parts = segments(path);
  if (/^request_body$/i.test(parts[0] ?? '')) parts[0] = 'requestBody';
  let side = ['request', 'requestBody', 'response', 'error'].includes(parts[0]) ? parts.shift() : 'response';
  // Speakeasy names the request objects (Request, transactionCreate, RequestBody); drop them.
  while (side === 'request' && /(Create|Update|Complete|Request|Body)$/i.test(parts[0] ?? '')) parts.shift();
  if (side === 'requestBody') side = 'request';
  const trimmed = parts.map((p) => p.replace(/\[\]$/, ''));
  const last = trimmed.at(-1)?.match(/^(enum|union)\((.*)\)$/i);
  if (last) trimmed.pop();
  const kept = trimmed.filter((p) => p && !/^items$/i.test(p) && !/^union\(/i.test(p) && !/^\[.*\]$/.test(p));
  return { side, name: kept.join('.') || null, value: last ? last[2] : null, kind: last?.[1].toLowerCase() };
}

function describe(c) {
  if (!c.path) {
    if (c.kind === 'Added') return { group: 1, key: `method ${c.method}`, text: `New method \`${c.method}\`` };
    if (c.kind === 'Removed') return { group: 0, key: `-method ${c.method}`, text: `Removed method \`${c.method}\`` };
    if (c.breaking) return { group: 0, key: `!method ${c.method}`, text: `Breaking change to \`${c.method}\`` };
    return { group: 5, key: `~method ${c.method}`, text: `Updated \`${c.method}\`` };
  }
  const f = field(c.path);
  if (f.value !== null) {
    const leaf = f.name ? `\`${f.name.split('.').at(-1)}\`` : `the ${f.side}`;
    const noun = f.kind === 'union' ? 'option' : 'value';
    if (c.kind === 'Added' && c.breaking) return { group: 0, key: `!value ${leaf} ${f.value}`, text: `Breaking change: new ${noun} \`${f.value}\` for ${leaf}` };
    if (c.kind === 'Added') return { group: 4, key: `value ${leaf} ${f.value}`, text: `New ${noun} \`${f.value}\` for ${leaf}` };
    if (c.kind === 'Removed') return { group: 0, key: `-value ${leaf} ${f.value}`, text: `Removed ${noun} \`${f.value}\` from ${leaf}` };
  }
  const leaf = f.name?.split('.').at(-1).toLowerCase().replaceAll('_', '');
  const what = f.name ? '{name}' : `the ${f.side}`;
  const base = { name: f.name, side: f.side };
  if (!f.name) {
    if (c.breaking) return { ...base, group: 0, key: `!${f.side}`, text: `Breaking change to ${what}` };
    return { ...base, group: 5, key: `~${f.side}`, text: `Updated ${what}` };
  }
  if (c.kind === 'Added' && !c.breaking) return { ...base, group: 2, key: `field ${leaf}`, text: `New field ${what}` };
  if (c.kind === 'Added') return { ...base, group: 0, key: `!field ${leaf}`, text: `New required field ${what}` };
  if (c.kind === 'Removed') return { ...base, group: 0, key: `-field ${leaf}`, text: `Removed field ${what}` };
  if (c.breaking) return { ...base, group: 0, key: `!${leaf}`, text: `Breaking change to ${what}` };
  return { ...base, group: 5, key: `~${leaf}`, text: `Updated ${what}` };
}

export function summarise(changes) {
  const groups = new Map();
  for (const c of changes) {
    const d = describe(c);
    const g = groups.get(d.key) ?? { ...d, places: new Set(), sides: new Set() };
    if (c.path) g.places.add(place(c.method));
    if (d.side) g.sides.add(d.side);
    if (d.name && d.name.length < g.name.length) g.name = d.name;
    groups.set(d.key, g);
  }
  return [...groups.values()]
    .sort((a, b) => a.group - b.group)
    .map((g) => {
      const places = [...g.places];
      const shown = places.slice(0, MAX_PLACES).map((p) => `\`${p}\``).join(', ');
      const more = places.length > MAX_PLACES ? `, and ${places.length - MAX_PLACES} more` : '';
      let text = g.text.replace('{name}', `\`${g.name}\``);
      if (g.sides.size === 1 && g.sides.has('request')) text = text.replace('New field', 'New parameter');
      return `- ${g.group === 0 ? '⚠️ ' : ''}${text}${places.length ? ` in ${shown}${more}` : ''}`;
    });
}

// The `## <Lang> SDK Changes:` section of a release or PR body, its line
// range and its changes. Null when the body has none.
function sectionOf(body) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => SECTION.test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  return { lines, start, end, changes: parseChanges(lines.slice(start + 1, end)) };
}

// The semver part the changes in a Speakeasy body call for: minor when a
// method, field or value is added or removed, or anything breaks; patch when
// things are only updated. Null when the body lists no changes.
export function bumpFor(body) {
  const changes = (body && sectionOf(body)?.changes) || [];
  if (!changes.length) return null;
  return changes.some((c) => c.kind === 'Added' || c.kind === 'Removed' || c.breaking) ? 'minor' : 'patch';
}

const BUMPS = ['patch', 'minor', 'major'];

// What to do with an open Speakeasy PR: the bump its label should ask for,
// never lower than the one Speakeasy chose, and whether that differs from the
// bump the PR has now. Null when Speakeasy's bump is unreadable or the PR lists
// no changes, so the version is left alone.
export function decideBump(body) {
  const current = (body ?? '').match(/^Version Bump Type: \[(\w+)\]/m)?.[1];
  const wanted = bumpFor(body ?? '');
  if (!wanted || !BUMPS.includes(current)) return null;
  const bump = BUMPS[Math.max(BUMPS.indexOf(wanted), BUMPS.indexOf(current))];
  return { current, bump, change: bump !== current };
}

// Returns the new body, or null when the body has nothing to summarise or
// already has a summary.
export function rewrite(body) {
  if (!body || body.includes(MARKER)) return null;
  const found = sectionOf(body);
  if (!found) return null;
  const { lines, start, end, changes } = found;
  const section = lines.slice(start, end);
  const summary = summarise(changes);
  if (!summary.length) return null;
  const trim = (ls) => ls.join('\n').trim();
  return [
    trim(lines.slice(0, start)),
    MARKER,
    '## Summary',
    summary.join('\n'),
    '<details>\n<summary>All changes, as Speakeasy lists them</summary>',
    trim(section),
    '</details>',
    trim(lines.slice(end)),
  ]
    .filter(Boolean)
    .join('\n\n') + '\n';
}
