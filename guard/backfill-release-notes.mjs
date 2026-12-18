// Adds the summary to releases published before the release-notes action.
// Dry run by default: it writes what it would change to a folder. With
// --apply it also keeps every original body there, then updates the releases.
//
//   GH_TOKEN=$(gh auth token) node guard/backfill-release-notes.mjs gr4vy/gr4vy-go out/ [--apply]
//   GH_TOKEN=$(gh auth token) node guard/backfill-release-notes.mjs gr4vy/gr4vy-go out/ --restore
//   GH_TOKEN=$(gh auth token) node guard/backfill-release-notes.mjs gr4vy/gr4vy-go out/ --redo
// --redo rewrites the saved originals again, after a change to the summary
// rules, and updates only the releases whose summary changes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { client } from './github.mjs';
import { rewrite } from './release-notes.mjs';

const [repo, dir, mode] = process.argv.slice(2);
if (!/^gr4vy\/gr4vy-[a-z]+(-[a-z]+)*$/.test(repo ?? '') || !dir) {
  console.error('usage: backfill-release-notes.mjs gr4vy/gr4vy-<sdk> <dir> [--apply|--restore|--redo]');
  process.exit(2);
}
const gh = client(process.env.GH_TOKEN);
// GitHub limits how fast one token can edit content.
const pause = () => new Promise((resolve) => setTimeout(resolve, 1000));
const out = `${dir}/${repo.split('/')[1]}`;
mkdirSync(out, { recursive: true });

if (mode === '--restore') {
  const originals = JSON.parse(readFileSync(`${out}/originals.json`, 'utf8'));
  for (const { id, tag, body } of originals) {
    await gh.patch(`/repos/${repo}/releases/${id}`, { body });
    console.log(`restored ${tag}`);
    await pause();
  }
  process.exit(0);
}

if (mode === '--redo') {
  const originals = JSON.parse(readFileSync(`${out}/originals.json`, 'utf8'));
  const live = new Map((await gh.paginate(`/repos/${repo}/releases`)).map((r) => [r.id, r.body]));
  let n = 0;
  for (const { id, tag, body } of originals) {
    const next = rewrite(body);
    if (!next || !live.has(id) || live.get(id).replace(/\r\n/g, '\n').trim() === next.trim()) continue;
    await gh.patch(`/repos/${repo}/releases/${id}`, { body: next });
    console.log(`redone ${tag}`);
    n++;
    await pause();
  }
  console.log(`${repo}: ${n} releases redone`);
  process.exit(0);
}

const releases = (await gh.paginate(`/repos/${repo}/releases`)).filter((r) => !r.draft);
const changes = releases.flatMap((r) => {
  const body = rewrite(r.body);
  return body ? [{ id: r.id, tag: r.tag_name, body: r.body, next: body }] : [];
});
// Only ever adds to originals.json: a later run sees the rewritten bodies, and
// must not replace the copies --restore needs.
const file = `${out}/originals.json`;
const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const known = new Set(kept.map(({ id }) => id));
const originals = [...kept, ...changes.filter(({ id }) => !known.has(id)).map(({ id, tag, body }) => ({ id, tag, body }))];
writeFileSync(file, JSON.stringify(originals, null, 2));
writeFileSync(`${out}/preview.md`, changes.map((c) => `# ${c.tag}\n\n${c.next}`).join('\n\n---\n\n'));
console.log(`${repo}: ${releases.length} releases, ${changes.length} to update. Preview in ${out}/preview.md`);

if (mode === '--apply') {
  for (const c of changes) {
    await gh.patch(`/repos/${repo}/releases/${c.id}`, { body: c.next });
    console.log(`updated ${c.tag}`);
    await pause();
  }
}
