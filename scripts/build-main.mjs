import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', sourcemap: true, external: ['electron'], logLevel: 'info' };
const jobs = [
  { ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.js' },
  { ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.js' },
];
if (watch) for (const j of jobs) await (await context(j)).watch();
else await Promise.all(jobs.map((j) => build(j)));
