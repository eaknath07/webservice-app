import {Router} from 'express';
import type {DataSource} from 'typeorm';
import {audit,choice,date,fail,first,number,route,text,uuid} from './http.js';
import {allow,scopeFor} from './identity.js';
import {args,projectFor,projectScope,taskFor,taskScope} from './policy.js';
import {csvCell,textPdf} from './exports.js';

type ReportRow={id:string;name:string;status:string;completed_at:string|null;budget_cents:string;contract_cents:string|null;estimated_minutes:number;actual_minutes:number;actual_cents:number;billable_minutes:number;overdue:number;done:number};
const optId=(x:unknown)=>x?uuid(x):null;
export function insights(source:DataSource){
  const r=Router(),db=source.manager,prefix='/orgs/:orgId';
  r.get(prefix+'/reports',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');
    const project=optId(req.query.project), team=optId(req.query.team), employee=optId(req.query.employee), since=req.query.from?date(req.query.from):null, until=req.query.to?date(req.query.to):null;
    if(since&&until&&since>until)fail(400,'End date must follow start');
    const params=[...args(s),project,team,employee,since,until];
    const rows=await db.query<ReportRow[]>(`SELECT p.id,p.name,p.status,p.budget_cents,p.contract_cents,p.estimated_minutes,p.completed_at,
      coalesce(w.actual_minutes,0)::int AS actual_minutes,coalesce(w.billable_minutes,0)::int AS billable_minutes,coalesce(w.actual_cents,0)::float8 AS actual_cents,
      coalesce(q.overdue,0)::int AS overdue,coalesce(q.done,0)::int AS done FROM projects p
      LEFT JOIN LATERAL (SELECT sum(w.minutes) AS actual_minutes,sum(w.minutes) FILTER(WHERE w.billable) AS billable_minutes,
       round(sum(w.minutes::numeric*w.rate_cents)/60) AS actual_cents
       FROM work_logs w JOIN tasks t ON (t.org_id,t.id)=(w.org_id,w.task_id)
       JOIN timesheets s ON (s.org_id,s.user_id,s.week)=(w.org_id,w.user_id,w.week)
       WHERE (t.org_id,t.project_id)=(p.org_id,p.id) AND s.state='approved' AND ($7::uuid IS NULL OR $7=w.user_id)
       AND ($8::date IS NULL OR w.work_date>=$8) AND ($9::date IS NULL OR w.work_date<=$9)) w ON true
      LEFT JOIN LATERAL (SELECT count(*) FILTER(WHERE t.due_date<current_date AND t.status<>'Done') AS overdue,
       count(*) FILTER(WHERE t.status='Done') AS done FROM tasks t WHERE (t.org_id,t.project_id)=(p.org_id,p.id)
       AND t.deleted_at IS NULL AND ($7::uuid IS NULL OR t.assignee_id=$7) AND ($8::date IS NULL OR t.due_date>=$8) AND ($9::date IS NULL OR t.due_date<=$9)) q ON true
      WHERE p.org_id=$1 AND ${projectScope} AND p.deleted_at IS NULL AND ($5::uuid IS NULL OR p.id=$5) AND ($6::uuid IS NULL OR p.team_id=$6)
      AND ($7::uuid IS NULL OR w.actual_minutes IS NOT NULL OR EXISTS(SELECT 1 FROM tasks t WHERE (t.org_id,t.project_id)=(p.org_id,p.id) AND t.assignee_id=$7 AND t.deleted_at IS NULL)) ORDER BY p.name`,params);
    const people=await db.query(`SELECT u.name,m.user_id AS id,m.weekly_minutes,sum(w.minutes)::int AS approved_minutes,
      sum(w.minutes) FILTER(WHERE w.billable)::int AS billable_minutes FROM work_logs w
      JOIN tasks t ON (t.org_id,t.id)=(w.org_id,w.task_id) JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id)
      JOIN memberships m ON (m.org_id,m.user_id)=(w.org_id,w.user_id) JOIN users u ON u.id=w.user_id
      JOIN timesheets s ON (s.org_id,s.user_id,s.week)=(w.org_id,w.user_id,w.week)
      WHERE p.org_id=$1 AND ${projectScope} AND p.deleted_at IS NULL AND s.state='approved'
      AND ($5::uuid IS NULL OR p.id=$5) AND ($6::uuid IS NULL OR p.team_id=$6) AND ($7::uuid IS NULL OR w.user_id=$7)
      AND ($8::date IS NULL OR w.work_date>=$8) AND ($9::date IS NULL OR w.work_date<=$9) GROUP BY u.name,m.user_id,m.weekly_minutes ORDER BY u.name`,params);
    const format=req.query.format;
    if(format==='csv'){
      const headings=['Project','Status','Allocated budget (cents)','Planned minutes','Approved minutes','Billable minutes','Actual labor (cents)','Budget remaining (cents)','Contract value (cents)','Revenue less labor (cents)','Overdue tasks','Completed tasks'];
      const cells=rows.map(p=>[p.name,p.status,Number(p.budget_cents),p.estimated_minutes,p.actual_minutes,p.billable_minutes,p.actual_cents,Number(p.budget_cents)-p.actual_cents,p.contract_cents,p.contract_cents===null?null:Number(p.contract_cents)-p.actual_cents,p.overdue,p.done]);
      res.attachment('worksphere-projects.csv').type('text/csv').send([headings,...cells].map(row=>row.map(csvCell).join(',')).join('\r\n'));return;
    }
    if(format==='pdf'){
      const lines=rows.flatMap(p=>[`${p.name} | ${p.status}`,`  Budget ${p.budget_cents} cents | actual ${p.actual_cents} cents | planned ${p.estimated_minutes} min | approved ${p.actual_minutes} min`, `  Overdue ${p.overdue} | completed ${p.done} | revenue less labor ${p.contract_cents===null?'not set':`${Number(p.contract_cents)-p.actual_cents} cents`}`]);
      res.attachment('worksphere-projects.pdf').type('application/pdf').send(textPdf('WorkSphere project report',lines));return;
    }
    if(format!==undefined)fail(400,'Invalid export format');
    const trends:Record<string,number>={};
    for(const p of rows){if(!p.completed_at)continue;const at=new Date(p.completed_at).toISOString().slice(0,10);if((since&&at<since)||(until&&at>until))continue;const month=at.slice(0,7);trends[month]=(trends[month]??0)+1;}
    res.json({projects:rows,people,trends});
  }));
  r.get(prefix+'/search',route(async(req,res)=>{
    const s=await scopeFor(db,req);const q=text(req.query.q,100), params=[...args(s),q];
    const projects=await db.query(`SELECT p.id,p.name FROM projects p WHERE p.org_id=$1 AND ${projectScope} AND p.deleted_at IS NULL AND strpos(lower(p.name),lower($5))>0 ORDER BY p.name LIMIT 15`,params);
    const tasks=s.role==='client'?[]:await db.query(`SELECT t.id,t.title AS name FROM tasks t JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id) WHERE t.org_id=$1 AND ${taskScope} AND p.deleted_at IS NULL AND t.deleted_at IS NULL AND strpos(lower(t.title),lower($5))>0 ORDER BY t.title LIMIT 15`,params);
    const members=['admin','manager','lead'].includes(s.role)?await db.query(`SELECT u.id,u.name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND ($2<>'lead' OR m.team_id=$3) AND strpos(lower(u.name),lower($4))>0 ORDER BY u.name LIMIT 15`,[s.org,s.role,s.team_id,q]):[];
    res.json({projects,tasks,members});
  }));
  r.get(prefix+'/notifications',route(async(req,res)=>{
    const s=await scopeFor(db,req);
    const entries=await db.query('SELECT id,kind,message,created_at,read_at FROM notifications WHERE org_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 100',[s.org,s.user.id]);
    const preference=await first<{deadlines:boolean}>(db,'SELECT deadlines FROM notification_preferences WHERE org_id=$1 AND user_id=$2',[s.org,s.user.id]);
    res.json({entries,deadlines:preference?.deadlines??true});
  }));
  r.patch(prefix+'/notifications/:id',route(async(req,res)=>{
    const s=await scopeFor(db,req);if(typeof req.body?.read!=='boolean')fail(400,'Invalid read state');
    const row=await first(db,'WITH changed AS (UPDATE notifications SET read_at=CASE WHEN $4 THEN now() ELSE NULL END WHERE org_id=$1 AND user_id=$2 AND id=$3 RETURNING id) SELECT id FROM changed',[s.org,s.user.id,uuid(req.params.id),req.body.read]);
    if(!row)fail(404,'Notification not found');res.status(204).end();
  }));
  r.patch(prefix+'/notification-preferences',route(async(req,res)=>{
    const s=await scopeFor(db,req);if(typeof req.body?.deadlines!=='boolean')fail(400,'Invalid preference');
    await db.query('INSERT INTO notification_preferences(org_id,user_id,deadlines) VALUES($1,$2,$3) ON CONFLICT(org_id,user_id) DO UPDATE SET deadlines=excluded.deadlines',[s.org,s.user.id,req.body.deadlines]);res.status(204).end();
  }));
  r.get(prefix+'/views',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');
    res.json(await db.query('SELECT id,name,search,layout FROM saved_views WHERE org_id=$1 AND user_id=$2 ORDER BY name LIMIT 50',[s.org,s.user.id]));
  }));
  r.post(prefix+'/views',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const b=req.body??{};
    res.status(201).json(await first(db,'INSERT INTO saved_views(org_id,user_id,name,search,layout) VALUES($1,$2,$3,$4,$5) RETURNING id',[s.org,s.user.id,text(b.name),text(b.search??'',100,false),choice(b.layout,['Board','Table','Calendar'])]));
  }));
  r.post(prefix+'/tasks/:id/recurrence',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead');const id=uuid(req.params.id);
    const days=number(req.body?.interval_days,1,365), next=date(req.body?.next_date);
    if(next<new Date().toISOString().slice(0,10))fail(400,'First occurrence must be today or later');
    await source.transaction(async tx=>{await taskFor(tx,s,id);await tx.query('INSERT INTO recurrence(org_id,task_id,next_date,interval_days) VALUES($1,$2,$3,$4) ON CONFLICT(org_id,task_id) DO UPDATE SET next_date=excluded.next_date,interval_days=excluded.interval_days',[s.org,id,next,days]);await audit(tx,s.org,s.user.id,'task.recurrence_updated',id);});res.status(204).end();
  }));
  r.get(prefix+'/templates',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');res.json(await db.query('SELECT id,name FROM project_templates WHERE org_id=$1 ORDER BY name LIMIT 100',[s.org]));
  }));
  r.post(prefix+'/templates',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const project=uuid(req.body?.project_id), name=text(req.body?.name);
    res.status(201).json(await source.transaction(async tx=>{
      await projectFor(tx,s,project);
      const row=(await first<{id:string}>(tx,`INSERT INTO project_templates(org_id,name,configuration) SELECT $1,$3,jsonb_build_object('description',p.description,'priority',p.priority,'estimated_minutes',p.estimated_minutes,
        'tasks',coalesce((SELECT jsonb_agg(jsonb_build_object('title',t.title,'description',t.description,'priority',t.priority,'estimate',t.estimated_minutes)) FROM tasks t WHERE (t.org_id,t.project_id)=(p.org_id,p.id) AND t.deleted_at IS NULL),'[]')) FROM projects p WHERE p.org_id=$1 AND p.id=$2 RETURNING id`,[s.org,project,name]))!;
      await audit(tx,s.org,s.user.id,'template.created',row.id);return row;
    }));
  }));
  r.post(prefix+'/templates/:id/instantiate',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const id=uuid(req.params.id), name=text(req.body?.name);
    res.status(201).json(await source.transaction(async tx=>{
      const row=await first<{id:string}>(tx,`INSERT INTO projects(org_id,name,description,manager_id,priority,estimated_minutes)
        SELECT $1,$3,configuration->>'description',$4,configuration->>'priority',(configuration->>'estimated_minutes')::int FROM project_templates WHERE org_id=$1 AND id=$2 RETURNING id`,[s.org,id,name,s.user.id]);
      if(!row)fail(404,'Template not found');
      await tx.query(`INSERT INTO tasks(org_id,project_id,title,description,priority,estimated_minutes)
        SELECT $1,$3,t->>'title',t->>'description',t->>'priority',(t->>'estimate')::int FROM project_templates, jsonb_array_elements(configuration->'tasks') t WHERE org_id=$1 AND id=$2`,[s.org,id,row.id]);
      await audit(tx,s.org,s.user.id,'project.created_from_template',row.id);return row;
    }));
  }));
  return r;
}
