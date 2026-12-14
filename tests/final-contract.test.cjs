const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const ganache=require('ganache'),{ethers}=require('../public/vendor/ethers.umd.min.js');
const {compile}=require('../scripts/compile-final.cjs');
test('pre-retail final committee gate and complete business lifecycle',async t=>{
 const build=compile('shanghai'),rpc=ganache.provider({logging:{quiet:true},chain:{hardfork:'shanghai'},wallet:{totalAccounts:10}});
 const provider=new ethers.BrowserProvider(rpc);provider.pollingInterval=10;
 try{
  const signers=await Promise.all(Array.from({length:10},(_,i)=>provider.getSigner(i))),a=await Promise.all(signers.map(s=>s.getAddress()));
  const factory=new ethers.ContractFactory(build.abi,build.evm.bytecode.object,signers[0]);
  await t.test('constructor requires seven unique nonzero members',async()=>{
   for(const last of [ethers.ZeroAddress,a[0]])await assert.rejects(factory.getDeployTransaction([...a.slice(0,6),last]).then(tx=>provider.estimateGas({...tx,from:a[0]})));
  });
  const c=await factory.deploy(a.slice(0,7));await c.waitForDeployment();assert.equal(await c.quorumVersion(),'JP-PRE-RETAIL-3');
  assert.deepEqual(await Promise.all(a.slice(0,7).map(x=>c.roles(x))),[1n,1n,2n,2n,3n,4n,5n]);
  const H=ethers.sha256(ethers.toUtf8Bytes('synthetic encrypted proof')),commit=async p=>(await p).wait();let seq=0;
  async function reg(){let id='RETAIL-'+String(++seq).padStart(3,'0');await commit(c.registerBatch(id,'Bayam',30,'KEBUN-A',100,H));return id;}
  async function prop(id,from,to){const pid=await c.nextProposalId();await commit(c.connect(signers[from]).proposeTransfer(id,a[to],(await c.getBatch(id)).version,0,H,'GUDANG-A',200));return pid;}
  async function arrive(id){let from=0;for(const to of [2,4]){const pid=await prop(id,from,to);await commit(c.connect(signers[to]).acceptTransfer(id,pid,H,0,30));from=to;}return prop(id,4,5);}
  async function inspect(id,pid){await commit(c.connect(signers[5]).inspectRetailDelivery(id,pid,H,0,30));return (await c.getFinalReview(id)).historyHash;}
  const vote=(id,i,yes=true,hash=ethers.ZeroHash)=>c.connect(signers[i]).voteFinalBatch(id,yes,hash,yes?'':'Kondisi perlu diperiksa');
  await t.test('Logistik and Distributor accept without any committee vote; no premature final review',async()=>{
   const id=await reg();await assert.rejects(c.voteFinalBatch.staticCall(id,true,H,''),/FINAL_REVIEW_NOT_READY/);
   let from=0;for(const to of [2,4]){const pid=await prop(id,from,to);assert.equal((await c.getFinalReview(id)).exists,false);await commit(c.connect(signers[to]).acceptTransfer(id,pid,H,0,30));assert.equal((await c.getBatch(id)).custodian,a[to]);from=to;}
   assert.equal((await c.getAcceptedTransfers(id)).length,2);assert.deepEqual([...(await c.getFinalVotes(id))],Array(7).fill(0n));
  });
  await t.test('only target Peritel can inspect; wrong document, condition and quantity fail; inspection does not accept',async()=>{
   const id=await reg(),pid=await arrive(id);
   await assert.rejects(c.connect(signers[5]).acceptTransfer.staticCall(id,pid,H,0,30),/RETAIL_INSPECTION_REQUIRED/);
   await assert.rejects(c.voteFinalBatch.staticCall(id,true,H,''),/FINAL_REVIEW_NOT_READY/);
   await assert.rejects(c.inspectRetailDelivery.staticCall(id,pid,H,0,30),/RETAIL_RECIPIENT_ONLY/);
   for(const [hash,cond,qty,error] of [[ethers.ZeroHash,0,30,'EVIDENCE_MISMATCH'],[H,1,30,'CONDITION_MISMATCH'],[H,0,29,'QUANTITY_MISMATCH']])await assert.rejects(c.connect(signers[5]).inspectRetailDelivery.staticCall(id,pid,hash,cond,qty),new RegExp(error));
   await inspect(id,pid);assert.equal((await c.getBatch(id)).custodian,a[4]);assert.equal((await c.getPendingTransfer(id)).active,true);assert.equal((await c.getAcceptedTransfers(id)).length,2);
   await assert.rejects(c.connect(signers[5]).inspectRetailDelivery.staticCall(id,pid,H,0,30),/FINAL_REVIEW_ALREADY_EXISTS/);
  });
  await t.test('four approvals block final acceptance, five open it; only Peritel completes custody transfer',async()=>{
   const id=await reg(),pid=await arrive(id),hash=await inspect(id,pid),version=(await c.getBatch(id)).version;
   for(let i=0;i<4;i++)await commit(vote(id,i,true,hash));
   await assert.rejects(c.connect(signers[5]).acceptTransfer.staticCall(id,pid,H,0,30),/FINAL_APPROVAL_REQUIRED/);
   assert.equal((await c.getBatch(id)).custodian,a[4]);await commit(vote(id,4,true,hash));
   assert.equal((await c.getFinalReview(id)).decision,1n);assert.equal((await c.getBatch(id)).custodian,a[4]);assert.equal((await c.getBatch(id)).version,version);
   await assert.rejects(c.acceptTransfer.staticCall(id,pid,H,0,30),/RECIPIENT_ONLY/);
   await commit(c.connect(signers[5]).acceptTransfer(id,pid,H,0,30));assert.equal((await c.getBatch(id)).custodian,a[5]);assert.equal((await c.getAcceptedTransfers(id)).length,3);assert.equal((await c.getPendingTransfer(id)).active,false);
   await assert.rejects(c.connect(signers[5]).acceptTransfer.staticCall(id,pid,H,0,30),/TRANSFER_NOT_PENDING/);
  });
  await t.test('three rejections block retail receipt and preserve distributor custody and past handoffs',async()=>{
   const id=await reg(),pid=await arrive(id);await inspect(id,pid);for(let i=0;i<3;i++)await commit(vote(id,i,false));
   assert.equal((await c.getFinalReview(id)).decision,2n);await assert.rejects(c.connect(signers[5]).acceptTransfer.staticCall(id,pid,H,0,30),/FINAL_APPROVAL_REQUIRED/);
   assert.equal((await c.getBatch(id)).custodian,a[4]);assert.equal((await c.getAcceptedTransfers(id)).length,2);assert.equal(await c.finalVoteReasons(await c.batchKey(id),a[0]),'Kondisi perlu diperiksa');
  });
  await t.test('nonmember, duplicate, wrong digest, missing or long rejection reason fail',async()=>{
   const id=await reg(),pid=await arrive(id),hash=await inspect(id,pid);
   await assert.rejects(c.connect(signers[8]).voteFinalBatch.staticCall(id,true,hash,''),/VALIDATOR_ONLY/);
   await assert.rejects(c.voteFinalBatch.staticCall(id,true,H,''),/HISTORY_MISMATCH/);
   await assert.rejects(c.voteFinalBatch.staticCall(id,false,ethers.ZeroHash,''),/REJECTION_REASON_REQUIRED/);
   await assert.rejects(c.voteFinalBatch.staticCall(id,false,ethers.ZeroHash,'x'.repeat(161)),/REASON_TOO_LONG/);
   await commit(vote(id,0,true,hash));await assert.rejects(c.voteFinalBatch.staticCall(id,true,hash,''),/ALREADY_VOTED/);
  });
  await t.test('closed quorum rejects further votes; four yes and three no cannot unlock acceptance',async()=>{
   const id=await reg(),pid=await arrive(id),hash=await inspect(id,pid);for(let i=0;i<4;i++)await commit(vote(id,i,true,hash));for(let i=4;i<7;i++)await commit(vote(id,i,false));
   assert.equal((await c.getFinalReview(id)).decision,2n);await assert.rejects(c.connect(signers[5]).acceptTransfer.staticCall(id,pid,H,0,30),/FINAL_APPROVAL_REQUIRED/);
  });
  await t.test('cancelling or disputing a final proposal invalidates review; retry resets votes and binds a new proposal',async()=>{
   const id=await reg();let pid=await arrive(id),hash=await inspect(id,pid);await commit(vote(id,0,true,hash));await commit(c.connect(signers[4]).cancelTransfer(id,pid));
   assert.equal((await c.getFinalReview(id)).decision,3n);await assert.rejects(c.voteFinalBatch.staticCall(id,true,hash,''),/FINAL_REVIEW_NOT_READY/);
   pid=await prop(id,4,5);assert.equal((await c.getFinalReview(id)).exists,false);assert.deepEqual([...(await c.getFinalVotes(id))],Array(7).fill(0n));
   const newHash=await inspect(id,pid);assert.notEqual(newHash,hash);await assert.rejects(c.voteFinalBatch.staticCall(id,true,hash,''),/HISTORY_MISMATCH/);
   await commit(c.connect(signers[5]).disputeTransfer(id,pid,0));assert.equal((await c.getFinalReview(id)).decision,3n);assert.equal((await c.getBatch(id)).custodian,a[4]);
  });
  await t.test('browser recomputes inspection digest from two accepted handoffs and final pending proposal',async()=>{
   const id=await reg(),pid=await arrive(id),hash=await inspect(id,pid),raw=await c.getBatch(id),r=await c.getFinalReview(id),p=await c.getPendingTransfer(id),trail=await c.getAcceptedTransfers(id);
   const sandbox={ethers};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/quorum.js'),'utf8')+';this.board=JPQuorum;',sandbox);
   const b={id,product:raw.product,quantityKg:Number(raw.quantityKg),origin:raw.origin,harvestedAt:new Date(Number(raw.harvestedAt)*1000).toISOString(),harvestEvidenceHash:H,custodian:'Org3MSP',custodianAddress:raw.custodian,version:Number(raw.version),finalReview:{exists:true,historyHash:hash,batchVersion:Number(r.batchVersion),proposalId:String(pid),inspectedAt:Number(r.inspectedAt)},pending:{id:String(pid),fromAddress:p.from,toAddress:p.to,to:'Org4MSP',quantityKg:Number(p.quantityKg),condition:'GOOD',evidenceHash:H,location:p.location,occurredAt:new Date(Number(p.occurredAt)*1000).toISOString()},acceptedTransfers:trail.map(t=>({proposalId:String(t.proposalId),from:t.from,to:t.to,quantityKg:Number(t.quantityKg),condition:'GOOD',evidenceHash:t.evidenceHash,location:t.location,occurredAt:Number(t.occurredAt),acceptedAt:Number(t.acceptedAt)}))};
   assert.equal(sandbox.board.validateHistory(b),hash);b.pending.location='OTHER';assert.throws(()=>sandbox.board.validateHistory(b),/Digest/);
  });
  await t.test('business roles, expected version, quantity and custody remain enforced',async()=>{
   const id=await reg();await assert.rejects(c.connect(signers[8]).registerBatch.staticCall('DENIED','Bayam',30,'KEBUN-A',100,H),/KOPERASI_ONLY/);
   await assert.rejects(c.proposeTransfer.staticCall(id,a[4],1,0,H,'GUDANG-A',200),/INVALID_RECIPIENT_ROLE/);
   await assert.rejects(c.proposeTransfer.staticCall(id,a[2],999,0,H,'GUDANG-A',200),/STALE_VERSION/);
   const pid=await prop(id,0,2);await assert.rejects(c.connect(signers[2]).acceptTransfer.staticCall(id,pid,H,1,30),/CONDITION_MISMATCH/);await assert.rejects(c.connect(signers[2]).acceptTransfer.staticCall(id,pid,H,0,29),/QUANTITY_MISMATCH/);
   await assert.rejects(c.connect(signers[8]).assignRole.staticCall(a[9],1),/ADMIN_ONLY/);
  });
 }finally{await rpc.disconnect();}
});
