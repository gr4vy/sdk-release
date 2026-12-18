import { appendFileSync } from 'node:fs';
import { client } from './github.mjs';
import { evaluate, evaluateRelease, onlyVersionChanged, releaseVersionIn } from './guard.mjs';
import { loadConfig } from './config.mjs';
import { decideBump } from './release-notes.mjs';

const MARKER = '<!-- release-bot -->';
const LABEL = 'needs-human';
const HELD = 'version-only';

const repo = process.env.GITHUB_REPOSITORY;
const config = loadConfig(process.env.SDK_CONFIG);
const gh = client(process.env.GITHUB_TOKEN);

const run = await gh.get(`/repos/${repo}/actions/runs/${process.env.RUN_ID}`);
const owner = repo.split('/')[0];
const [listed] = await gh.get(`/repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(run.head_branch)}`);
if (!listed) {
  console.log(`No open PR for ${run.head_branch}; nothing to do.`);
  process.exit(0);
}

const pr = await gh.get(`/repos/${repo}/pulls/${listed.number}`);
const releasePr = config.releasePr && pr.head.ref.startsWith(config.releasePr.branchPrefix);
if (!releasePr && pr.user.login !== config.prAuthor && !pr.head.ref.startsWith(config.branchPrefix)) {
  console.log(`#${pr.number} is not a generated PR; leaving it to humans.`);
  process.exit(0);
}

// The version-bump step relabels a PR whose changes call for a bigger bump
// than Speakeasy chose, and Speakeasy then regenerates it. Merging before
// that lands would ship the smaller bump, so wait for the new commit's CI.
if (!releasePr && config.versionBump && decideBump(pr.body)?.change) {
  console.log(`#${pr.number} is waiting for Speakeasy to regenerate it with a ${decideBump(pr.body).bump} bump; not merging yet.`);
  output({ verdict: 'waiting', pr: pr.number });
  process.exit(0);
}

const [commits, files] = await Promise.all([
  gh.paginate(`/repos/${repo}/pulls/${pr.number}/commits`),
  gh.paginate(`/repos/${repo}/pulls/${pr.number}/files`),
]);
const { ok, reasons } = releasePr ? await checkReleasePr() : await checkGeneratedPr();
const since = ok && !releasePr ? await versionOnlySince() : null;

if (since) {
  console.log(`#${pr.number} changes nothing but version numbers since ${since}; holding it open until a regeneration brings a real change.`);
  await gh.post(`/repos/${repo}/issues/${pr.number}/labels`, { labels: [HELD] });
  await upsertComment(pr.number, `The release bot is holding this PR: nothing but version numbers changed since ${since}, so merging it would only release a new version number. Speakeasy updates this PR on its next run, and the bot merges it once it carries a real change.`);
  output({ verdict: 'held', pr: pr.number });
} else if (ok) {
  console.log(`#${pr.number} passes every rule; approving and merging ${pr.head.sha}.`);
  await gh.post(`/repos/${repo}/pulls/${pr.number}/reviews`, {
    commit_id: pr.head.sha,
    event: 'APPROVE',
    body: releasePr ? 'Release PR that only bumps the version and adds to the changelog; the publish gate decides whether it needs approval.' : 'Generated and within the path guards.',
  });
  await gh.put(`/repos/${repo}/pulls/${pr.number}/merge`, {
    sha: pr.head.sha,
    merge_method: 'squash',
    commit_title: `${pr.title} (#${pr.number})`,
  });
  await gh.delete(`/repos/${repo}/git/refs/heads/${encodeURIComponent(pr.head.ref)}`).catch(() => {});
  if (pr.labels.some((l) => l.name === HELD)) await gh.delete(`/repos/${repo}/issues/${pr.number}/labels/${HELD}`).catch(() => {});
  output({ verdict: 'merged', pr: pr.number });
} else {
  console.log(`#${pr.number} needs a human:\n- ${reasons.join('\n- ')}`);
  const alreadyFlagged = pr.labels.some((l) => l.name === LABEL);
  await gh.post(`/repos/${repo}/issues/${pr.number}/labels`, { labels: [LABEL] });
  await upsertComment(pr.number, `The release bot will not merge this PR. A developer needs to review it:\n\n${reasons.map((r) => `- ${r}`).join('\n')}`);
  output({ verdict: 'human', pr: pr.number, notify: String(!alreadyFlagged) });
}

