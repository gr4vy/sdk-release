import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bumpFor } from '../guard/release-notes.mjs';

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
