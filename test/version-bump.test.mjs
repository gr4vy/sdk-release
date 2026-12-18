import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bumpFor, decideBump } from '../guard/release-notes.mjs';

const fixture = (name) => readFileSync(new URL(`./fixtures/version-bump/${name}.md`, import.meta.url), 'utf8');

test('a new parameter is a minor bump', () => {
  assert.equal(bumpFor(fixture('python-added')), 'minor');
});

test('a change that only updates something stays a patch', () => {
  assert.equal(bumpFor(fixture('python-updated')), 'patch');
});

test('a PR that lists no SDK changes leaves the bump to Speakeasy', () => {
  assert.equal(bumpFor(fixture('python-no-changes')), null);
  assert.equal(bumpFor(''), null);
});

test('a breaking change is a minor bump, not a major one, for now', () => {
  const body = '## Go SDK Changes:\n* `Gr4vy.Transactions.Create()`:  `request.Method` **Changed** **Breaking** :warning:\n';
  assert.equal(bumpFor(body), 'minor');
});

test('a removed method is a minor bump', () => {
  assert.equal(bumpFor('## Python SDK Changes:\n* `gr4vy.payouts.get()`: **Removed**\n'), 'minor');
});

const withBump = (body, bump) => body.replace(/^Version Bump Type: \[\w+\] - .*$/m, `Version Bump Type: [${bump}] - 👤 (manual)`);

test('a patch PR that adds something changes to minor', () => {
  assert.deepEqual(decideBump(fixture('python-added')), { current: 'patch', bump: 'minor', change: true });
});

test('a PR already labelled minor needs no change', () => {
  assert.deepEqual(decideBump(withBump(fixture('python-added'), 'minor')), { current: 'minor', bump: 'minor', change: false });
});

test("Speakeasy's own major bump is never lowered", () => {
  assert.deepEqual(decideBump(withBump(fixture('python-updated'), 'major')), { current: 'major', bump: 'major', change: false });
});

test('a PR with no description, no changes or no readable bump is left alone', () => {
  assert.equal(decideBump(null), null);
  assert.equal(decideBump(fixture('python-no-changes')), null);
  assert.equal(decideBump(fixture('python-added').replace(/^Version Bump Type:.*$/m, '')), null);
});

test('adding or removing a whole request or response is a minor bump', () => {
  assert.equal(bumpFor('## Python SDK Changes:\n* `gr4vy.payouts.create()`:  `request_body` **Added**\n'), 'minor');
  assert.equal(bumpFor('## Python SDK Changes:\n* `gr4vy.payouts.get()`:  `response` **Removed**\n'), 'minor');
});

test("once Speakeasy takes the label, its bolded manual line ends the wait", () => {
  const after = fixture('python-added').replace(/^Version Bump Type: .*$/m, '**Version Bump Type: [minor] - 👤 (manual)**');
  assert.equal(decideBump(after), null);
});
