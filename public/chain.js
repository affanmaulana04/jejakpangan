'use strict';
// Contract and public addresses supplied for this JejakPangan deployment.
const JP_CONFIG = {
  chainId: '0xaa36a7',
  address: '',
  deploymentBlock: 0,
  wallets: {
    Org1MSP: '0x8ce6DD260e6C5908b9F48dFe6Eab47B0013Fe14E',
    Org2MSP: '0x1ebC51C7CF09bf59605b93bAd08f1712cfae676a',
    Org3MSP: '0xC83fe947b0fD7D37904A63474C8b73F874cBF889',
    Org4MSP: '0xf334AdA8d90554F921180501487b119D900fb073'
  }
};
let JP_SAVED_DEPLOYMENT = null;
try { JP_SAVED_DEPLOYMENT = JSON.parse(localStorage.getItem('jp:pre-retail-deployment:v3') || 'null'); } catch {}
if (JP_SAVED_DEPLOYMENT && ethers.isAddress(JP_SAVED_DEPLOYMENT.address) && Number.isSafeInteger(JP_SAVED_DEPLOYMENT.block) && JP_SAVED_DEPLOYMENT.block > 0) {
  JP_CONFIG.address = ethers.getAddress(JP_SAVED_DEPLOYMENT.address.toLowerCase());
  JP_CONFIG.deploymentBlock = JP_SAVED_DEPLOYMENT.block;
}
const JP = {
  account: '', role: 0, availableAccounts: [], provider: null, contract: null, wallet: null,
  generation: 0, pending: false, abi: null, quorum: false, committee: [],
  preferredAccount: '',
  rememberAccount(account) {
    this.preferredAccount = account;
    try { sessionStorage.setItem('jp:actor', account); } catch {}
  },
  preferred() {
    try { return this.preferredAccount || sessionStorage.getItem('jp:actor') || ''; } catch { return this.preferredAccount; }
  },
  async authorizeAccounts() {
    if (this.pending) throw new Error('Tunggu transaksi selesai sebelum menghubungkan akun.');
    const wallet = window.ethereum?.providers?.find(p => p.isMetaMask) || window.ethereum;
    if (!wallet) throw new Error('Buka situs ini di browser yang memiliki extension MetaMask.');
    await wallet.request({method: 'wallet_requestPermissions', params: [{eth_accounts: {}}]});
    return this.connect(true);
  },
  empty() {
    return {batches: [], events: [], organizations: {}, mode: 'ETHEREUM_SEPOLIA', contractAddress: JP_CONFIG.address, chainId: 11155111};
  },
  status(message, hash) {
    const box = document.getElementById('chainStatus');
    box.replaceChildren(document.createTextNode(message + ' '));
    if (hash) {
      const link = document.createElement('a');
      link.href = 'https://sepolia.etherscan.io/tx/' + hash;
      link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = 'Lihat transaksi'; box.append(link);
    }
  },
  async connect(request = true) {
    const wallet = window.ethereum?.providers?.find(p => p.isMetaMask) || window.ethereum;
    if (!wallet) throw new Error('Pasang atau aktifkan extension MetaMask di browser ini.');
    this.wallet = wallet;
    const accounts = await wallet.request({method: request ? 'eth_requestAccounts' : 'eth_accounts'});
    if (!accounts.length) return false;
    this.availableAccounts = accounts.map(a => ethers.getAddress(a));
    if (!ethers.isAddress(JP_CONFIG.address) || JP_CONFIG.address === ethers.ZeroAddress) throw new Error('Kontrak validasi akhir belum dipasang. Buka Komite > Konfigurasi dan masukkan deployment JejakPanganFinalValidation.');
    let chain = await wallet.request({method: 'eth_chainId'});
    if (chain !== JP_CONFIG.chainId) {
      if (!request) throw new Error('Pilih jaringan Sepolia di MetaMask, lalu klik Connect MetaMask.');
      await wallet.request({method: 'wallet_switchEthereumChain', params: [{chainId: JP_CONFIG.chainId}]});
    }
    const generation = ++this.generation;
    const provider = new ethers.BrowserProvider(wallet);
    if (!this.abi) {
      const response = await fetch('quorum-abi.json', {cache: 'no-store'});
      if (!response.ok) throw new Error('ABI contract tidak dapat dibaca.');
      this.abi = await response.json();
    }
    // Normalize address casing; role checks always come from the deployed contract.
    const contract = new ethers.Contract(JP_CONFIG.address.toLowerCase(), this.abi, provider);
    const code = await provider.getCode(JP_CONFIG.address.toLowerCase());
    if (code === '0x') throw new Error('Contract tidak ditemukan pada jaringan ini.');
    let quorum = false, committee = [];
    try { quorum = (await contract.quorumVersion()) === 'JP-PRE-RETAIL-3'; } catch (error) {
      if (JP_SAVED_DEPLOYMENT) throw new Error('Kontrak tidak sesuai versi validasi akhir. Periksa deployment baru di Sepolia.');
    }
    if(!quorum)throw new Error('Kontrak ini masih memakai aturan lama. Gunakan deployment JejakPanganFinalValidation versi JP-PRE-RETAIL-3.');
    if (quorum) {
      committee = [...await contract.getValidators()].map(a=>ethers.getAddress(a));
      if(committee.length!==7 || new Set(committee.map(a=>a.toLowerCase())).size!==7)throw new Error('Komite kontrak tidak valid.');
    }
    this.quorum = quorum; this.committee = committee;
    if(quorum) Object.assign(JP_CONFIG.wallets, {Org1MSP:committee[0],Org2MSP:committee[2],Org3MSP:committee[4],Org4MSP:committee[5]});
    this.availableAccounts = accounts.map(account => ethers.getAddress(account));
    const preferred = this.account || this.preferred();
    const account = this.availableAccounts.find(a => a.toLowerCase() === preferred.toLowerCase()) || this.availableAccounts[0];
    const role = Number(await contract.roles(account));
    if (generation !== this.generation) return false;
    this.provider = provider; this.contract = contract; this.account = account; this.role = role;
    this.rememberAccount(account);
    this.bindWallet(wallet);
    return true;
  },
  async selectAccount(address) {
    if (this.pending) throw new Error('Tunggu transaksi selesai sebelum berganti aktor.');
    if (!this.wallet || !this.contract) throw new Error('Hubungkan MetaMask terlebih dahulu.');
    const account = ethers.getAddress(address.toLowerCase());
    const ticket = ++this.generation;
    const [accounts, chain] = await Promise.all([
      this.wallet.request({method: 'eth_accounts'}), this.wallet.request({method: 'eth_chainId'})
    ]);
    if (chain !== JP_CONFIG.chainId) throw new Error('Pilih jaringan Sepolia sebelum memilih aktor.');
    if (!accounts.some(item => item.toLowerCase() === account.toLowerCase())) {
      const error = new Error('Akun ini belum terhubung. Klik Hubungkan akun demo, lalu izinkan akun aktor yang diperlukan di MetaMask.');
      error.code = 'ACCOUNT_NOT_CONNECTED'; throw error;
    }
    const role = Number(await this.contract.roles(account));
    const configured = Object.entries(JP_CONFIG.wallets).find(([,a]) => a.toLowerCase() === account.toLowerCase());
    if (!role || (configured && role !== Number(configured[0][3]))) throw new Error('Role wallet di contract tidak sesuai aktor. Pemilihan dibatalkan.');
    if (ticket !== this.generation) throw new Error('Pilihan akun berubah. Pilih aktor kembali.');
    this.availableAccounts = accounts.map(item => ethers.getAddress(item));
    this.account = account; this.role = role; this.rememberAccount(account);
  },
  bindWallet(wallet) {
    if (this.bound === wallet) return;
    this.bound = wallet;
    const clear = () => {
      ++this.generation;
      this.account = ''; this.role = 0; this.availableAccounts = []; this.provider = null; this.contract = null; this.quorum=false; this.committee=[];
      window.dispatchEvent(new Event('jp:walletChanged'));
    };
    wallet.on?.('accountsChanged', accounts => {
      ++this.generation;
      this.availableAccounts = accounts.map(a => ethers.getAddress(a));
      if (!this.availableAccounts.some(a => a.toLowerCase() === this.account.toLowerCase())) { this.account = ''; this.role = 0; }
      window.dispatchEvent(new Event('jp:accountsChanged'));
    });
    wallet.on?.('chainChanged', clear);
    wallet.on?.('disconnect', clear);
  },
  async assertWallet() {
    if (!this.contract || !this.account) throw new Error('Hubungkan MetaMask terlebih dahulu.');
    const [accounts, chain] = await Promise.all([
      this.wallet.request({method: 'eth_accounts'}), this.wallet.request({method: 'eth_chainId'})
    ]);
    if (chain !== JP_CONFIG.chainId) throw new Error('Ganti jaringan MetaMask ke Sepolia.');
    if (!accounts.some(account => account.toLowerCase() === this.account.toLowerCase())) {
      throw new Error('Akun wallet berubah. Hubungkan ulang sebelum transaksi.');
    }
  },
  async snapshot() {
    if (!this.contract) return this.empty();
    await this.assertWallet();
    const generation = this.generation;
    const provider = this.provider, contract = this.contract;
    const latest = Number(BigInt(await this.wallet.request({method: 'eth_blockNumber'})));
    const at = {blockTag: latest};
    const count = Number(await contract.batchCount(at));
    const out = this.empty();
    const roleCache = new Map();
    const orgOf = async address => {
      const key = address.toLowerCase();
      if (!roleCache.has(key)) roleCache.set(key, Number(await contract.roles(address, at)));
      const r = roleCache.get(key);
      return r ? 'Org' + r + 'MSP' : address;
    };
    const keyToBatch = new Map();
    for (let i = 0; i < count; i++) {
      const id = await contract.batchIdAt(i, at);
      const [b, p] = await Promise.all([contract.getBatch(id, at), contract.getPendingTransfer(id, at)]);
      keyToBatch.set(ethers.keccak256(ethers.toUtf8Bytes(id)), id);
      out.batches.push({
        id: b.id, product: b.product, quantityKg: Number(b.quantityKg), origin: b.origin,
        harvestedAt: new Date(Number(b.harvestedAt) * 1000).toISOString(),
        harvestEvidenceHash: b.harvestEvidenceHash, custodian: await orgOf(b.custodian),
        custodianAddress: b.custodian, version: Number(b.version),
        pending: !p.active ? null : {
          id: p.proposalId.toString(), from: await orgOf(p.from), to: await orgOf(p.to),
          fromAddress: p.from, toAddress: p.to, condition: Number(p.condition) === 0 ? 'GOOD' : 'DAMAGED',
          quantityKg: Number(p.quantityKg), evidenceHash: p.evidenceHash,
          location: p.location, occurredAt: new Date(Number(p.occurredAt) * 1000).toISOString()
        }
      });
      const [review, votes, accepted, historyHash] = await Promise.all([
        contract.getFinalReview(id, at), contract.getFinalVotes(id, at),
        contract.getAcceptedTransfers(id, at), contract.getHistoryHash(id, at)
      ]);
      const current = out.batches[out.batches.length - 1];
      current.historyHash = historyHash;
      current.acceptedTransfers = [...accepted].map(t => ({proposalId:t.proposalId.toString(),from:t.from,to:t.to,
        quantityKg:Number(t.quantityKg),condition:Number(t.condition)===0?'GOOD':'DAMAGED',evidenceHash:t.evidenceHash,
        location:t.location,occurredAt:Number(t.occurredAt),acceptedAt:Number(t.acceptedAt)}));
      current.finalReview = {exists:review.exists,historyHash:review.historyHash,batchVersion:Number(review.batchVersion),
        proposalId:review.proposalId.toString(),inspectedAt:Number(review.inspectedAt),proposalId:review.proposalId.toString(),inspectedAt:Number(review.inspectedAt),approvals:Number(review.approvals),rejections:Number(review.rejections),decision:Number(review.decision),votes:[...votes].map(Number)};
    }
    out.quorum = this.quorum;
    out.committee = this.committee.slice();
    out.reviews = out.batches.filter(b=>b.finalReview.exists).map(b=>({id:b.id,batchId:b.id,...b.finalReview}));
    // Bounded log requests avoid RPC limits; errors never become invented history.
    const logs = [];
    for (let from = JP_CONFIG.deploymentBlock; from <= latest;) {
      let span = 2000;
      for (;;) {
        const end = Math.min(latest, from + span - 1);
        try {
          logs.push(...await provider.getLogs({address: JP_CONFIG.address.toLowerCase(), fromBlock: from, toBlock: end}));
          from = end + 1; break;
        } catch (error) {
          if (span <= 1) throw error;
          span = Math.max(1, Math.floor(span / 2));
        }
      }
    }
    logs.sort((a,b) => a.blockNumber - b.blockNumber || a.index - b.index);
    const versions = new Map(), blockTimes = new Map();
    const types = {BatchRegistered: 'REGISTERED', TransferProposed: 'PROPOSED', TransferAccepted: 'ACCEPTED', TransferDisputed: 'DISPUTED', TransferCancelled: 'CANCELLED', FinalReviewOpened:'FINAL_PENDING', FinalVoteCast:'VOTED', FinalBatchVerified:'VALIDATED', FinalBatchRejected:'REJECTED'};
    for (const log of logs) {
      const decoded = contract.interface.parseLog(log);
      if (!decoded || !types[decoded.name]) continue;
      const a = decoded.args, id = keyToBatch.get(a.batchKey);
      if (!id) continue;
      const version = Number(a.version ?? ((versions.get(id) || 0) + 1));
      versions.set(id, version);
      if (!blockTimes.has(log.blockNumber)) blockTimes.set(log.blockNumber, (await provider.getBlock(log.blockNumber)).timestamp);
      const timestamp = blockTimes.get(log.blockNumber);
      const actor = a.custodian || a.sender || a.recipient || a.validator;
      out.events.push({batchId: id, type: types[decoded.name], version,
        actor: await orgOf(actor), actorAddress: actor, txId: log.transactionHash,
        blockNumber: log.blockNumber, logIndex: log.index,
        submittedAt: new Date(Number(timestamp) * 1000).toISOString(),
        details: {historyHash: a.historyHash || '', evidenceHash: a.evidenceHash || '', location: a.location || '',
          reason: a.reason === undefined ? '' : typeof a.reason === 'string' ? a.reason : ['DAMAGED','QTY_MISMATCH','EVIDENCE_MISMATCH'][Number(a.reason)],
          proposalId: a.proposalId?.toString() || ''}
      });
    }
    if (generation !== this.generation) throw new Error('Wallet berubah saat memuat data. Klik Muat ulang.');
    out.readAtBlock = latest;
    return out;
  },
  async action(args) {
    if (this.pending) throw new Error('Masih ada transaksi yang menunggu penyelesaian.');
    await this.assertWallet();
    const generation = this.generation;
    const provider = this.provider, contract = this.contract, account = this.account;
    this.pending = true;
    let tx, receipt;
    const measurement = {chainId:11155111,contract:JP_CONFIG.address,action:args.action,batchId:args.id,wallet:account,status:'PREPARING',txHash:'',blockNumber:null,gasUsed:null,gasPriceWei:null,feeEth:null,evidenceHash:args.evidenceHash||'',historyHash:args.historyHash||'',evidenceFile:args.evidenceFile||'',approvalRequestedAt:null,submittedAt:null,receiptObservedAt:null,observedConfirmationMs:null,error:''};
    let submissionClock = null;
    const saveMeasurement = () => { if (typeof JPMetrics !== 'undefined') JPMetrics.add(measurement); };
    try {
      const signer = await provider.getSigner(account);
      const write = contract.connect(signer);
      const evidenceHash = () => {
        if(!ethers.isHexString(args.evidenceHash,32)) throw new Error('Hash bukti harus bytes32 dari berkas terenkripsi.');
        return args.evidenceHash;
      };
      const seconds = text => {
        const n = Date.parse(text);
        if (!Number.isFinite(n)) throw new Error('Waktu kejadian tidak valid.');
        return Math.floor(n / 1000);
      };
      const condition = value => {
        if (!['GOOD','DAMAGED'].includes(value)) throw new Error('Kondisi tidak valid.');
        return value === 'GOOD' ? 0 : 1;
      };
      let name, params;
      if (args.action === 'register') {
        name = 'registerBatch';
        params = [args.id, args.product, args.quantity, args.origin, seconds(args.harvestedAt), evidenceHash()];
      } else if (args.action === 'finalVote') {
        if(!this.quorum)throw new Error('QUORUM_CONTRACT_REQUIRED');
        name='voteFinalBatch';params=[args.id,args.approve,args.historyHash||ethers.ZeroHash,args.reason||''];
      } else {
        const [b, p] = await Promise.all([contract.getBatch(args.id), contract.getPendingTransfer(args.id)]);
        if (args.action === 'propose') {
          if (b.custodian.toLowerCase() !== account.toLowerCase()) throw new Error('CURRENT_CUSTODIAN_ONLY');
          const recipient = ethers.getAddress(args.recipient.toLowerCase());
          name = 'proposeTransfer';
          // Keep the version shown in the form; never silently override stale input.
          params = [args.id, recipient, args.version, condition(args.condition), evidenceHash(), args.location, seconds(args.occurredAt)];
        } else {
          if (!p.active) throw new Error('TRANSFER_NOT_PENDING');
          if (String(args.proposalId) !== p.proposalId.toString()) throw new Error('PROPOSAL_ID_MISMATCH');
          if (args.action === 'accept' || args.action === 'inspect') {
            name = args.action === 'inspect' ? 'inspectRetailDelivery' : 'acceptTransfer';
            params = [args.id, args.proposalId, args.evidenceHash, condition(args.condition), args.quantityKg];
          } else if (args.action === 'dispute') {
            name = 'disputeTransfer';
            const reason = ['DAMAGED','QTY_MISMATCH','EVIDENCE_MISMATCH'].indexOf(args.reason);
            if (reason < 0) throw new Error('INVALID_DISPUTE_REASON');
            params = [args.id, args.proposalId, reason];
          } else if (args.action === 'cancel') {
            name = 'cancelTransfer'; params = [args.id, args.proposalId];
          } else throw new Error('UNKNOWN_ACTION');
        }
      }
      // Preflight uses eth_call: rejects invalid operations before asking for gas.
      await write[name].staticCall(...params);
      await this.assertWallet();
      if (generation !== this.generation) throw new Error('Wallet berubah. Buka ulang formulir.');
      measurement.approvalRequestedAt = new Date().toISOString();
      this.status('Konfirmasi transaksi di MetaMask.');
      tx = await write[name](...params);
      measurement.txHash = tx.hash; measurement.status = 'SUBMITTED';
      measurement.submittedAt = new Date().toISOString(); submissionClock = performance.now();
      this.status('Transaksi terkirim; menunggu konfirmasi. Jangan kirim ulang.', tx.hash);
      try { receipt = await tx.wait(1, 180000); }
      catch (error) {
        if (error.code === 'TRANSACTION_REPLACED' && !error.cancelled && error.receipt?.status === 1) receipt = error.receipt;
        else if(error.receipt?.status === 0) receipt=error.receipt;
        else throw error;
      }
      if (!receipt || receipt.status !== 1) throw new Error('Transaksi gagal. Periksa status di explorer.');
      measurement.status = 'CONFIRMED'; measurement.txHash = receipt.hash;
      measurement.blockNumber = receipt.blockNumber; measurement.gasUsed = receipt.gasUsed?.toString() || null;
      measurement.gasPriceWei = receipt.gasPrice?.toString() || null;
      if (receipt.gasUsed !== undefined && receipt.gasPrice !== undefined) measurement.feeEth = ethers.formatEther(receipt.gasUsed * receipt.gasPrice);
      measurement.receiptObservedAt = new Date().toISOString();
      measurement.observedConfirmationMs = Math.round(performance.now() - submissionClock);
      saveMeasurement();
      this.status('Transaksi berhasil di blok ' + receipt.blockNumber + '.', receipt.hash);
      return {type: {register:'REGISTERED',propose:'PROPOSED',accept:'ACCEPTED',dispute:'DISPUTED',cancel:'CANCELLED',finalVote:'VOTED',inspect:'FINAL_PENDING',inspect:'FINAL_PENDING'}[args.action], batchId: args.id, txId: receipt.hash};
    } catch (error) {
      measurement.status = tx ? (receipt?.status === 0 ? 'FAILED' : 'STATUS_UNCERTAIN') : (error.code === 4001 || error.code === 'ACTION_REJECTED' ? 'WALLET_REJECTED' : 'PRECHECK_REJECTED');
      measurement.error = this.error(error);
      if(receipt){measurement.blockNumber=receipt.blockNumber;measurement.gasUsed=receipt.gasUsed?.toString()||null;measurement.gasPriceWei=receipt.gasPrice?.toString()||null;measurement.receiptObservedAt=new Date().toISOString();if(receipt.gasUsed!==undefined&&receipt.gasPrice!==undefined)measurement.feeEth=ethers.formatEther(receipt.gasUsed*receipt.gasPrice);if(submissionClock!==null)measurement.observedConfirmationMs=Math.round(performance.now()-submissionClock);}
      saveMeasurement();
      if (tx && !receipt) this.status('Status transaksi perlu diperiksa di explorer sebelum mencoba lagi.', tx.hash);
      throw error;
    } finally { this.pending = false; }
  },
  error(error) {
    if (error.code === 4001 || error.code === 'ACTION_REJECTED') return 'Permintaan dibatalkan di MetaMask.';
    if (error.code === 'INSUFFICIENT_FUNDS') return 'Saldo SepoliaETH akun ini belum cukup untuk gas.';
    const text = error.reason || error.info?.error?.message || error.shortMessage || error.message || String(error);
    return text;
  }
};
window.JP = JP;
