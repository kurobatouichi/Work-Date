const fs=require('fs');
const path=require('path');
const {spawn}=require('child_process');
const dir=path.join(__dirname,'optimization-20260907','tests');fs.mkdirSync(dir,{recursive:true});
const cases=['optimization-regression.js','smoke.js','project-management-qa.js','cloud-realtime-project-qa.js','persistence-rollback-qa.js','dynamic-modal-accessibility-qa.js','exposure-cross-month-week-qa.js','web-guidelines-qa.js','action-center-qa.js','event-reminder-qa.js','../archive/metrics-core-qa.js','../archive/cloud-save-queue-qa.js'];
async function run(file){
 return new Promise(resolve=>{
  const name=path.basename(file),log=fs.createWriteStream(path.join(dir,name+'.log'));
  const proc=spawn(process.execPath,[path.resolve(__dirname,file)],{cwd:path.resolve(__dirname,'../..'),env:process.env});
  proc.stdout.pipe(log);proc.stderr.pipe(log);
  const timer=setTimeout(()=>proc.kill('SIGTERM'),150000);
  proc.on('exit',(code,signal)=>{clearTimeout(timer);log.end();const result={name,code,signal};console.log(JSON.stringify(result));resolve(result);});
 });
}
(async()=>{
 const results=[];
 for(let i=0;i<cases.length;i+=2)results.push(...await Promise.all(cases.slice(i,i+2).map(run)));
 fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify(results,null,2));
 if(results.some(row=>row.code!==0))process.exitCode=1;
})();
