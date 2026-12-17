import express from 'express';
import type { ErrorRequestHandler } from 'express';
import type { DataSource } from 'typeorm';
import { fileURLToPath } from 'node:url';
import { HttpError, fail, route } from './http.js';
import { workspace } from './workspace.js';
import { delivery } from './delivery.js';
import { operations } from './operations.js';
import { insights } from './insights.js';

export function createApp(source:DataSource) {
  const app=express();
  const frameAncestors=process.env.WORKSPHERE_PREVIEW==='1'
    ? 'https://revolte.ai https://*.revolte.ai https://revolte.io https://*.revolte.io'
    : "'none'";
  app.disable('x-powered-by');
  app.use((_req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':`default-src 'self'; object-src 'none'; frame-ancestors ${frameAncestors}; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'`});
    next();
  });
  app.get(['/health','/user-vault/health'],(_req,res)=>res.json({success:true}));
  app.get('/ready',route(async(_req,res)=>{
    try { await source.query('SELECT 1 FROM organizations LIMIT 1'); res.json({ready:true}); }
    catch { res.status(503).json({ready:false}); }
  }));
  app.use('/api/v1',(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
      const origin=req.get('origin');
      const expected=process.env.PUBLIC_ORIGIN ?? `${req.protocol}://${req.get('host')}`;
      if (req.get('sec-fetch-site')==='cross-site'||(origin && origin!==expected)) fail(403,'Cross-origin request blocked');
      if (req.method!=='DELETE' && !req.is('application/json')) fail(415,'Expected application/json');
    }
    next();
  });
  app.use('/api/v1',express.json({limit:'96kb'}),workspace(source),delivery(source),operations(source),insights(source));
  app.use('/api',(_req,res)=>res.status(404).json({error:'Endpoint not found'}));
  const assets=fileURLToPath(new URL('../public/',import.meta.url));
  app.use(express.static(assets));
  const errors:ErrorRequestHandler=(err,_req,res,_next)=>{
    if (err instanceof HttpError) { res.status(err.status).json({error:err.message}); return; }
    if (err.status===400||err.status===413) { res.status(err.status).json({error:'Invalid request body'}); return; }
    if (['23503','23505','23514','22P02','22008'].includes(err.code)) { res.status(409).json({error:'This change conflicts with existing workspace data'}); return; }
    console.error('WorkSphere request failed:',err.code ?? err.name);
    res.status(500).json({error:'Unexpected server error'});
  };
  app.use(errors);
  return app;
}
