import { database } from './server/db.js';
import { createApp } from './server/app.js';
import { runJobs } from './server/jobs.js';
const source=await database().initialize();
const port=Number(process.env.PORT ?? '8080');
const server=createApp(source).listen(port,process.env.HOST ?? '0.0.0.0',()=>console.log(`WorkSphere listening on ${port}`));
let job:Promise<boolean>|undefined;
const timer=process.env.WORKSPHERE_JOBS==='off'?undefined:setInterval(()=>{
  if(!job)job=runJobs(source,new Date().toISOString().slice(0,10)).catch(()=>{console.error('WorkSphere scheduled jobs failed');return false;}).finally(()=>{job=undefined;});
},60000);
for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{
  if(timer)clearInterval(timer);
  server.close(()=>{void Promise.resolve(job).then(()=>source.destroy());});
});
