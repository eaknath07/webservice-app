import {useEffect,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {api,ApiError} from './api.js';
import {Projects,Tasks} from './delivery.js';
import {Capacity,Time} from './operations.js';
import {Inbox,Library,Overview,Reports,Search} from './insights.js';

export type Org={id:string;name:string;currency:string;role:string};
type Session={user:{id:string;name:string;platform_admin:boolean};organizations:Org[]};
export type RecordRow={id:string;[key:string]:any};
export const roleNames:Record<string,string>={admin:'Organization admin',manager:'Project manager',lead:'Team lead',employee:'Employee',client:'Client'};
export function useData<T>(path:string|null,version=0) {
  const [state,set]=useState<{path:string|null;data?:T;error?:string}>({path});
  useEffect(()=>{if(!path)return;let active=true;api<T>(path).then(data=>{if(active)set({path,data});}, e=>{if(active)set({path,error:e.message});});return()=>{active=false;};},[path,version]);
  return state.path===path?state:{path};
}
export function Load<T>({state,children}:{state:{data?:T;error?:string};children:(data:T)=>ReactNode}){return state.error?<p role="alert" className="error">{state.error}</p>:state.data===undefined?<div className="skeleton" aria-label="Loading"/>:children(state.data);}
export function Form({children,label,onSave}:{children:ReactNode;label:string;onSave:(d:FormData)=>Promise<void>}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget;setBusy(true);setError('');try{await onSave(new FormData(form));form.reset();}catch(err){setError((err as Error).message);}finally{setBusy(false);}}
  return <form className="stack" onSubmit={submit}><div className="form-grid">{children}<button className="primary" disabled={busy}>{busy?'Saving…':label}</button></div>{error&&<p className="error" role="alert">{error}</p>}</form>;
}
export function Input({name,label,type='text',required=true,value}:{name:string;label:string;type?:string;required?:boolean;value?:string|number|undefined}){return <label>{label}<input name={name} type={type} step={type==='number'?'any':undefined} required={required} defaultValue={value}/></label>;}
export function Select({name,label,items,value,optional=false}:{name:string;label:string;items:Record<string,string>;value?:string;optional?:boolean}){return <label>{label}<select name={name} defaultValue={value} required={!optional}>{optional&&<option value="">None</option>}{Object.entries(items).map(([key,title])=><option key={key} value={key}>{title}</option>)}</select></label>;}
export function Header({hint,title,description}:{hint:string;title:string;description:string}){return <header className="page-header"><p className="eyebrow">{hint}</p><h1>{title}</h1><p className="muted">{description}</p></header>;}
export const options=(rows:RecordRow[],key='name')=>Object.fromEntries(rows.map(x=>[x.id,String(x[key])]));
export const payload=(d:FormData)=>Object.fromEntries(d);
export const base=(org:Org)=>`/orgs/${org.id}`;
export type ModuleProps={org:Org;version:number;changed:(message:string)=>void;userId:string;focusId?:string};
function Settings({org,version,changed}:ModuleProps){
  const prefix=base(org), settings=useData<RecordRow>(prefix+'/settings',version), members=useData<RecordRow[]>(prefix+'/members',version), teams=useData<RecordRow[]>(prefix+'/teams',version), audit=useData<RecordRow[]>(prefix+'/audit',version);
  const [invite,setInvite]=useState('');
  return <><Header hint="Administration" title="Workspace settings" description="Manage people, teams, and workspace activity."/><div className="stack">
    <div className="grid"><section className="panel"><h2>Organization</h2><Load state={settings}>{row=><Form label="Save settings" onSave={async d=>{await api(prefix+'/settings','PATCH',payload(d));changed('Settings saved');}}><Input name="name" label="Workspace name" value={row.name}/><Input name="billing_email" label="Billing email" type="email" required={false} value={row.billing_email??''}/></Form>}</Load></section>
    <section className="panel"><h2>Teams</h2><Load state={teams}>{rows=><p className="muted">{rows.map(x=>x.name).join(' · ')||'No teams yet'}</p>}</Load><Form label="Add team" onSave={async d=>{await api(prefix+'/teams','POST',payload(d));changed('Team created');}}><Input name="name" label="Team name"/></Form></section></div>
    <section className="panel"><h2>Invite a member</h2><p className="muted">Send the private code to the recipient at this email address. It can be used once and expires after seven days.</p><Form label="Create invitation" onSave={async d=>{const row=await api<{id:string}>(prefix+'/invites','POST',payload(d));setInvite(row.id);changed('Invitation created');}}><Input name="email" label="Email address" type="email"/><Select name="role" label="Role" items={roleNames} value="employee"/><Select name="team_id" label="Team" items={options(teams.data??[])} optional/></Form>{invite&&<p><strong>Private invitation code:</strong> <code>{invite}</code></p>}</section>
    <section className="panel"><h2>Members</h2><Load state={members}>{rows=><div className="stack">{rows.map(row=><details key={row.id}><summary>{row.name} · {roleNames[row.role]}</summary><Form label="Update member" onSave={async d=>{await api(prefix+'/members/'+row.id,'PATCH',{...payload(d),rate_cents:Math.round(Number(d.get('rate'))*100),weekly_minutes:Math.round(Number(d.get('hours'))*60)});changed('Member updated');}}><Select name="role" label="Role" items={roleNames} value={row.role}/><Select name="team_id" label="Team" items={options(teams.data??[])} value={row.team_id??''} optional/><Input name="rate" label="Hourly cost" type="number" value={row.rate_cents/100}/><Input name="hours" label="Weekly capacity hours" type="number" value={row.weekly_minutes/60}/></Form></details>)}</div>}</Load></section>
    <section className="panel"><h2>Audit log</h2><Load state={audit}>{rows=>rows.length?<div className="table-scroll"><table><thead><tr><th>Activity</th><th>Actor</th><th>Recorded</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.action}</td><td>{row.actor??'System'}</td><td>{new Date(row.created_at).toLocaleString()}</td></tr>)}</tbody></table></div>:<p className="empty">No activity recorded.</p>}</Load></section>
  </div></>;
}
function Platform({version}:{version:number}){const state=useData<RecordRow[]>('/platform/organizations',version);return <><Header hint="Platform" title="Organizations" description="Review workspace registrations across WorkSphere."/><Load state={state}>{rows=><div className="grid">{rows.map(row=><article className="panel" key={row.id}><h2>{row.name}</h2><span className="badge">{row.currency}</span></article>)}</div>}</Load></>;}
function App(){
  const [session,setSession]=useState<Session|null>(),[message,setMessage]=useState(''),[loadError,setLoadError]=useState('');
  const [login,setLogin]=useState(true),[selected,setSelected]=useState(''),[page,setPage]=useState('Overview'),[version,bump]=useState(0),[closed,setClosed]=useState(false),[theme,setTheme]=useState(()=>localStorage.getItem('worksphere-theme')??'light');
  const [search,setSearch]=useState(false),[focusId,setFocusId]=useState('');
  async function refresh(){try{setSession(await api<Session>('/session'));setLoadError('');}catch(e){if(e instanceof ApiError&&e.status===401)setSession(null);else setLoadError((e as Error).message);}}
  useEffect(()=>{void refresh();},[]);
  useEffect(()=>{const listener=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&session?.organizations.length){e.preventDefault();setSearch(true);}};document.addEventListener('keydown',listener);return()=>document.removeEventListener('keydown',listener);},[session]);
  useEffect(()=>{if(!session)return;const timer=setInterval(()=>{if(!document.hidden)bump(v=>v+1);},15000);return()=>clearInterval(timer);},[session]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('worksphere-theme',theme);},[theme]);
  useEffect(()=>{if(message){const id=setTimeout(()=>setMessage(''),4200);return()=>clearTimeout(id);}},[message]);
  const changed=(m:string)=>{setMessage(m);bump(n=>n+1);};
  if(loadError) return <main className="auth"><section className="panel"><p role="alert">{loadError}</p><button onClick={()=>void refresh()}>Retry</button></section></main>;
  if(session===undefined) return <main className="auth"><div className="panel skeleton" aria-label="Loading session"/></main>;
  if(!session)return <main className="auth"><section className="panel stack"><div className="brand"><span className="mark">W</span> WorkSphere</div><div><p className="eyebrow">Delivery workspace</p><h1>{login?'Welcome back':'Create your account'}</h1><p className="muted">Plan projects, manage capacity, and keep delivery on track.</p></div><Form label={login?'Sign in':'Register'} onSave={async d=>{await api(login?'/login':'/register','POST',payload(d));await refresh();}}>{!login&&<Input name="name" label="Full name"/>}<Input name="email" label="Email address" type="email"/><Input name="password" label="Password" type="password"/></Form><button onClick={()=>setLogin(!login)}>{login?'Create an account':'Back to sign in'}</button></section></main>;
  const org=session.organizations.find(x=>x.id===selected)??session.organizations[0];
  const pages=org?['Overview','Projects',...(org.role!=='client'?['Tasks','Timesheets']:[]),...(['admin','manager'].includes(org.role)?['Capacity','Reports','Library']:[]),'Inbox',...(org.role==='admin'?['Settings']:[])]:[];
  pages.push('Invitations');
  if(session.user.platform_admin)pages.push('Platform');
  const view=pages.includes(page)?page:pages[0];
  const props=org?{org,version,changed,userId:session.user.id,focusId}:null;
  return <div className={'shell'+(closed?' closed':'')}><aside className="sidebar"><div className="brand"><span className="mark">W</span>{!closed&&'WorkSphere'}</div><button aria-label={closed?'Expand sidebar':'Collapse sidebar'} onClick={()=>setClosed(!closed)}>{closed?'»':'« Collapse'}</button>
    {!closed&&session.organizations.length>0&&<label>Workspace<select value={org?.id??''} onChange={e=>{setSelected(e.target.value);setPage('Overview');}}>{session.organizations.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    <nav aria-label="Workspace navigation">{pages.map(x=><button key={x} aria-label={x} aria-current={view===x?'page':undefined} onClick={()=>{setPage(x);setFocusId('');}}>{closed?x.slice(0,2):x}</button>)}</nav></aside>
    <main className="main"><div className="top"><span className="muted">{org?.name??'Your account'} / {view}</span><div className="row">{org&&<button onClick={()=>setSearch(true)}>Search <kbd>Ctrl K</kbd></button>}<button onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?'Light mode':'Dark mode'}</button><button onClick={()=>void api('/logout','POST',{}).then(()=>refresh()).catch(e=>changed(e.message))}>Sign out</button></div></div>
      {view==='Invitations'&&<><Header hint="Account" title="Your workspaces" description="Join a workspace or create a new one."/><div className="stack"><section className="panel"><h2>Respond to an invitation</h2><Form label="Submit response" onSave={async d=>{await api('/invitations/'+encodeURIComponent(String(d.get('code')).trim()),'POST',{decision:d.get('decision')});await refresh();changed('Invitation response saved');}}><Input name="code" label="Private invitation code"/><Select name="decision" label="Decision" items={{accepted:'Accept invitation',rejected:'Decline invitation'}}/></Form></section><section className="panel"><h2>Create a workspace</h2><Form label="Create workspace" onSave={async d=>{const created=await api<{id:string}>('/orgs','POST',payload(d));setSelected(created.id);setPage('Overview');await refresh();}}><Input name="name" label="Workspace name"/></Form></section></div></>}
      {view==='Platform'&&<Platform version={version}/>}
      {props&&view==='Overview'&&<Overview key={props.org.id} {...props}/>}
      {props&&view==='Settings'&&<Settings key={props.org.id} {...props}/>}
      {props&&view==='Projects'&&<Projects key={props.org.id+focusId} {...props}/>}
      {props&&view==='Tasks'&&<Tasks key={props.org.id+focusId} {...props}/>}
      {props&&view==='Capacity'&&<Capacity key={props.org.id} {...props}/>}
      {props&&view==='Timesheets'&&<Time key={props.org.id} {...props}/>}
      {props&&view==='Inbox'&&<Inbox key={props.org.id} {...props}/>}
      {props&&view==='Reports'&&<Reports key={props.org.id} {...props}/>}
      {props&&view==='Library'&&<Library key={props.org.id} {...props}/>}
    </main>{org&&search&&<Search org={org} close={()=>setSearch(false)} go={(p,id)=>{setPage(p);setFocusId(id);setSearch(false);}}/>}{message&&<div className="panel toast" role="status">{message}</div>}</div>;
}

createRoot(document.getElementById('root')!).render(<App/>);
