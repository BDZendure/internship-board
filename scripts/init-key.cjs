// Each installation keeps its key outside version control. Only the public part goes into WebKit.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const folder = path.join(process.argv[2], 'Application materials');
fs.mkdirSync(folder, {mode: 0o700, recursive: true});
if (fs.lstatSync(folder).isSymbolicLink()) throw Error('Expected a local materials folder');
const keyFile = path.join(folder, 'Queue-key.pem');
const starter = path.join(folder, 'Library.js');
if (!fs.existsSync(keyFile)) {
  if (fs.existsSync(starter)) throw Error('Restore the missing Queue-key.pem before rebuilding.');
  const {privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 3072});
  fs.writeFileSync(keyFile, privateKey.export({type:'pkcs8', format:'pem'}), {mode: 0o600, flag:'wx'});
}
if (!fs.lstatSync(keyFile).isFile()) throw Error('Invalid key file');
const publicKey = crypto.createPublicKey(fs.readFileSync(keyFile)).export({type:'spki', format:'der'}).toString('base64');
if (!fs.existsSync(starter)) {
  const payload = JSON.stringify({publicKey,initial:''});
  fs.writeFileSync(starter, 'window.boardStarter = '+payload+';\n', {mode: 0o600, flag:'wx'});
} else if (!fs.lstatSync(starter).isFile() || !fs.readFileSync(starter,'utf8').includes(publicKey)) {
  throw Error('Library.js and Queue-key.pem do not match. Restore the original pair.');
}
