import { database } from './db.js';
import { passwordHash } from './identity.js';
import { first } from './http.js';

const password=process.env.DEMO_PASSWORD;
if(process.env.NODE_ENV==='production'||!password||password.length<12) throw new Error('Seed requires a non-production environment and DEMO_PASSWORD (12+ characters)');
const source=await database().initialize();
const main='10000000-0000-4000-8000-000000000001', secondary='10000000-0000-4000-8000-000000000002';
const team='10000000-0000-4000-8000-000000000003';
const projects=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000003'];
const people=[['admin','Avery Morgan'],['manager','Jordan Patel'],['lead','Riley Chen'],['employee','Sam Rivera'],['client','Morgan Ellis'],['platform','Alex Brooks']];
try {
  const hash=await passwordHash(password);
  await source.transaction(async db=>{
    await db.query('INSERT INTO organizations(id,name) VALUES($1,$2),($3,$4) ON CONFLICT DO NOTHING',[main,'Northstar Studio',secondary,'Harbor Research']);
    await db.query('INSERT INTO teams(org_id,id,name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[main,team,'Product delivery']);
    const ids=new Map<string,string>();
    for(const [role,name] of people){
      const email=`${role}@worksphere.example`;
      const id=`30000000-0000-4000-8000-00000000000${ids.size+1}`;
      await db.query('INSERT INTO users(id,name,email,password_hash,platform_admin) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id,name,email,hash,role==='platform']);
      const account=await first<{id:string}>(db,'SELECT id FROM users WHERE email=$1',[email]);
      if(!account||account.id!==id)throw new Error('Demo identity conflicts with existing account');
      ids.set(role!,id);
      if(role!=='platform')await db.query('INSERT INTO memberships(org_id,user_id,role,team_id,rate_cents) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[main,id,role,role==='client'?null:team,role==='client'?0:8500]);
    }
    await db.query("INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,'admin') ON CONFLICT DO NOTHING",[secondary,ids.get('admin')]);
    for(const [i,p] of ['Portal redesign','Research sprint','Operations handoff'].entries()){
      await db.query(`INSERT INTO projects(org_id,id,name,description,status,manager_id,team_id,client_id,budget_cents,estimated_minutes,start_date,due_date)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,current_date-7,current_date+30) ON CONFLICT DO NOTHING`,[main,projects[i],p,['Refresh the client portal and simplify account navigation.','Validate onboarding ideas with customer interviews.','Prepare the release handoff and support documentation.'][i],i===1?'Planning':'Active',ids.get('manager'),team,i===0?ids.get('client'):null,2400000+i*100000,12000]);
    }
    for(const [i,title] of ['Map onboarding friction','Review accessibility findings','Prepare launch checklist','Share research briefing','Publish information architecture'].entries()){
      const id=`40000000-0000-4000-8000-00000000000${i+1}`;
      await db.query(`INSERT INTO tasks(org_id,id,project_id,title,status,priority,assignee_id,due_date,estimated_minutes)
        VALUES($1,$2,$3,$4,$5,$6,$7,current_date+$8::int,240) ON CONFLICT DO NOTHING`,[main,id,projects[i%3],title,['In Progress','In Review','Todo','Todo','Done'][i],i===1?'High':'Medium',ids.get('employee'),i-1]);
    }
    await db.query(`INSERT INTO milestones(org_id,id,project_id,name,due_date) VALUES($1,'50000000-0000-4000-8000-000000000001',$2,'Prototype ready',current_date+7) ON CONFLICT DO NOTHING`,[main,projects[0]]);
    await db.query(`INSERT INTO allocations(org_id,id,project_id,user_id,start_date,end_date,percent) VALUES($1,'60000000-0000-4000-8000-000000000001',$2,$3,current_date-4,current_date+14,45) ON CONFLICT DO NOTHING`,[main,projects[0],ids.get('employee')]);
    await db.query(`WITH base AS (SELECT date_trunc('week',created_at)::date AS week FROM organizations WHERE id=$1),
      created AS (INSERT INTO timesheets(org_id,user_id,week,state) SELECT $1,$2,week,'approved' FROM base ON CONFLICT DO NOTHING RETURNING week),
      logged AS (INSERT INTO work_logs(org_id,id,user_id,week,task_id,work_date,minutes,billable,rate_cents)
        SELECT $1,'70000000-0000-4000-8000-000000000001',$2,week,'40000000-0000-4000-8000-000000000001',week,180,true,8500 FROM created ON CONFLICT DO NOTHING RETURNING week)
      INSERT INTO timesheet_history(org_id,user_id,week,actor,decision,note) SELECT $1,$2,week,$3,'approved','Seeded historical approval' FROM logged`,[main,ids.get('employee'),ids.get('manager')]);
    await db.query(`INSERT INTO notifications(org_id,user_id,kind,message,event_key) VALUES($1,$2,'assignment','Assigned to you: Map onboarding friction','demo-assignment') ON CONFLICT DO NOTHING`,[main,ids.get('employee')]);
  });
  console.log('Demo workspaces and six invented accounts are ready');
} finally {await source.destroy();}
