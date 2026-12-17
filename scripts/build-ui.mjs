import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
await mkdir('build/public',{recursive:true});
await Promise.all([
  build({entryPoints:['ui/main.tsx'],bundle:true,minify:true,platform:'browser',outfile:'build/public/app.js'}),
  copyFile('ui/index.html','build/public/index.html'),
  copyFile('ui/styles.css','build/public/styles.css'),
  copyFile('ui/enhancements.css','build/public/enhancements.css'),
]);
