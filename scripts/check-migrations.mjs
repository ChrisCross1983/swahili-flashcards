#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const directory = path.resolve('supabase/migrations');
const files = fs.readdirSync(directory).filter((name) => name.endsWith('.sql')).sort();
const versions = new Set();
for (const file of files) {
    const match = /^(\d{14})_[a-z0-9_]+\.sql$/.exec(file);
    if (!match) throw new Error(`Invalid migration filename: ${file}`);
    if (versions.has(match[1])) throw new Error(`Duplicate migration version: ${match[1]}`);
    versions.add(match[1]);
    if (!fs.readFileSync(path.join(directory, file), 'utf8').trim()) throw new Error(`Empty migration: ${file}`);
}
if (files.length === 0) throw new Error('No migrations found');
console.log(`Checked ${files.length} migration filenames and nonempty SQL files. No database was contacted.`);
