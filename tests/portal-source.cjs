// Assemble the isolated WebKit function bodies in the same order as the Mac build.
const fs=require('node:fs'),path=require('node:path');
const root=[path.join(__dirname,'../macos'),path.join(__dirname,'../../macos')].find(p=>fs.existsSync(p));
const read=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8');
module.exports=name=>[
  'Verification',
  ...(['PortalAgent','PortalStep','WorkdayProfile'].includes(name)?['DisabilityIdentity']:[]),
  name
].map(read).join('\n');
