export function weekOf(day:string){
  const d=new Date(`${day}T00:00:00Z`);d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);
}
export function peakAllocation(intervals:{start:string;end:string;percent:number}[]) {
  const changes=new Map<number,number>();
  for(const {start,end,percent} of intervals){const a=Date.parse(start),b=Date.parse(end)+86400000;changes.set(a,(changes.get(a)??0)+percent);changes.set(b,(changes.get(b)??0)-percent);}
  let running=0,peak=0;for(const [,delta] of [...changes].sort(([a],[b])=>a-b)){running+=delta;peak=Math.max(peak,running);}return peak;
}
