import type { Request, RequestHandler, Response } from 'express';
import type { DB } from './db.js';
export class HttpError extends Error {
  constructor(public status:number, message:string) { super(message); }
}
export function fail(status:number,message:string):never { throw new HttpError(status,message); }
export function route(handler:(req:Request,res:Response)=>Promise<unknown>):RequestHandler {
  return (req,res,next)=>{ void Promise.resolve().then(()=>handler(req,res)).catch(next); };
}
export function text(value:unknown, max=160, required=true):string {
  if (typeof value !== 'string' || value.length>max || (required && !value.trim())) fail(400,'Invalid text value');
  return value.trim();
}
export function email(value:unknown) {
  const normalized=text(value,254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) fail(400,'Enter a valid email address');
  return normalized;
}
export function choice<const T extends string>(value:unknown,choices:readonly T[]):T {
  if (typeof value !== 'string' || !choices.includes(value as T)) fail(400,'Invalid option');
  return value as T;
}
export function uuid(value:unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail(400,'Invalid record identifier');
  return value;
}
export function number(value:unknown,min:number,max:number):number {
  if (typeof value!=='number' || !Number.isInteger(value) || value<min || value>max) fail(400,'Invalid numeric value');
  return value;
}
export function date(value:unknown):string {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value<'1900-01-01' || value>'2200-01-01' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) fail(400,'Invalid date');
  return value;
}
export async function audit(db:DB,org:string, actor:string|null, action:string, entity:string) {
  await db.query('INSERT INTO audit(org_id,actor,action,entity) VALUES($1,$2,$3,$4)',[org,actor,action,entity]);
}
export async function first<T>(db:DB,sql:string,params:unknown[]):Promise<T|undefined> {
  const rows = await db.query<T[]>(sql,params);
  return rows[0];
}
