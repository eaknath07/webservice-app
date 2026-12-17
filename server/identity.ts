import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import type { DB } from './db.js';
import { fail, first, uuid } from './http.js';

const derive=promisify(scrypt);
const cookie='worksphere_session';
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
export const roles=['admin','manager','lead','employee','client'] as const;
export type Role=typeof roles[number];
export type User={id:string;name:string;email:string;platform_admin:boolean};
export type Scope={user:User;org:string;role:Role;team_id:string|null};
export async function passwordHash(password:string) {
  const salt=randomBytes(16).toString('hex');
  const key=await derive(password,salt,64) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}
export async function matches(password:string,hash:string) {
  const [salt,key]=hash.split(':');
  const actual=await derive(password,salt ?? '',64) as Buffer;
  const expected=Buffer.from(key ?? '', 'hex');
  return actual.length===expected.length && timingSafeEqual(actual,expected);
}
const preview=process.env.WORKSPHERE_PREVIEW==='1';
const cookieOptions = {httpOnly:true,sameSite:preview?'none' as const:'lax' as const,secure:preview||process.env.NODE_ENV==='production',partitioned:preview,path:'/'};
function token(req:Request) { return req.headers.cookie?.match(/(?:^|;\s*)worksphere_session=([a-f0-9]{64})(?:;|$)/)?.[1]; }
export async function signIn(db:DB,res:Response,userId:string) {
  const secret=randomBytes(32).toString('hex');
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",[digest(secret),userId]);
  res.cookie(cookie,secret,{...cookieOptions,maxAge:604800000});
}
export async function signOut(db:DB,req:Request,res:Response) {
  const secret=token(req);
  if (secret) await db.query('DELETE FROM sessions WHERE token_hash=$1',[digest(secret)]);
  res.clearCookie(cookie,cookieOptions);
}
export async function userFor(db:DB,req:Request):Promise<User> {
  const secret=token(req);
  if (!secret) fail(401,'Sign in to continue');
  const user=await first<User>(db,'SELECT u.id,u.name,u.email,u.platform_admin FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=$1 AND expires_at>now()',[digest(secret)]);
  return user ?? fail(401,'Session expired');
}
export async function scopeFor(db:DB,req:Request):Promise<Scope> {
  const user=await userFor(db,req);
  const org=uuid(req.params.orgId);
  const membership=await first<{role:Role;team_id:string|null}>(db,'SELECT role,team_id FROM memberships WHERE org_id=$1 AND user_id=$2',[org,user.id]);
  if (!membership) fail(404,'Workspace not found');
  return {user,org,...membership};
}
export function allow(scope:Scope,...permitted:Role[]) {
  if (!permitted.includes(scope.role)) fail(403,'Your role cannot perform this action');
}
