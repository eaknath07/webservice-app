import type {DataSource} from 'typeorm';

export async function runJobs(source:DataSource,day:string){
  return source.transaction(async db=>{
    const [lock]=await db.query('SELECT pg_try_advisory_xact_lock(488213) AS acquired');
    if(!lock.acquired)return false;
    await db.query(`INSERT INTO notifications(org_id,user_id,kind,message,event_key)
      SELECT t.org_id,t.assignee_id,'deadline',CASE WHEN t.due_date<$1 THEN 'Overdue: ' ELSE 'Due soon: ' END||t.title,
        CASE WHEN t.due_date<$1 THEN 'overdue:' ELSE 'upcoming:' END||t.id||':'||t.due_date
      FROM tasks t JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id)
      JOIN memberships m ON (m.org_id,m.user_id)=(t.org_id,t.assignee_id)
      LEFT JOIN notification_preferences n ON (n.org_id,n.user_id)=(t.org_id,t.assignee_id)
      WHERE t.status<>'Done' AND t.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status NOT IN ('Cancelled','Completed')
        AND m.role<>'client' AND coalesce(n.deadlines,true) AND t.due_date<=$1::date+2
      ON CONFLICT DO NOTHING`,[day]);
    await db.query(`WITH due AS (
        SELECT r.org_id,r.task_id,r.next_date,r.interval_days,t.project_id,t.title,t.description,t.priority,t.assignee_id,t.estimated_minutes,t.labels,t.custom_fields
        FROM recurrence r JOIN tasks t ON (t.org_id,t.id)=(r.org_id,r.task_id) JOIN projects p ON (p.org_id,p.id)=(t.org_id,t.project_id)
        WHERE r.next_date<=$1 AND t.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status NOT IN ('Cancelled','Completed')
        ORDER BY r.next_date LIMIT 100 FOR UPDATE OF r SKIP LOCKED
      ), copies AS (
        INSERT INTO tasks(org_id,project_id,title,description,priority,assignee_id,estimated_minutes,due_date,labels,custom_fields)
        SELECT d.org_id,d.project_id,d.title,d.description,d.priority,
          CASE WHEN m.role<>'client' THEN d.assignee_id END,d.estimated_minutes,d.next_date,d.labels,d.custom_fields
        FROM due d LEFT JOIN memberships m ON (m.org_id,m.user_id)=(d.org_id,d.assignee_id)
        RETURNING org_id,id,assignee_id,title
      ), messages AS (
        INSERT INTO notifications(org_id,user_id,kind,message,event_key)
        SELECT org_id,assignee_id,'assignment','Recurring task: '||title,'assigned:'||id FROM copies WHERE assignee_id IS NOT NULL
        ON CONFLICT DO NOTHING
      ) UPDATE recurrence r SET next_date=d.next_date+d.interval_days FROM due d WHERE (r.org_id,r.task_id)=(d.org_id,d.task_id)`,[day]);
    return true;
  });
}
