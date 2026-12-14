// Account switching tests use an explicit fake wallet; no user keys or chain writes.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {ethers}=require('../public/vendor/ethers.umd.min.js');
const A='0x8ce6dd260e6c5908b9f48dfe6eab47b0013fe14e';
const B='0x1ebc51c7cf09bf59605b93bad08f1712cfae676a';
function fixture(){
 const events=[],listeners={},storage=new Map();
 const sandbox={ethers,Event,performance,console,window:{dispatchEvent:e=>events.push(e.type)},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/chain.js'),'utf8'),sandbox);
 const jp=sandbox.window.JP;
 jp.account=ethers.getAddress(A);jp.role=1;
 jp.wallet={request:async({method})=>method==='eth_chainId'?'0xaa36a7':[A,B],on:(name,fn)=>listeners[name]=fn};
 jp.contract={roles:async a=>a.toLowerCase()===A?1n:2n};
 return {jp,listeners,events,storage};
}
test('selects a permitted non-first account, checks on-chain role, and remembers it',async()=>{
 const {jp,storage}=fixture();await jp.selectAccount(B);
 assert.equal(jp.account.toLowerCase(),B);assert.equal(jp.role,2);assert.equal(jp.availableAccounts.length,2);
 assert.equal(storage.get('jp:actor').toLowerCase(),B);
});
test('unauthorized account does not replace the active signer',async()=>{
 const {jp}=fixture();jp.wallet.request=async({method})=>method==='eth_chainId'?'0xaa36a7':[A];
 await assert.rejects(jp.selectAccount(B),e=>e.code==='ACCOUNT_NOT_CONNECTED');
 assert.equal(jp.account.toLowerCase(),A);assert.equal(jp.role,1);
});
test('role mismatch, wrong network, and a pending transaction block selection',async()=>{
 const {jp}=fixture();jp.contract.roles=async()=>4n;
 await assert.rejects(jp.selectAccount(B),/Role wallet/);assert.equal(jp.role,1);
 jp.wallet.request=async({method})=>method==='eth_chainId'?'0x1':[A,B];
 await assert.rejects(jp.selectAccount(B),/Sepolia/);
 jp.pending=true;await assert.rejects(jp.selectAccount(B),/transaksi selesai/);
});
test('an obsolete asynchronous role response cannot override the latest selection',async()=>{
 const {jp}=fixture();let resolveOld;
 jp.contract.roles=a=>a.toLowerCase()===B?new Promise(r=>resolveOld=r):Promise.resolve(1n);
 const old=jp.selectAccount(B);await new Promise(r=>setImmediate(r));
 await jp.selectAccount(A);resolveOld(2n);
 await assert.rejects(old,/Pilihan akun berubah/);assert.equal(jp.account.toLowerCase(),A);
});
test('account reorder preserves a selected authorized actor; revoked access clears it',async()=>{
 const {jp,listeners,events}=fixture();await jp.selectAccount(B);jp.bindWallet(jp.wallet);
 listeners.accountsChanged([A,B]);assert.equal(jp.account.toLowerCase(),B);assert.equal(jp.role,2);
 listeners.accountsChanged([A]);assert.equal(jp.account,'');assert.equal(jp.role,0);
 assert.ok(events.includes('jp:accountsChanged'));
});
test('network change invalidates provider and signer',()=>{
 const {jp,listeners}=fixture();jp.provider={};jp.bindWallet(jp.wallet);listeners.chainChanged('0x1');
 assert.equal(jp.account,'');assert.equal(jp.provider,null);assert.equal(jp.contract,null);
});
test('account setup requests eth_accounts permission and propagates rejection without sending',async()=>{
 const {jp}=fixture();const calls=[];
 jp.wallet.request=async q=>{calls.push(q);const e=new Error('rejected');e.code=4001;throw e;};
 // authorizeAccounts discovers the injected wallet, as the actual web app does.
 const sandbox={ethers,Event,window:{ethereum:jp.wallet},sessionStorage:{getItem:()=>null,setItem:()=>{}}};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/chain.js'),'utf8'),sandbox);
 await assert.rejects(sandbox.window.JP.authorizeAccounts(),e=>e.code===4001);
 assert.equal(calls.length,1);assert.equal(calls[0].method,'wallet_requestPermissions');
 assert.equal(JSON.stringify(calls[0].params),'[{"eth_accounts":{}}]');
});
test('transaction requests the UI-selected signer, not the first exposed account',async()=>{
 const {jp}=fixture();await jp.selectAccount(B);let signerAddress,connectedSigner;
 jp.status=()=>{};jp.provider={getSigner:async address=>{signerAddress=address;return {address};}};
 const fn=Object.assign(async()=>({hash:'0x'+'ab'.repeat(32),wait:async()=>({status:1,hash:'0x'+'ab'.repeat(32),blockNumber:123})}),{staticCall:async()=>{}});
 jp.contract={connect:signer=>{connectedSigner=signer;return {acceptTransfer:fn};},getBatch:async()=>({}),getPendingTransfer:async()=>({active:true,proposalId:1n})};
 await jp.action({action:'accept',id:'TEST-001',proposalId:'1',condition:'GOOD',evidenceHash:'0x'+'12'.repeat(32),quantityKg:'30'});
 assert.equal(signerAddress.toLowerCase(),B);assert.equal(connectedSigner.address.toLowerCase(),B);
});
