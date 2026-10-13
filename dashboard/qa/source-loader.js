const fs=require('node:fs'),path=require('node:path');
const moduleFiles=['table-workspaces.js','channel-management.js','backup-storage.js'];
function readApp(root=path.resolve(__dirname,'..')){
 const app=fs.readFileSync(path.join(root,'dashboard-app.js'),'utf8'),at=app.lastIndexOf('\nload(); bind();');
 if(at<0)throw new Error('Application boot boundary missing');
 return app.slice(0,at)+'\n'+moduleFiles.map(name=>fs.readFileSync(path.join(root,name),'utf8')).join('\n')+app.slice(at);
}
module.exports={readApp,moduleFiles};
