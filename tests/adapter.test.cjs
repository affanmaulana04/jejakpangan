// Tests the web adapter with a controlled wallet/contract; does not prove on-chain execution.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {ethers} = require('../public/vendor/ethers.umd.min.js');
const source = fs.readFileSync(path.join(__dirname,'../public/chain.js'),'utf8').replace('deploymentBlock: 0','deploymentBlock: 12270818');
const account='0x8ce6dd260e6c5908b9f48dfe6eab47b0013fe14e';
const recipient='0x1ebc51c7cf09bf59605b93bad08f1712cfae676a';
const hash='0x'+'12'.repeat(32);
function setup() {
 const storage=new Map();
 const sandbox={window:{dispatchEvent:()=>{}},ethers,console,Event,performance,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/metrics.js'),'utf8'),sandbox);vm.runInContext(source,sandbox);
 const jp=sandbox.window.JP, calls=[];
 jp.account=account;jp.status=()=>{};
 jp.wallet={request:async ({method})=>method==='eth_chainId'?'0xaa36a7':[account]};
 jp.provider={getSigner:async()=>({})};
 const write={};
 for(const name of ['registerBatch','proposeTransfer','acceptTransfer','disputeTransfer','cancelTransfer','voteFinalBatch','inspectRetailDelivery']){
  const fn=async(...args)=>{calls.push({step:'send',name,args});return {hash,wait:async()=>({status:1,hash,blockNumber:100})};};
  fn.staticCall=async(...args)=>{calls.push({step:'preflight',name,args});};
  write[name]=fn;
 }
 jp.contract={connect:()=>write,getBatch:async()=>({custodian:account}),getPendingTransfer:async()=>({active:true,proposalId:7n})};
 return {jp,calls,write,metrics:sandbox.window.JPMetrics};
}
test('registration submits encrypted-file digest, converts time, preflights then confirms receipt',async()=>{
 const {jp,calls}=setup();
 const r=await jp.action({action:'register',id:'SAY-001',product:'Bayam',quantity:'30',origin:'KEBUN-A',harvestedAt:'2026-12-01T01:00:00Z',evidenceHash:hash});
 assert.equal(r.type,'REGISTERED');assert.equal(calls[0].step,'preflight');assert.equal(calls[1].step,'send');
 assert.equal(calls[1].args[4],1796086800);assert.equal(calls[1].args[5],hash);
 assert.equal(jp.pending,false);
});

test('final voting sends batch ID and full-history digest and records a separate historyHash metric',async()=>{
 const {jp,calls,metrics}=setup();jp.quorum=true;
 const result=await jp.action({action:'finalVote',id:'SAY-001',approve:true,historyHash:hash,reason:''});
 assert.equal(result.type,'VOTED');assert.equal(calls[1].name,'voteFinalBatch');assert.deepEqual(calls[1].args,['SAY-001',true,hash,'']);
 assert.equal(metrics.read()[0].historyHash,hash);assert.equal(metrics.read()[0].evidenceHash,'');
});
test('proposal uses recipient address, captured version, condition and hash',async()=>{
 const {jp,calls}=setup();
 await jp.action({action:'propose',id:'SAY-001',recipient,version:'3',condition:'GOOD',evidenceHash:hash,location:'GUDANG-A',occurredAt:'2026-12-01T03:00:00Z'});
 assert.equal(calls[1].name,'proposeTransfer');assert.equal(calls[1].args[1].toLowerCase(),recipient);assert.equal(calls[1].args[2],'3');assert.equal(calls[1].args[3],0);
});
test('accept, dispute and cancel preserve the captured proposal ID',async()=>{
 for(const [action,name] of [['inspect','inspectRetailDelivery'],['accept','acceptTransfer'],['dispute','disputeTransfer'],['cancel','cancelTransfer']]){
  const {jp,calls}=setup();
  await jp.action({action,id:'SAY-001',proposalId:'7',evidenceHash:hash,condition:'GOOD',quantityKg:'30',reason:'EVIDENCE_MISMATCH'});
  assert.equal(calls[1].name,name);assert.equal(calls[1].args[1],'7');
  if(action==='accept')assert.equal(calls[1].args[2],hash);
  if(action==='dispute')assert.equal(calls[1].args[2],2);
 }
});
test('stale proposal never sends a transaction',async()=>{
 const {jp,calls}=setup();
 await assert.rejects(jp.action({action:'cancel',id:'SAY-001',proposalId:'6'}),/PROPOSAL_ID_MISMATCH/);
 assert.equal(calls.length,0);
});
test('preflight rejection never sends a gas-consuming transaction',async()=>{
 const {jp,calls,write}=setup();
 write.acceptTransfer.staticCall=async()=>{throw new Error('RECIPIENT_ONLY');};
 await assert.rejects(jp.action({action:'accept',id:'SAY-001',proposalId:'7',condition:'GOOD',evidenceHash:hash,quantityKg:30}),/RECIPIENT_ONLY/);
 assert.equal(calls.length,0);assert.equal(jp.pending,false);
});
test('wrong chain and changed account are blocked',async()=>{
 for(const response of ['0x1',[recipient]]){
  const {jp,calls}=setup();
  jp.wallet.request=async({method})=>method==='eth_chainId'?(typeof response==='string'?response:'0xaa36a7'):(Array.isArray(response)?response:[account]);
  await assert.rejects(jp.action({action:'register'}));assert.equal(calls.length,0);
 }
});
test('concurrent send and failed receipts are not reported as success',async()=>{
 const {jp,write}=setup();jp.pending=true;
 await assert.rejects(jp.action({}),/menunggu/);jp.pending=false;
 write.cancelTransfer=Object.assign(async()=>({hash,wait:async()=>({status:0,hash})}),{staticCall:async()=>{}});
 await assert.rejects(jp.action({action:'cancel',id:'SAY-001',proposalId:'7'}),/Transaksi gagal/);
 assert.equal(jp.pending,false);
});
test('snapshot decodes actual ABI event format, versions, addresses and pending state',async()=>{
 const {jp}=setup();
 const iface=new ethers.Interface(JSON.parse(fs.readFileSync(path.join(__dirname,'../public/quorum-abi.json'))));
 const key=ethers.keccak256(ethers.toUtf8Bytes('SAY-001'));
 const definitions=[
  ['BatchRegistered',[key,account,'SAY-001',hash,30n,1796086800n]],
  ['TransferProposed',[key,7n,account,recipient,0,hash,'GUDANG-A',1796094000n]],
  ['TransferAccepted',[key,7n,recipient,3n,1796095000n]]
 ];
 const logs=definitions.map(([name,args],i)=>({...iface.encodeEventLog(iface.getEvent(name),args),blockNumber:12270818+i,index:i,transactionHash:'0x'+String(i+1).repeat(64)}));
 jp.wallet.request=async({method})=>({eth_accounts:[account],eth_chainId:'0xaa36a7',eth_blockNumber:'0xbb3deb'}[method]);
 // Avoid dependence on any current public chain height.
 const top=12270820;
 jp.wallet.request=async({method})=>({eth_accounts:[account],eth_chainId:'0xaa36a7',eth_blockNumber:ethers.toQuantity(top)}[method]);
 jp.contract={interface:iface,batchCount:async()=>1n,batchIdAt:async()=> 'SAY-001',
  getBatch:async()=>({id:'SAY-001',product:'Bayam',quantityKg:30n,origin:'KEBUN-A',harvestedAt:1796086800n,harvestEvidenceHash:hash,custodian:recipient,version:3n}),
  getPendingTransfer:async()=>({active:false}),getFinalReview:async()=>({exists:false,historyHash:ethers.ZeroHash,batchVersion:0n,proposalId:0n,inspectedAt:0n,approvals:0n,rejections:0n,decision:0n}),getFinalVotes:async()=>Array(7).fill(0n),getAcceptedTransfers:async()=>[],getHistoryHash:async()=>hash,roles:async a=>a.toLowerCase()===account?1n:2n};
 jp.provider={getLogs:async()=>logs,getBlock:async()=>({timestamp:1796095000})};
 const snapshot=await jp.snapshot();
 assert.equal(snapshot.batches[0].custodian,'Org2MSP');assert.equal(snapshot.batches[0].pending,null);
 assert.equal(snapshot.events.map(e=>e.type).join(','),'REGISTERED,PROPOSED,ACCEPTED');
 assert.equal(snapshot.events.map(e=>e.version).join(','),'1,2,3');
 assert.equal(snapshot.events[2].blockNumber,top);
 assert.equal(snapshot.batches[0].harvestEvidenceHash,hash);
});

test('measurements use actual receipt gas and distinguish confirmation observation from finality',async()=>{
 const {jp,write,metrics}=setup();
 write.cancelTransfer=Object.assign(async()=>({hash,wait:async()=>({status:1,hash,blockNumber:123,gasUsed:21000n,gasPrice:1000000000n})}),{staticCall:async()=>{}});
 await jp.action({action:'cancel',id:'SAY-001',proposalId:'7'});
 const record=metrics.read()[0];
 assert.equal(record.gasUsed,'21000');assert.equal(record.feeEth,'0.000021');assert.equal(record.status,'CONFIRMED');
 assert.ok(record.observedConfirmationMs>=0);assert.ok(record.submittedAt);assert.ok(record.receiptObservedAt);
 assert.ok(metrics.csv().includes('observedConfirmationMs'));assert.ok(!metrics.csv().includes('privateKey'));
});
test('failed mined receipt is recorded as failed with gas, never as uncertain success',async()=>{
 const {jp,write,metrics}=setup();
 write.cancelTransfer=Object.assign(async()=>({hash,wait:async()=>{const e=new Error('execution reverted');e.receipt={status:0,hash,blockNumber:124,gasUsed:30000n,gasPrice:1000000000n};throw e;}}),{staticCall:async()=>{}});
 await assert.rejects(jp.action({action:'cancel',id:'SAY-001',proposalId:'7'}));
 const record=metrics.read()[0];assert.equal(record.status,'FAILED');assert.equal(record.gasUsed,'30000');assert.equal(record.feeEth,'0.00003');
});
