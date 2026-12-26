// Open only the requested kind of local, opted-in materials. No network or external packages.
'use strict';
const crypto=require('node:crypto'), fs=require('node:fs'), path=require('node:path');
try {
  const {materials,...metadata}=JSON.parse(fs.readFileSync(0,'utf8'));
  if(metadata.version!==2 || metadata.files!==true)throw Error();
  if(process.argv[2]==='--profile'?metadata.purpose!=='autofill':metadata.purpose!==undefined)throw Error();
  const key=crypto.privateDecrypt({
    key:fs.readFileSync(path.join(__dirname,'Application materials','Queue-key.pem')),
    padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'
  },Buffer.from(materials.key,'base64'));
  const payload=Buffer.from(materials.body,'base64');
  const decrypt=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(materials.iv,'base64'),{authTagLength:16});
  decrypt.setAAD(Buffer.from(JSON.stringify(metadata)));
  decrypt.setAuthTag(payload.subarray(-16));
  const plain=Buffer.concat([decrypt.update(payload.subarray(0,-16)),decrypt.final()]);
  process.stdout.write(plain);
}catch{
  console.error('Cannot open these materials with the local board key. Save a new queue in the original board.');
  process.exitCode=1
}
