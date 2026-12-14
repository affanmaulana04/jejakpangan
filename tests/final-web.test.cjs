const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {webcrypto}=require('node:crypto'),{ethers}=require('../public/vendor/ethers.umd.min.js');
const root=path.join(__dirname,'../public'),A='0x8ce6DD260e6C5908b9F48dFe6Eab47B0013Fe14E',H='0x'+'ab'.repeat(32),password='DemoBuktiFinal2026!';
async function proofFixture(){
 const status={textContent:'',replaceChildren(...items){this.textContent=items.map(x=>x.textContent||'').join('');},append(){}},checked={checked:false},button={disabled:false},selected={files:[]},common={value:password};
 const filePasswords=[];const form={isConnected:true,querySelector(q){if(q==='[data-proof-status]')return status;if(q==='[data-inspected]')return checked;if(q==='[data-verify-review]')return button;if(q==='[data-proof-file]')return selected;if(q==='[data-proof-password]')return common;const m=q.match(/data-file-index="(\d+)"/);if(m)return filePasswords[Number(m[1])]||{value:''};throw Error('Unexpected selector '+q);}};
 const sandbox={ethers,window:{},crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,btoa,atob,Blob,URL,setTimeout,JP:{account:A,generation:1,pending:false},isBusy:false,isSelectingActor:false,isLoading:false,document:{querySelector:()=>form,createTextNode:text=>({textContent:text}),createElement:()=>({})}};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(root,'evidence.js'),'utf8'),sandbox);
 vm.runInContext(fs.readFileSync(path.join(root,'quorum.js'),'utf8')+';this.board=JPQuorum;',sandbox);
 const b={id:'PROOF-001',harvestEvidenceHash:null,acceptedTransfers:[]};sandbox.getBatch=()=>b;sandbox.board.validateHistory=()=>H;sandbox.board.reviewTrail=x=>x.acceptedTransfers;
 for(let i=0;i<4;i++){
  const proof=await sandbox.window.JPEvidence.encrypt(new File(['SYNTHETIC '+i],'document-'+i+'.txt'),password,b.id,i?'propose':'register');
  selected.files.push(new File([proof.bytes],'proof-'+i+'.jpb'));filePasswords.push({value:''});
  if(i)b.acceptedTransfers.push({evidenceHash:proof.hash});else b.harvestEvidenceHash=proof.hash;
 }
 return {sandbox,b,form,status,selected,filePasswords,checked,button};
}
test('complete final review verifies all four packages and binds approval to the full-history hash',async()=>{
 const f=await proofFixture();await f.sandbox.board.verify(f.b.id);
 assert.equal(f.sandbox.board.verified.get(f.sandbox.board.proofKey(f.b.id)),H);assert.match(f.status.textContent,/semua hash cocok/);assert.equal(f.checked.checked,false);assert.equal(f.button.disabled,false);
});
test('missing evidence clears earlier verification and cannot authorize a final approval',async()=>{
 const f=await proofFixture();f.sandbox.board.verified.set(f.sandbox.board.proofKey(f.b.id),H);f.selected.files.pop();await f.sandbox.board.verify(f.b.id);
 assert.match(f.status.textContent,/belum lengkap/);assert.equal(f.sandbox.board.verified.size,0);
});
test('wrong passwords fail, individual package passwords work',async()=>{
 const f=await proofFixture();f.filePasswords[2].value='WrongPassword2026!';await f.sandbox.board.verify(f.b.id);assert.equal(f.sandbox.board.verified.size,0);
 f.filePasswords[2].value=password;await f.sandbox.board.verify(f.b.id);assert.equal(f.sandbox.board.verified.size,1);
});
test('a matching byte hash with wrong batch metadata or proof purpose is rejected',async()=>{
 const f=await proofFixture(),e=f.sandbox.window.JPEvidence;
 const bad=await e.encrypt(new File(['OTHER'],'other.txt'),password,'OTHER-001','register');f.selected.files[0]=new File([bad.bytes],'other.jpb');f.b.harvestEvidenceHash=bad.hash;
 await f.sandbox.board.verify(f.b.id);assert.match(f.status.textContent,/ID batch atau tujuan/);assert.equal(f.sandbox.board.verified.size,0);
});
test('changing account during verification cannot reuse another account proof authorization',async()=>{
 const f=await proofFixture(),e=f.sandbox.window.JPEvidence,original=e.decrypt.bind(e);let changed=false;e.decrypt=async(...args)=>{const result=await original(...args);if(!changed){f.sandbox.JP.generation++;changed=true;}return result;};
 await f.sandbox.board.verify(f.b.id);assert.match(f.status.textContent,/berubah/);assert.equal(f.sandbox.board.verified.size,0);
});
test('legacy per-transfer contract is explicitly refused; final-validation contract can connect',async()=>{
 const members=Array.from({length:7},(_,i)=>ethers.getAddress('0x'+String(i+1).padStart(40,'0')));let marker='JP-QUORUM-1';
 const wallet={request:async({method})=>method==='eth_chainId'?'0xaa36a7':[members[0]],on(){}};
 const contract={quorumVersion:async()=>marker,getValidators:async()=>members,roles:async()=>1n};
 const E={...ethers,BrowserProvider:class{async getCode(){return '0x1234';}},Contract:class{constructor(){return contract;}}};
 const sandbox={ethers:E,Event,window:{ethereum:wallet,dispatchEvent(){}},fetch:async()=>({ok:true,json:async()=>[]}),sessionStorage:{getItem(){return null;},setItem(){}},localStorage:{getItem(){return null;}}};vm.createContext(sandbox);
 vm.runInContext(fs.readFileSync(path.join(root,'chain.js'),'utf8')+';JP_CONFIG.address="'+members[0]+'";this.adapter=JP;',sandbox);
 await assert.rejects(sandbox.adapter.connect(),/quy|Kontrak ini masih memakai aturan lama/);marker='JP-PRE-RETAIL-3';assert.equal(await sandbox.adapter.connect(),true);assert.equal(sandbox.adapter.committee.length,7);
});
