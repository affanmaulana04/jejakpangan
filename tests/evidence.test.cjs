const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const sandbox={window:{},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,btoa,atob,Blob,URL,setTimeout};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/evidence.js'),'utf8'),sandbox);
const evidence=sandbox.window.JPEvidence;
const password='DemoJejakPangan2026!';
const file=new File(['DOKUMEN SINTETIS\nBayam 30 kg\n'],'bukti.txt',{type:'text/plain'});
let proof;
test('encrypts an original file with authenticated encryption and preserves SHA-256 of package',async()=>{
 proof=await evidence.encrypt(file,password,'DEMO-001','propose');
 assert.equal(proof.hash.length,66);assert.equal(proof.hash,await evidence.digest(proof.bytes));
 assert.ok(!new TextDecoder().decode(proof.bytes).includes('Bayam'));
 const decoded=await evidence.decrypt(new File([proof.bytes],'bukti.jpb'),password);
 assert.equal(decoded.batchId,'DEMO-001');assert.equal(decoded.name,'bukti.txt');
 assert.equal(new TextDecoder().decode(decoded.bytes),await file.text());
});
test('same plaintext gets fresh salt/IV and a different package hash',async()=>{
 const second=await evidence.encrypt(file,password,'DEMO-001','propose');
 assert.notEqual(proof.hash,second.hash);
});
test('wrong password and modified ciphertext cannot decrypt',async()=>{
 await assert.rejects(evidence.decrypt(new File([proof.bytes],'bukti.jpb'),'WrongPassword2026!'),/Kata sandi salah/);
 const obj=JSON.parse(new TextDecoder().decode(proof.bytes));const bytes=evidence.fromBase64(obj.ciphertext);bytes[0]^=1;obj.ciphertext=evidence.toBase64(bytes);
 await assert.rejects(evidence.decrypt(new File([JSON.stringify(obj)],'bukti.jpb'),password),/Kata sandi salah/);
});
test('weak passwords, oversized inputs and unrecognized formats are rejected',async()=>{
 await assert.rejects(evidence.encrypt(file,'short','DEMO-001','propose'),/12–256/);
 await assert.rejects(evidence.encrypt({size:6*1024*1024},password,'DEMO-001','propose'),/5 MB/);
 await assert.rejects(evidence.decrypt(new File(['not json'],'bukti.jpb'),password),/bukan paket/);
 const obj=JSON.parse(new TextDecoder().decode(proof.bytes));obj.iterations=1;
 await assert.rejects(evidence.decrypt(new File([JSON.stringify(obj)],'bukti.jpb'),password),/tidak didukung/);
});