async function checkGeneratedPr() {
  const genignore = await readGenignore(pr.base.sha);
  const manifests = await readManifests(files).catch((err) => {
    console.log(`Could not read the manifests (${err.message}); falling back to the version-only check.`);
    return {};
  });
  const releaseVersion = await readReleaseVersion(files).catch((err) => {
    console.log(`Could not read .speakeasy/gen.lock (${err.message}).`);
    return null;
  });
  return evaluate({ pr, run, commits, files, config, genignore, manifests, releaseVersion });
}

async function checkReleasePr() {
  const { manifest: path } = config.releasePr;
  const changed = files.find((f) => f.filename === path && f.status === 'modified');
  const manifest = changed && { before: await readText(path, await mergeBase()), after: await readText(path, pr.head.sha) };
  return evaluateRelease({ pr, run, commits, files, config, manifest });
}

async function versionOnlySince() {
  let latest;
  try {
    latest = await gh.get(`/repos/${repo}/releases/latest`);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
  const compare = await gh.get(`/repos/${repo}/compare/${latest.tag_name}...${pr.head.sha}`);
  if (compare.status !== 'ahead') return null;
  const lock = await readText('.speakeasy/gen.lock', pr.head.sha).catch((err) => {
    if (err.status === 404) return '';
    throw err;
  });
  const version = releaseVersionIn(lock);
  return onlyVersionChanged(compare.files, latest.tag_name.replace(/^v/, ''), version) ? latest.tag_name : null;
}

async function readReleaseVersion(files) {
  const lock = files.find((f) => f.filename === '.speakeasy/gen.lock');
  if (lock?.status !== 'modified' || lock.patch != null) return undefined;
  const [before, after] = await Promise.all([readText(lock.filename, await mergeBase()), readText(lock.filename, pr.head.sha)]);
  const releaseVersion = releaseVersionIn(after);
  return releaseVersion !== releaseVersionIn(before) ? releaseVersion : null;
}

async function mergeBase() {
  const { merge_base_commit: base } = await gh.get(`/repos/${repo}/compare/${pr.base.sha}...${pr.head.sha}`);
  return base.sha;
}

async function readManifests(files) {
  const changed = files.filter((f) => f.status === 'modified' && config.manifests?.includes(f.filename));
  if (!changed.length) return {};
  const base = await mergeBase();
  const entries = await Promise.all(changed.map(async (f) => [f.filename, {
    before: await readText(f.filename, base),
    after: await readText(f.filename, pr.head.sha),
  }]));
  return Object.fromEntries(entries);
}

async function readText(path, ref) {
  const file = await gh.get(`/repos/${repo}/contents/${path}?ref=${ref}`);
  return Buffer.from(file.content, 'base64').toString('utf8');
}

async function readGenignore(ref) {
  try {
    const file = await gh.get(`/repos/${repo}/contents/.genignore?ref=${ref}`);
    return Buffer.from(file.content, 'base64').toString('utf8')
      .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  } catch (err) {
    if (err.status === 404) return [];
    throw err;
  }
}

async function upsertComment(number, text) {
  const body = `${MARKER}\n${text}`;
  const comments = await gh.paginate(`/repos/${repo}/issues/${number}/comments`);
  const mine = comments.find((c) => c.body.startsWith(MARKER) && c.user.type === 'Bot');
  if (mine) await gh.patch(`/repos/${repo}/issues/comments/${mine.id}`, { body });
  else await gh.post(`/repos/${repo}/issues/${number}/comments`, { body });
}

function output(values) {
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
}
