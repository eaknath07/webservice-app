export class ApiError extends Error { constructor(public status:number,message:string){super(message);} }
export async function api<T>(path:string, method='GET', data?:unknown):Promise<T> {
  const res=await fetch(`/api/v1${path}`,{method,...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  if(!res.ok) throw new ApiError(res.status,(await res.json().catch(()=>null))?.error ?? 'Request failed');
  return res.status===204 ? undefined as T : res.json();
}
