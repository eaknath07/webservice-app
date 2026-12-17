import type { DB } from './db.js';
import type { Scope } from './identity.js';
import { fail, first } from './http.js';

// Predicates share the same bind convention in project and task queries.
const assigned=`(t.assignee_id=$3 OR EXISTS(SELECT 1 FROM collaborators c WHERE c.org_id=t.org_id AND c.task_id=t.id AND c.user_id=$3))`;
export const projectScope=`($2='admin' OR ($2='manager' AND p.manager_id=$3)
 OR ($2='lead' AND p.team_id=$4) OR ($2='client' AND p.client_id=$3)
 OR ($2='employee' AND EXISTS(SELECT 1 FROM tasks t WHERE t.org_id=p.org_id AND t.project_id=p.id AND t.deleted_at IS NULL AND ${assigned})))`;
export const taskScope=`(${projectScope} AND ($2<>'employee' OR ${assigned}))`;
export const args=(s:Scope)=>[s.org,s.role,s.user.id,s.team_id];
export type Project={id:string;name:string;manager_id:string;team_id:string|null;client_id:string|null;status:string;deleted_at:string|null};
export async function projectFor(db:DB,s:Scope,id:string,deleted=false) {
  return (await first<Project>(db,`SELECT p.* FROM projects p WHERE p.org_id=$1 AND ${projectScope} AND p.id=$5 ${deleted?'':'AND p.deleted_at IS NULL'}`,[...args(s),id])) ?? fail(404,'Project not found');
}
export async function taskFor(db:DB,s:Scope,id:string,deleted=false) {
  return (await first<{id:string;project_id:string;status:string;title:string;assignee_id:string|null}>(db,`SELECT t.* FROM tasks t JOIN projects p ON p.org_id=t.org_id AND p.id=t.project_id WHERE t.org_id=$1 AND ${taskScope} AND t.id=$5 AND p.deleted_at IS NULL ${deleted?'':'AND t.deleted_at IS NULL'}`,[...args(s),id])) ?? fail(404,'Task not found');
}
export async function notify(db:DB,org:string,user:string|null,kind:string,message:string,key:string) {
  if(user) await db.query('INSERT INTO notifications(org_id,user_id,kind,message,event_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[org,user,kind,message,key]);
}
export const projectStates=['Planning','Active','On Hold','Completed','Cancelled'] as const;
export const taskStates=['Todo','In Progress','In Review','Done'] as const;
export const priorities=['Low','Medium','High','Urgent'] as const;
