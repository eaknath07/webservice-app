import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
const output=`${process.argv[2] ?? 'build'}/public`;
await mkdir(output,{recursive:true});
await Promise.all([
  build({entryPoints:['ui/main.tsx'],bundle:true,minify:true,platform:'browser',outfile:`${output}/app.js`}),
  copyFile('ui/index.html',`${output}/index.html`),
  copyFile('ui/styles.css',`${output}/styles.css`),
  copyFile('ui/enhancements.css',`${output}/enhancements.css`),
]);
