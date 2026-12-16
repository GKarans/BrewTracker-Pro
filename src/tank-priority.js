export function orderActiveTanks(tanks, batches, tasks) {
  tanks = Array.isArray(tanks) ? tanks : [];
  batches = Array.isArray(batches) ? batches.filter(Boolean) : [];
  tasks = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
  const active = new Map(batches.filter(b=>!b.fermenterReleasedAt).map(b=>[b.fermenterNumber,b.id]));
  const due = new Map();
  for (const task of tasks) {
    if (["completed","skipped"].includes(task.status)) continue;
    const batchId=task.batch?.id || task.batchId;
    const batch=batches.find(b=>b.id===batchId);
    if (!batch || batch.fermenterReleasedAt) continue;
    const old=due.get(batch.fermenterNumber);
    const time=Date.parse(task.dueAt);
    if (Number.isFinite(time) && (old==null || time<old)) due.set(batch.fermenterNumber,time);
  }
  return [...tanks].sort((a,b)=>{
    const ad=due.get(a.number),bd=due.get(b.number);
    return (ad==null?Infinity:ad)-(bd==null?Infinity:bd) || a.number-b.number;
  });
}
