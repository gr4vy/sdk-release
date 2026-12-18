import { readFileSync, writeFileSync } from 'node:fs';
import { rewrite } from './release-notes.mjs';

const file = process.env.NOTES_FILE;
const notes = rewrite(readFileSync(file, 'utf8'));
if (notes) writeFileSync(file, notes);
console.log(notes ? `Added a summary to ${file}` : `Nothing to summarise in ${file}`);
