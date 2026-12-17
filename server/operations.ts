import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import type {DataSource} from 'typeorm';
import type {DB} from './db.js';
import {audit,choice,date,fail,first,number,route,text,uuid} from './http.js';
import {allow,scopeFor} from './identity.js';
import type {Scope} from './identity.js';
import {args,notify,projectFor,projectScope,taskFor} from './policy.js';
import {peakAllocation,weekOf} from './rules.js';

const nestedScope=`NOT EXISTS(SELECT 1 FROM work_logs w JOIN tasks t ON (t.org_id,t.id)=(w.org_id,w.task_id)
 JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id) WHERE (w.org_id,w.user_id,w.week)=(s.org_id,s.user_id,s.week) AND (NOT COALESCE(${projectScope},false)))`;
async function lockMember(tx:DB,org:string,user:string){return first<{role:string;rate_cents:number;weekly_minutes:number}>(tx,'SELECT role,rate_cents,weekly_minutes FROM memberships WHERE org_id=$1 AND user_id=$2 FOR UPDATE',[org,user]);}
async function ownSheet(tx:DB,s:Scope,week:string){
  await lockMember(tx,s.org,s.user.id);
  await tx.query('INSERT INTO timesheets(org_id,user_id,week) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[s.org,s.user.id,week]);
  return (await first<{state:string}>(tx,'SELECT state FROM timesheets WHERE org_id=$1 AND user_id=$2 AND week=$3',[s.org,s.user.id,week]))!.state;
}
export function operations(source:DataSource){
  const r=Router(),db=source.manager,prefix='/orgs/:orgId';
  r.get(prefix+'/allocations',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');
    const start=date(req.query.start), end=date(req.query.end);if(end<start||Date.parse(end)-Date.parse(start)>93*86400000)fail(400,'Select a period of up to 94 days');
    const people=await db.query(`SELECT m.user_id AS id,u.name,m.weekly_minutes,
      ARRAY(SELECT coalesce(sum(a.percent),0)::int FROM generate_series($2::date,$3::date,'1 day') d(day)
        LEFT JOIN allocations a ON a.org_id=m.org_id AND a.user_id=m.user_id AND d.day::date BETWEEN a.start_date AND a.end_date GROUP BY d.day ORDER BY d.day) AS daily,
      (SELECT coalesce(sum(w.minutes),0)::int FROM work_logs w JOIN timesheets ts ON (ts.org_id,ts.user_id,ts.week)=(w.org_id,w.user_id,w.week)
       JOIN tasks t ON (t.org_id,t.id)=(w.org_id,w.task_id) JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id)
       WHERE (w.org_id,w.user_id)=(m.org_id,m.user_id) AND w.work_date BETWEEN $2 AND $3 AND ts.state='approved' AND ($4='admin' OR p.manager_id=$5)) AS actual_minutes
      FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND m.role<>'client' ORDER BY u.name`,[s.org,start,end,s.role,s.user.id]);
    const allocations=await db.query(`SELECT a.*,p.name AS project_name,u.name AS employee FROM allocations a JOIN projects p ON (p.org_id,p.id)=(a.org_id,a.project_id) JOIN users u ON u.id=a.user_id
      WHERE a.org_id=$1 AND ${projectScope} AND a.start_date<=$6 AND a.end_date>=$5 ORDER BY a.start_date`,[...args(s),start,end]);
    res.json({people,allocations});
  }));
  r.post(prefix+'/allocations',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const b=req.body??{}, pid=uuid(b.project_id), user=uuid(b.user_id), start=date(b.start_date), end=date(b.end_date), percent=number(b.percent,1,100);
    if(end<start)fail(400,'End date must follow start');
    const created=await source.transaction(async tx=>{
      const p=await projectFor(tx,s,pid);if(['Cancelled','Completed'].includes(p.status))fail(409,'Cannot staff a closed project');
      const person=await lockMember(tx,s.org,user);if(!person||person.role==='client')fail(404,'Employee not found');
      const overlaps=await tx.query(`SELECT greatest(a.start_date,$3)::text AS start,least(a.end_date,$4)::text AS end,a.percent FROM allocations a
        WHERE a.org_id=$1 AND a.user_id=$2 AND a.start_date<=$4 AND a.end_date>=$3`,[s.org,user,start,end]);
      const peak=peakAllocation([...overlaps,{start,end,percent}]);
      if(peak>100){await notify(tx,s.org,s.user.id,'capacity',`Allocation would reach ${peak}% for the selected employee`,randomUUID());return {peak};}
      const row=(await first<{id:string}>(tx,'INSERT INTO allocations(org_id,project_id,user_id,start_date,end_date,percent) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[s.org,pid,user,start,end,percent]))!;
      await audit(tx,s.org,s.user.id,'allocation.created',row.id);return row;
    });
    if('peak' in created)fail(409,`Allocation would reach ${created.peak}% of available capacity`);
    res.status(201).json(created);
  }));
  r.delete(prefix+'/allocations/:id',(req,res,next)=>{void (async()=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager');const id=uuid(req.params.id);
    await source.transaction(async tx=>{const row=await first<{project_id:string;user_id:string}>(tx,'SELECT project_id,user_id FROM allocations WHERE org_id=$1 AND id=$2',[s.org,id]);if(!row)fail(404,'Allocation not found');await projectFor(tx,s,row.project_id,true);await lockMember(tx,s.org,row.user_id);await tx.query('DELETE FROM allocations WHERE org_id=$1 AND id=$2',[s.org,id]);await audit(tx,s.org,s.user.id,'allocation.removed',id);});res.status(204).end();
  })().catch(next);});
  r.get(prefix+'/timesheets',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');
    const week=weekOf(date(req.query.week));
    const sheets=await db.query(`SELECT s.user_id AS id,s.state,u.name,s.week FROM timesheets s JOIN users u ON u.id=s.user_id WHERE s.org_id=$1 AND s.week=$5 AND
      (s.user_id=$3 OR ($2 IN ('admin','manager','lead') AND s.state<>'draft' AND ${nestedScope})) ORDER BY u.name`,[...args(s),week]);
    const keys=sheets.map((row:{id:string})=>row.id);
    const logs=await db.query(`SELECT w.id,w.user_id,w.minutes,w.note,w.billable,w.task_id,w.work_date,t.title,p.name AS project_name
      FROM work_logs w JOIN tasks t ON (t.org_id,t.id)=(w.org_id,w.task_id) JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id)
      WHERE w.org_id=$1 AND w.week=$2 AND w.user_id=ANY($3) ORDER BY w.work_date`,[s.org,week,keys]);
    const history=await db.query('SELECT h.id,h.user_id,h.decision,h.note,h.created_at,u.name FROM timesheet_history h JOIN users u ON u.id=h.actor WHERE h.org_id=$1 AND h.week=$2 AND h.user_id=ANY($3) ORDER BY h.id DESC',[s.org,week,keys]);
    res.json({sheets,logs,history});
  }));
  r.post(prefix+'/logs',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const b=req.body??{}, task=uuid(b.task_id), day=date(b.work_date), week=weekOf(day), minutes=number(b.minutes,1,1440), note=text(b.note??'',2000,false), id=b.id?uuid(b.id):null;
    if(typeof b.billable!=='boolean')fail(400,'Choose whether work is billable');
    res.status(201).json(await source.transaction(async tx=>{
      await taskFor(tx,s,task);
      const state=await ownSheet(tx,s,week);if(!['draft','rejected'].includes(state))fail(409,'Submitted work cannot be edited');
      if(id){const existing=await first(tx,'SELECT id FROM work_logs WHERE org_id=$1 AND user_id=$2 AND week=$3 AND id=$4',[s.org,s.user.id,week,id]);if(!existing)fail(404,'Editable entry not found');}
      const total=(await first<{total:number}>(tx,'SELECT coalesce(sum(minutes),0)::int AS total FROM work_logs WHERE org_id=$1 AND user_id=$2 AND work_date=$3 AND ($4::uuid IS NULL OR id<>$4)',[s.org,s.user.id,day,id]))!.total;
      if(total+minutes>1440)fail(409,'A work day cannot exceed 24 hours');
      if(id){await tx.query('UPDATE work_logs SET task_id=$5,work_date=$6,minutes=$7,billable=$8,note=$9 WHERE org_id=$1 AND user_id=$2 AND week=$3 AND id=$4',[s.org,s.user.id,week,id,task,day,minutes,b.billable,note]);return {id};}
      return first(tx,'INSERT INTO work_logs(org_id,user_id,week,task_id,work_date,minutes,billable,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',[s.org,s.user.id,week,task,day,minutes,b.billable,note]);
    }));
  }));
  r.post(prefix+'/timesheets/:week/submit',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead','employee');const week=weekOf(date(req.params.week));
    await source.transaction(async tx=>{
      if(!['draft','rejected'].includes(await ownSheet(tx,s,week)))fail(409,'This timesheet is already locked');
      if(!await first(tx,'SELECT id FROM work_logs WHERE org_id=$1 AND user_id=$2 AND week=$3 LIMIT 1',[s.org,s.user.id,week]))fail(409,'Add work before submitting');
      await tx.query("UPDATE timesheets SET state='submitted' WHERE org_id=$1 AND user_id=$2 AND week=$3",[s.org,s.user.id,week]);
      await tx.query("INSERT INTO timesheet_history(org_id,user_id,week,actor,decision) VALUES($1,$2,$3,$2,'submitted')",[s.org,s.user.id,week]);
      await audit(tx,s.org,s.user.id,'timesheet.submitted',`${s.user.id}:${week}`);
    });res.status(204).end();
  }));
  r.post(prefix+'/timesheets/:week/:person/review',route(async(req,res)=>{
    const s=await scopeFor(db,req);allow(s,'admin','manager','lead');const who=uuid(req.params.person),week=weekOf(date(req.params.week)),decision=choice(req.body?.decision,['approved','rejected']),note=text(req.body?.note??'',2000,decision==='rejected');
    if(who===s.user.id)fail(403,'You cannot review your own timesheet');
    await source.transaction(async tx=>{
      const person=await lockMember(tx,s.org,who);if(!person)fail(404,'Timesheet not found');
      const sheet=await first<{state:string}>(tx,`SELECT s.state FROM timesheets s WHERE s.org_id=$1 AND s.user_id=$5 AND s.week=$6 AND ${nestedScope}`,[...args(s),who,week]);
      if(!sheet)fail(404,'Timesheet not found');if(sheet.state!=='submitted')fail(409,'Only submitted timesheets can be reviewed');
      if(decision==='approved')await tx.query('UPDATE work_logs SET rate_cents=$4 WHERE org_id=$1 AND user_id=$2 AND week=$3',[s.org,who,week,person.rate_cents]);
      await tx.query('UPDATE timesheets SET state=$4 WHERE org_id=$1 AND user_id=$2 AND week=$3',[s.org,who,week,decision]);
      await tx.query('INSERT INTO timesheet_history(org_id,user_id,week,actor,decision,note) VALUES($1,$2,$3,$4,$5,$6)',[s.org,who,week,s.user.id,decision,note]);
      await notify(tx,s.org,who,'timesheet',`Your timesheet for ${week} was ${decision}`,randomUUID());
      await audit(tx,s.org,s.user.id,`timesheet.${decision}`,`${who}:${week}`);
    });res.status(204).end();
  }));
  return r;
}
