// Fails the build when the tracker outgrows its budget.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const LIMIT = 2048;
const size = gzipSync(readFileSync('dist/client/p.js'), { level: 9 }).length;
console.log(`tracker: ${size} bytes gzipped (limit ${LIMIT})`);
if (size > LIMIT) process.exit(1);
