import { build } from 'esbuild';
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const entries = readdirSync('test').filter((f) => f.endsWith('.test.ts')).map((f) => `test/${f}`);
await build({ entryPoints: entries, outdir: '.test-out', bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', external: ['electron'] });
const r = spawnSync(process.execPath, ['--test', ...entries.map((e) => e.replace('test/', '.test-out/').replace('.ts', '.js'))], { stdio: 'inherit' });
process.exit(r.status ?? 1);
