import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import type {DataSource} from 'typeorm';
import {audit,choice,date,fail,first,number,route,text,uuid} from './http.js';
import {allow,scopeFor} from './identity.js';
import {args,notify,priorities,projectFor,projectScope,projectStates,taskFor,taskScope,taskStates} from './policy.js';
import type {DB} from './db.js';

const optId=(v:unknown)=>v ? uuid(v) : null;
const optDate=(v:unknown)=>v ? date(v) : null;
function dates(b:Record<string,unknown>){const a=optDate(b.start_date), z=optDate(b.due_date);if(a&&z&&a>z)fail(400,'Finish date must follow start');return [a,z];}
function idList(value:unknown){if(value===undefined)return [];if(!Array.isArray(value)||value.length>50)fail(400,'Expected up to 50 identifiers');return [...new Set(value.map(uuid))];}
async function lockProject(tx:DB,org:string,id:string){await tx.query('SELECT id FROM projects WHERE org_id=$1 AND id=$2 FOR UPDATE',[org,id]);}
async function member(tx:DB,org:string,id:string|null,allowed:string[],team:string|null=null){
  if(id&&!await first(tx,'SELECT user_id FROM memberships WHERE org_id=$1 AND user_id=$2 AND role=ANY($3) AND ($4::uuid IS NULL OR team_id=$4)',[org,id,allowed,team]))fail(400,'Pick an eligible workspace member');
}
export function delivery(source:DataSource){
  const r=Router(), db=source.manager, prefix='/orgs/:orgId';
  r.get(prefix+'/projects',route(async(req,res)=>{
    const s=await scopeFor(db,req);
    const minimal='p.id,p.name,p.description,p.status,p.priority,p.start_date,p.due_date';
    const columns=s.role==='client'?minimal:`${minimal},p.manager_id,p.client_id,p.team_id,
      CASE WHEN $2 IN ('admin','manager') THEN p.budget_cents END AS budget_cents,
      CASE WHEN $2 IN ('admin','manager') THEN p.contract_cents END AS contract_cents,p.estimated_minutes,
      CASE WHEN p.status IN ('Completed','Cancelled') THEN 'Closed' WHEN p.due_date<CURRENT_DATE OR EXISTS(SELECT 1 FROM tasks t WHERE (t.org_id,t.project_id)=(p.org_id,p.id) AND t.deleted_at IS NULL AND t.due_date<CURRENT_DATE AND t.status<>'Done') THEN 'Needs attention' ELSE 'On track' END AS health`;
    res.json(await db.query(`SELECT ${columns} FROM projects p WHERE p.org_id=$1 AND ${projectScope} AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 500`,args(s)));
  }));
  r.post(prefix+'/projects',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const b=req.body??{}, [start,due]=dates(b);
    const name=text(b.name), desc=text(b.description??'',12000,false), priority=choice(b.priority??'Medium',priorities), team=optId(b.team_id), client=optId(b.client_id);
    const budget=number(b.budget_cents??0,0,10000000000), estimate=number(b.estimated_minutes??0,0,10000000);
    const manager=s.role==='admin'&&b.manager_id?uuid(b.manager_id):s.user.id, contract=b.contract_cents==null?null:number(b.contract_cents,0,10000000000);
    res.status(201).json(await source.transaction(async tx=>{
      await member(tx,s.org,manager,['admin','manager']);await member(tx,s.org,client,['client']);
      const p=(await first<{id:string}>(tx,'INSERT INTO projects(org_id,name,description,priority,start_date,due_date,manager_id,team_id,client_id,budget_cents,estimated_minutes,contract_cents) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id',[s.org,name,desc,priority,start,due,manager,team,client,budget,estimate,contract]))!;
      await audit(tx,s.org,s.user.id,'project.created',p.id);return p;
    }));
  }));
  r.patch(prefix+'/projects/:id',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const id=uuid(req.params.id), b=req.body??{};
    await source.transaction(async tx=>{
      await lockProject(tx,s.org,id);const p=await projectFor(tx,s,id,true);
      if(b.deleted!==undefined){if(typeof b.deleted!=='boolean')fail(400,'Invalid trash action');await tx.query('UPDATE projects SET deleted_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE org_id=$1 AND id=$2',[s.org,id,b.deleted]);await audit(tx,s.org,s.user.id,b.deleted?'project.deleted':'project.restored',id);return;}
      if(p.deleted_at)fail(404,'Project not found');
      const state=b.status===undefined?p.status:choice(b.status,projectStates);
      const columns:Record<string,unknown>={status:state};
      if(b.name!==undefined)columns.name=text(b.name);
      if(b.description!==undefined)columns.description=text(b.description,12000,false);
      if(b.priority!==undefined)columns.priority=choice(b.priority,priorities);
      if(b.budget_cents!==undefined)columns.budget_cents=number(b.budget_cents,0,10000000000);
      if(b.contract_cents!==undefined)columns.contract_cents=b.contract_cents===null?null:number(b.contract_cents,0,10000000000);
      if(b.estimated_minutes!==undefined)columns.estimated_minutes=number(b.estimated_minutes,0,10000000);
      if(b.start_date!==undefined)columns.start_date=optDate(b.start_date);
      if(b.due_date!==undefined)columns.due_date=optDate(b.due_date);
      if(b.team_id!==undefined)columns.team_id=optId(b.team_id);
      if(b.client_id!==undefined){columns.client_id=optId(b.client_id);await member(tx,s.org,columns.client_id as string|null,['client']);}
      if(b.manager_id!==undefined&&s.role==='admin'){columns.manager_id=uuid(b.manager_id);await member(tx,s.org,columns.manager_id as string,['admin','manager']);}
      const entries=Object.entries(columns);
      await tx.query(`UPDATE projects SET ${entries.map(([key],i)=>`${key}=$${i+3}`).join(',')},completed_at=CASE WHEN $3='Completed' THEN coalesce(completed_at,now()) ELSE NULL END WHERE org_id=$1 AND id=$2`,[s.org,id,...entries.map(e=>e[1])]);
      if(state!==p.status){const key=randomUUID();await notify(tx,s.org,p.manager_id,'project',`${p.name} is now ${state}`,key);await notify(tx,s.org,(columns.client_id===undefined?p.client_id:columns.client_id) as string|null,'project',`${p.name} is now ${state}`,key);}
      await audit(tx,s.org,s.user.id,'project.updated',id);
    });res.status(204).end();
  }));
  r.get(prefix+'/trash',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');
    const projects=await db.query(`SELECT p.id,p.name FROM projects p WHERE p.org_id=$1 AND ${projectScope} AND p.deleted_at IS NOT NULL`,args(s));
    const tasks=await db.query(`SELECT t.id,t.title FROM tasks t JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id) WHERE t.org_id=$1 AND ${taskScope} AND p.deleted_at IS NULL AND t.deleted_at IS NOT NULL`,args(s));
    res.json({projects,tasks});
  }));
  r.get(prefix+'/tasks',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');
    res.json(await db.query(`SELECT t.*,p.name AS project_name,u.name AS assignee,
      (SELECT coalesce(sum(w.minutes),0)::int FROM work_logs w WHERE w.org_id=t.org_id AND w.task_id=t.id AND ($2<>'employee' OR w.user_id=$3)) AS actual_minutes,
      EXISTS(SELECT 1 FROM dependencies d JOIN tasks prior ON (prior.org_id,prior.id)=(d.org_id,d.prerequisite) WHERE d.org_id=t.org_id AND d.task_id=t.id AND prior.status<>'Done') AS blocked
      FROM tasks t JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id) LEFT JOIN users u ON u.id=t.assignee_id
      WHERE t.org_id=$1 AND ${taskScope} AND p.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY t.created_at DESC LIMIT 1000`,args(s)));
  }));
  r.post(prefix+'/tasks',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead');const b=req.body??{}, project=uuid(b.project_id), [start,due]=dates(b);
    const title=text(b.title), description=text(b.description??'',16000,false), priority=choice(b.priority??'Medium',priorities), assignee=optId(b.assignee_id);
    const estimate=number(b.estimated_minutes??0,0,10000000), parent=optId(b.parent_id), collaborators=idList(b.collaborators);
    const labels=b.labels===undefined?[]:Array.isArray(b.labels)&&b.labels.length<=20?b.labels.map((x:unknown)=>text(x,40)):fail(400,'Invalid labels');
    const custom=b.custom_fields??{};if(typeof custom!=='object'||Array.isArray(custom)||JSON.stringify(custom).length>4000)fail(400,'Invalid custom fields');
    res.status(201).json(await source.transaction(async tx=>{
      await lockProject(tx,s.org,project);await projectFor(tx,s,project);
      await member(tx,s.org,assignee,['admin','manager','lead','employee'],s.role==='lead'?s.team_id:null);
      for(const id of collaborators)await member(tx,s.org,id,['admin','manager','lead','employee'],s.role==='lead'?s.team_id:null);
      if(parent&&!await first(tx,'SELECT id FROM tasks WHERE org_id=$1 AND project_id=$2 AND id=$3 AND deleted_at IS NULL',[s.org,project,parent]))fail(400,'Parent task must belong to this project');
      const t=(await first<{id:string}>(tx,`INSERT INTO tasks(org_id,project_id,title,description,priority,start_date,due_date,assignee_id,estimated_minutes,parent_id,labels,custom_fields)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,[s.org,project,title,description,priority,start,due,assignee,estimate,parent,labels,JSON.stringify(custom)]))!;
      for(const id of collaborators)await tx.query('INSERT INTO collaborators(org_id,task_id,user_id) VALUES($1,$2,$3)',[s.org,t.id,id]);
      await notify(tx,s.org,assignee,'assignment',`Assigned to you: ${title}`,`assigned:${t.id}`);
      await audit(tx,s.org,s.user.id,'task.created',t.id);return t;
    }));
  }));
  r.patch(prefix+'/tasks/:id',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const id=uuid(req.params.id),b=req.body??{};
    await source.transaction(async tx=>{
      const initial=await taskFor(tx,s,id,s.role!=='employee');await lockProject(tx,s.org,initial.project_id);
      const t=await taskFor(tx,s,id,s.role!=='employee');
      if(s.role==='employee'&&Object.keys(b).some(key=>key!=='status'))fail(403,'Employees can update task status only');
      if(b.deleted!==undefined){allow(s,'admin','manager');if(typeof b.deleted!=='boolean')fail(400,'Invalid trash action');
        if(b.deleted&&await first(tx,'SELECT task_id FROM dependencies WHERE org_id=$1 AND prerequisite=$2 LIMIT 1',[s.org,id]))fail(409,'Remove dependent links before deleting this task');
        await tx.query('UPDATE tasks SET deleted_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE org_id=$1 AND id=$2',[s.org,id,b.deleted]);
        await audit(tx,s.org,s.user.id,b.deleted?'task.deleted':'task.restored',id);return;
      }
      await taskFor(tx,s,id);
      const cols:Record<string,unknown>={};
      if(b.status!==undefined){const state=choice(b.status,taskStates);
        if(state!=='Todo'&&await first(tx,`SELECT 1 FROM dependencies d JOIN tasks t ON (t.org_id,t.id)=(d.org_id,d.prerequisite) WHERE d.org_id=$1 AND d.task_id=$2 AND t.status<>'Done' LIMIT 1`,[s.org,id]))fail(409,'Complete the prerequisites first');
        if(t.status==='Done'&&state!=='Done'&&await first(tx,`SELECT 1 FROM dependencies d JOIN tasks t ON (t.org_id,t.id)=(d.org_id,d.task_id) WHERE d.org_id=$1 AND d.prerequisite=$2 AND t.status<>'Todo' AND t.deleted_at IS NULL LIMIT 1`,[s.org,id]))fail(409,'A dependent task has already started');
        cols.status=state;
      }
      if(b.title!==undefined)cols.title=text(b.title);
      if(b.description!==undefined)cols.description=text(b.description,16000,false);
      if(b.priority!==undefined)cols.priority=choice(b.priority,priorities);
      if(b.start_date!==undefined)cols.start_date=optDate(b.start_date);
      if(b.due_date!==undefined)cols.due_date=optDate(b.due_date);
      if(b.estimated_minutes!==undefined)cols.estimated_minutes=number(b.estimated_minutes,0,10000000);
      if(b.assignee_id!==undefined){const assignee=optId(b.assignee_id);await member(tx,s.org,assignee,['admin','manager','lead','employee'],s.role==='lead'?s.team_id:null);cols.assignee_id=assignee;if(assignee!==t.assignee_id)await notify(tx,s.org,assignee,'assignment',`Assigned to you: ${t.title}`,randomUUID());}
      if(b.labels!==undefined){if(!Array.isArray(b.labels)||b.labels.length>20)fail(400,'Invalid labels');cols.labels=b.labels.map((x:unknown)=>text(x,40));}
      if(b.custom_fields!==undefined){if(!b.custom_fields||typeof b.custom_fields!=='object'||Array.isArray(b.custom_fields)||JSON.stringify(b.custom_fields).length>4000)fail(400,'Invalid custom fields');cols.custom_fields=JSON.stringify(b.custom_fields);}
      if(b.collaborators!==undefined){const people=idList(b.collaborators);await tx.query('DELETE FROM collaborators WHERE org_id=$1 AND task_id=$2',[s.org,id]);for(const person of people){await member(tx,s.org,person,['admin','manager','lead','employee'],s.role==='lead'?s.team_id:null);await tx.query('INSERT INTO collaborators(org_id,task_id,user_id) VALUES($1,$2,$3)',[s.org,id,person]);}}
      const entries=Object.entries(cols);if(entries.length)await tx.query(`UPDATE tasks SET ${entries.map(([key],i)=>`${key}=$${i+3}`).join(',')} WHERE org_id=$1 AND id=$2`,[s.org,id,...entries.map(e=>e[1])]);
      await audit(tx,s.org,s.user.id,'task.updated',id);
    });res.status(204).end();
  }));
  r.post(prefix+'/tasks/:id/dependencies',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead');const id=uuid(req.params.id), prior=uuid(req.body?.prerequisite);
    await source.transaction(async tx=>{
      const t=await taskFor(tx,s,id);await lockProject(tx,s.org,t.project_id);const active=await taskFor(tx,s,id), p=await taskFor(tx,s,prior);
      if(p.project_id!==active.project_id)fail(400,'Dependencies must be in the same project');
      if(req.body.remove===true){await tx.query('DELETE FROM dependencies WHERE org_id=$1 AND task_id=$2 AND prerequisite=$3',[s.org,id,prior]);}
      else {
        if(active.status!=='Todo'&&p.status!=='Done')fail(409,'Move the task to Todo before adding an incomplete dependency');
        const cycle=await first(tx,`WITH RECURSIVE ancestors(id) AS (SELECT $3::uuid UNION SELECT d.prerequisite FROM dependencies d JOIN ancestors a ON a.id=d.task_id WHERE d.org_id=$1 AND d.project_id=$2) SELECT id FROM ancestors WHERE id=$4`,[s.org,active.project_id,prior,id]);
        if(cycle)fail(409,'This dependency would create a cycle');
        await tx.query('INSERT INTO dependencies(org_id,project_id,task_id,prerequisite) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[s.org,active.project_id,id,prior]);
      }await audit(tx,s.org,s.user.id,'task.dependencies_changed',id);
    });res.status(204).end();
  }));
  r.get(prefix+'/tasks/:id/details',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const t=await taskFor(db,s,uuid(req.params.id));
    const params=[s.org,t.id];
    const [comments,history,dependencies,collaborators,files]=await Promise.all([
      db.query('SELECT c.id,c.body,c.created_at,u.name FROM comments c JOIN users u ON u.id=c.author_id WHERE c.org_id=$1 AND c.task_id=$2 ORDER BY c.created_at LIMIT 200',params),
      db.query('SELECT id,action,created_at FROM audit WHERE org_id=$1 AND entity=$2 ORDER BY id DESC LIMIT 100',params),
      db.query('SELECT prerequisite AS id FROM dependencies WHERE org_id=$1 AND task_id=$2',params),
      db.query('SELECT u.id,u.name FROM collaborators c JOIN users u ON u.id=c.user_id WHERE c.org_id=$1 AND c.task_id=$2',params),
      db.query('SELECT id,name FROM attachments WHERE org_id=$1 AND task_id=$2',params),
    ]);res.json({comments,history,dependencies,collaborators,files});
  }));
  r.post(prefix+'/tasks/:id/comments',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const id=uuid(req.params.id),body=text(req.body?.body,5000);
    await source.transaction(async tx=>{await taskFor(tx,s,id);await tx.query('INSERT INTO comments(org_id,task_id,author_id,body) VALUES($1,$2,$3,$4)',[s.org,id,s.user.id,body]);await audit(tx,s.org,s.user.id,'task.commented',id);});res.status(201).json({saved:true});
  }));
  r.get(prefix+'/projects/:id/details',route(async(req,res)=>{
    const s=await scopeFor(db,req), p=await projectFor(db,s,uuid(req.params.id)), params=[s.org,p.id];
    res.json({milestones:await db.query('SELECT id,name,due_date,completed_at FROM milestones WHERE org_id=$1 AND project_id=$2 ORDER BY due_date',params),
      files:['admin','manager','lead'].includes(s.role)?await db.query('SELECT id,name FROM attachments WHERE org_id=$1 AND project_id=$2 AND task_id IS NULL',params):[]});
  }));
  r.post(prefix+'/projects/:id/milestones',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const id=uuid(req.params.id);
    await source.transaction(async tx=>{
      await projectFor(tx,s,id);
      await tx.query('INSERT INTO milestones(org_id,project_id,name,due_date) VALUES($1,$2,$3,$4)',[s.org,id,text(req.body?.name),optDate(req.body?.due_date)]);
      await audit(tx,s.org,s.user.id,'milestone.created',id);
    });res.status(201).json({saved:true});
  }));
  r.patch(prefix+'/projects/:id/milestones/:milestone',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const id=uuid(req.params.id), milestone=uuid(req.params.milestone);
    await source.transaction(async tx=>{
      const p=await projectFor(tx,s,id);
      const m=await first<{name:string}>(tx,'WITH updated AS (UPDATE milestones SET completed_at=now() WHERE org_id=$1 AND project_id=$2 AND id=$3 AND completed_at IS NULL RETURNING name) SELECT name FROM updated',[s.org,id,milestone]);
      if(!m)fail(404,'Open milestone not found');
      for(const who of [p.manager_id,p.client_id])await notify(tx,s.org,who,'milestone',`Milestone complete: ${m.name}`,`milestone:${milestone}`);
      await audit(tx,s.org,s.user.id,'milestone.completed',milestone);
    });res.status(204).end();
  }));
  r.post(prefix+'/projects/:id/files',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const p=await projectFor(db,s,uuid(req.params.id)), task=optId(req.body?.task_id);
    if(task){if((await taskFor(db,s,task)).project_id!==p.id)fail(404,'Task not found');}else allow(s,'admin','manager','lead');
    const name=text(req.body?.name,120), encoded=text(req.body?.content,80000);if(!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded))fail(400,'Invalid file content');
    const content=Buffer.from(encoded,'base64');if(!content.length||content.length>60000)fail(400,'Files must be no larger than 60 KB');
    res.status(201).json(await source.transaction(async tx=>{
      const file=(await first<{id:string}>(tx,'INSERT INTO attachments(org_id,project_id,task_id,name,content) VALUES($1,$2,$3,$4,$5) RETURNING id,name',[s.org,p.id,task,name,content]))!;
      await audit(tx,s.org,s.user.id,'file.uploaded',file.id);return file;
    }));
  }));
  r.get(prefix+'/files/:id',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');
    const file=await first<{project_id:string;task_id:string|null;name:string;content:Buffer}>(db,'SELECT project_id,task_id,name,content FROM attachments WHERE org_id=$1 AND id=$2',[s.org,uuid(req.params.id)]);
    if(!file)fail(404,'File not found');await projectFor(db,s,file.project_id);
    if(file.task_id)await taskFor(db,s,file.task_id);else allow(s,'admin','manager','lead');
    res.attachment(file.name).type('application/octet-stream').send(file.content);
  }));
  return r;
}
