import { appendFileSync } from 'node:fs';
import { client } from './github.mjs';
import { loadConfig } from './config.mjs';
import { bumpFor } from './release-notes.mjs';

// Speakeasy bumps the patch version for every API change, because it doesn't
// read what changed. Its PR lists the changes, so pick the bump from them and
// set it as the PR's label, which Speakeasy uses on its next run. Never lower
// the bump Speakeasy chose for a generator change.

const BUMPS = ['patch', 'minor', 'major'];
const repo = process.env.GITHUB_REPOSITORY;
const config = loadConfig(process.env.SDK_CONFIG);
const gh = client(process.env.GITHUB_TOKEN);

const output = (values) => {
  for (const [k, v] of Object.entries(values)) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
};

const open = await gh.paginate(`/repos/${repo}/pulls?state=open&base=${config.baseBranch}`);
const pr = open.find((p) => p.user.login === config.prAuthor && p.head.ref.startsWith(config.branchPrefix));
if (!pr) {
  console.log('No open Speakeasy PR; nothing to do.');
  output({ regenerate: false });
  process.exit(0);
}

const wanted = bumpFor(pr.body);
const current = pr.body.match(/^Version Bump Type: \[(\w+)\]/m)?.[1];
if (!wanted || !BUMPS.includes(current)) {
  console.log(`#${pr.number}: ${wanted ? `Speakeasy's bump is ${current ?? 'missing'}` : 'no SDK changes listed'}; leaving the version alone.`);
  output({ regenerate: false });
  process.exit(0);
}

const bump = BUMPS[Math.max(BUMPS.indexOf(wanted), BUMPS.indexOf(current))];
if (bump === current) {
  console.log(`#${pr.number} is already a ${current} bump.`);
  output({ regenerate: false });
  process.exit(0);
}

console.log(`#${pr.number}: the changes call for a ${bump} bump, not ${current}; labelling it and regenerating.`);
for (const label of pr.labels.map((l) => l.name).filter((name) => BUMPS.includes(name))) {
  await gh.delete(`/repos/${repo}/issues/${pr.number}/labels/${encodeURIComponent(label)}`).catch(() => {});
}
await gh.post(`/repos/${repo}/issues/${pr.number}/labels`, { labels: [bump] });
output({ regenerate: true, bump, pr: pr.number });
