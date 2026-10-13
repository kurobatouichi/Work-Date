const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const roots=['dashboard','market-cloud'];let count=0;
for(const root of roots)for(const item of fs.readdirSync(root,{withFileTypes:true})){
 if(!item.isFile()||!/\.(js|mjs)$/.test(item.name)||/backup/.test(item.name))continue;
 const file=path.join(root,item.name),result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status){console.error(file,result.stderr);process.exitCode=1;}count++;
}
const html=fs.readFileSync('dashboard/index.html','utf8');for(const [,src] of html.matchAll(/<script[^>]*src="\.\/([^"]+)"/g))if(!fs.existsSync(path.join('dashboard',src))){console.error('Missing script',src);process.exitCode=1;}
console.log(JSON.stringify({syntaxFiles:count,pass:!process.exitCode}));
