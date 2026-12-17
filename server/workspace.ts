import { Router } from 'express';
import type { DataSource } from 'typeorm';
import { audit, choice, email, fail, first, number, route, text, uuid } from './http.js';
import { allow, matches, passwordHash, roles, scopeFor, signIn, signOut, userFor } from './identity.js';
import type { User } from './identity.js';

export function workspace(source:DataSource) {
  const r=Router(), db=source.manager;
  const attempts=new Map<string,{count:number;until:number}>();
  const limit=(key:string)=>{
    const now=Date.now();
    if(attempts.size>1000) for(const [k,v] of attempts) if(v.until<now) attempts.delete(k);
    if(!attempts.has(key)&&attempts.size>=10000) fail(429,'Try again later');
    const current=attempts.get(key);
    if(!current||current.until<now) attempts.set(key,{count:1,until:now+600000});
    else if(++current.count>30) fail(429,'Try again later');
  };
  r.post('/register',route(async(req,res)=>{
    limit(req.ip ?? 'unknown');
    const name=text(req.body?.name), address=email(req.body?.email), password=req.body?.password;
    if(typeof password!=='string'||password.length<12||password.length>128) fail(400,'Use a password with 12–128 characters');
    const user=(await first<User>(db,'INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email,platform_admin',[name,address,await passwordHash(password)]))!;
    await signIn(db,res,user.id); res.status(201).json(user);
  }));
  r.post('/login',route(async(req,res)=>{
    limit(req.ip ?? 'unknown');
    const address=email(req.body?.email), password=req.body?.password;
    if(typeof password!=='string'||password.length>128) fail(400,'Invalid password');
    const user=await first<User&{password_hash:string}>(db,'SELECT * FROM users WHERE email=$1',[address]);
    const valid=await matches(password,user?.password_hash ?? '00000000000000000000000000000000:');
    if(!user||!valid) fail(401,'Email or password is incorrect');
    const {id,name,email:contact,platform_admin}=user;
    await signIn(db,res,id); res.json({id,name,email:contact,platform_admin});
  }));
  r.post('/logout',route(async(req,res)=>{await signOut(db,req,res);res.status(204).end();}));
  r.get('/session',route(async(req,res)=>{
    const user=await userFor(db,req);
    const organizations=await db.query('SELECT o.id,o.name,o.currency,m.role FROM memberships m JOIN organizations o ON o.id=m.org_id WHERE m.user_id=$1 ORDER BY o.name',[user.id]);
    res.json({user,organizations});
  }));
  r.get('/platform/organizations',route(async(req,res)=>{
    if(!(await userFor(db,req)).platform_admin) fail(403,'Platform access required');
    res.json(await db.query('SELECT id,name,currency,created_at FROM organizations ORDER BY created_at DESC LIMIT 500'));
  }));
  r.post('/orgs',route(async(req,res)=>{
    const user=await userFor(db,req), name=text(req.body?.name);
    res.status(201).json(await source.transaction(async tx=>{
      const org=(await first<{id:string}>(tx,'INSERT INTO organizations(name) VALUES($1) RETURNING id,name',[name]))!;
      await tx.query("INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,'admin')",[org.id,user.id]);
      await audit(tx,org.id,user.id,'workspace.created',org.id); return org;
    }));
  }));
  r.post('/invitations/:id',route(async(req,res)=>{
    const user=await userFor(db,req), id=uuid(req.params.id), decision=choice(req.body?.decision,['accepted','rejected']);
    await source.transaction(async tx=>{
      const invite=await first<{org_id:string;role:string;team_id:string|null}>(tx,"SELECT org_id,role,team_id FROM invitations WHERE id=$1 AND email=$2 AND state='pending' AND expires_at>now() FOR UPDATE",[id,user.email]);
      if(!invite) fail(404,'Invitation not found');
      if(decision==='accepted') await tx.query('INSERT INTO memberships(org_id,user_id,role,team_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[invite.org_id,user.id,invite.role,invite.team_id]);
      await tx.query('UPDATE invitations SET state=$2 WHERE id=$1',[id,decision]);
      await audit(tx,invite.org_id,user.id,`invitation.${decision}`,id);
    }); res.status(204).end();
  }));
  const prefix='/orgs/:orgId';
  r.get(prefix+'/settings',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin');
    res.json(await first(db,'SELECT id,name,currency,billing_email FROM organizations WHERE id=$1',[s.org]));
  }));
  r.patch(prefix+'/settings',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin');
    const name=text(req.body?.name), billing=req.body?.billing_email ? email(req.body.billing_email) : null;
    await source.transaction(async tx=>{
      await tx.query('UPDATE organizations SET name=$2,billing_email=$3 WHERE id=$1',[s.org,name,billing]);
      await audit(tx,s.org,s.user.id,'workspace.updated',s.org);
    }); res.status(204).end();
  }));
  r.get(prefix+'/members',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin','manager','lead');
    res.json(await db.query(`SELECT u.id,u.name,m.role,m.team_id,m.weekly_minutes,
      CASE WHEN $2='admin' THEN u.email END AS email, CASE WHEN $2='admin' THEN m.rate_cents END AS rate_cents
      FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND ($2<>'lead' OR m.team_id=$3) ORDER BY u.name`,[s.org,s.role,s.team_id]));
  }));
  r.patch(prefix+'/members/:id',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin'); const id=uuid(req.params.id);
    const role=choice(req.body?.role,roles), team=req.body?.team_id ? uuid(req.body.team_id) : null;
    const rate=number(req.body?.rate_cents,0,10000000), weekly=number(req.body?.weekly_minutes,60,10080);
    if(id===s.user.id&&role!=='admin') fail(409,'You cannot remove your own admin role');
    await source.transaction(async tx=>{
      const changed=await first(tx,'WITH changed AS (UPDATE memberships SET role=$3,team_id=$4,rate_cents=$5,weekly_minutes=$6 WHERE org_id=$1 AND user_id=$2 RETURNING user_id) SELECT * FROM changed',[s.org,id,role,team,rate,weekly]);
      if(!changed) fail(404,'Member not found');
      await audit(tx,s.org,s.user.id,'member.updated',id);
    }); res.status(204).end();
  }));
  r.get(prefix+'/teams',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin','manager','lead');
    res.json(await db.query("SELECT id,name FROM teams WHERE org_id=$1 AND ($2<>'lead' OR id=$3) ORDER BY name",[s.org,s.role,s.team_id]));
  }));
  r.post(prefix+'/teams',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin'); const name=text(req.body?.name);
    res.status(201).json(await source.transaction(async tx=>{
      const team=(await first<{id:string}>(tx,'INSERT INTO teams(org_id,name) VALUES($1,$2) RETURNING id,name',[s.org,name]))!;
      await audit(tx,s.org,s.user.id,'team.created',team.id); return team;
    }));
  }));
  r.post(prefix+'/invites',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin');
    const address=email(req.body?.email), role=choice(req.body?.role,roles), team=req.body?.team_id ? uuid(req.body.team_id) : null;
    res.status(201).json(await source.transaction(async tx=>{
      const invite=(await first<{id:string}>(tx,'INSERT INTO invitations(org_id,email,role,team_id) VALUES($1,$2,$3,$4) RETURNING id,email,role,state,expires_at',[s.org,address,role,team]))!;
      await audit(tx,s.org,s.user.id,'invitation.created',invite.id); return invite;
    }));
  }));
  r.get(prefix+'/audit',route(async(req,res)=>{
    const s=await scopeFor(db,req); allow(s,'admin');
    res.json(await db.query('SELECT a.id,a.action,a.entity,a.created_at,u.name AS actor FROM audit a LEFT JOIN users u ON u.id=a.actor WHERE a.org_id=$1 ORDER BY a.id DESC LIMIT 100',[s.org]));
  }));
  return r;
}
