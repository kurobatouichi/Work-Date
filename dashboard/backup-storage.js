/* Canonical module extracted from dashboard-app.js; loaded before app boot. */
function readBackups(){
  if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return [];
  if(window.DashboardDataRuntime?.status.backend === 'indexedDB') return DashboardDataRuntime.backups();
  try{
    const list = JSON.parse(localStorage.getItem(BACKUP_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  }catch(_){
    return [];
  }
}
function writeBackups(list){
  if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD) return;
  if(window.DashboardDataRuntime?.status.backend === 'indexedDB') return DashboardDataRuntime.setBackups(list);
  const sorted = list.slice().sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  const starred = sorted.filter(x=>x.starred);
  const normal = sorted.filter(x=>!x.starred).slice(0, BACKUP_KEEP);
  localStorage.setItem(BACKUP_KEY, JSON.stringify([...starred, ...normal].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))));
}
function createBackupFromData(data, label='自动备份', opts={}){
  if(window.DASHBOARD_SNAPSHOT || window.DASHBOARD_CLOUD || !data) return false;
  const snapshot = clone(data);
  const signature = dataSignature(snapshot);
  const list = readBackups();
  if(list.some(x=>dataSignature(x.data) === signature)) return false;
  const now = new Date();
  const item = {
    id: 'B-' + now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2,6),
    created_at: now.toISOString(),
    label,
    starred: !!opts.starred,
    stats: backupStats(snapshot),
    data: snapshot
  };
  const result=writeBackups([item, ...list]);
  return result?.then ? result.then(()=>true) : true;
}
function createBackupFromJson(json, label='自动备份', opts={}){
  if(!json) return false;
  try{ return createBackupFromData(JSON.parse(json), label, opts); }
  catch(_){ return false; }
}
