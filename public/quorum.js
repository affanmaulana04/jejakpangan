'use strict';
// Organization review quorum. Ethereum consensus is unchanged (Sepolia PoS).
const JPQuorum = {
  labels:['Koperasi A','Koperasi B','Logistik A','Logistik B','Distributor','Peritel','Auditor'],
  decisions:['Menunggu suara','Disetujui komite','Ditolak komite','Dibatalkan pengirim','Sudah diterima','Disengketakan'],
  verified:new Map(), initialized:false,
  init(){
    this.initialized=true;
    const defaults=[JP_CONFIG.wallets.Org1MSP,'',JP_CONFIG.wallets.Org2MSP,'',JP_CONFIG.wallets.Org3MSP,JP_CONFIG.wallets.Org4MSP,''];
    let draft;try{draft=JSON.parse(localStorage.getItem('jp:committee-draft')||'null');}catch{}
    if(!Array.isArray(draft)||draft.length!==7)draft=defaults;
    $('#committeeInputs').innerHTML=this.labels.map((label,i)=>`<div class="field"><label for="committee-${i}">${esc(label)}</label><input id="committee-${i}" name="member${i}" value="${esc(draft[i]||'')}" placeholder="Alamat publik 0x…" pattern="0x[0-9a-fA-F]{40}" required autocomplete="off"></div>`).join('');
    $('#committeeSetup').addEventListener('submit',e=>{
      e.preventDefault();
      try{
        const committee=this.labels.map((_,i)=>ethers.getAddress($('#committee-'+i).value.trim().toLowerCase()));
        if(committee.some(a=>a===ethers.ZeroAddress)||new Set(committee.map(a=>a.toLowerCase())).size!==7)throw new Error('Gunakan tujuh alamat berbeda, bukan alamat nol.');
        $('#constructorArgs').value=JSON.stringify(committee);
        safeWrite('jp:committee-draft',JSON.stringify(committee));
        showToast('Argumen constructor siap. Setiap alamat mewakili satu kursi pemeriksa.');
      }catch(error){showToast(error.message,true);}
    });
    if(JP_SAVED_DEPLOYMENT){$('#quorumAddress').value=JP_SAVED_DEPLOYMENT.address;$('#quorumBlock').value=JP_SAVED_DEPLOYMENT.block;}
    $('#quorumDeploymentForm').addEventListener('submit',e=>{e.preventDefault();this.configure();});
    $('#reviewFilter').addEventListener('change',()=>this.render());
    $('#committeeActors').addEventListener('click',e=>{
      const button=e.target.closest('[data-committee-index]');
      if(button&&!button.disabled){const i=Number(button.dataset.committeeIndex);selectActor('',JP.committee[i],this.labels[i]);}
    });
    $('#reviewCards').addEventListener('click',e=>{
      const verify=e.target.closest('[data-verify-review]');
      if(verify)this.verify(verify.dataset.verifyReview);
      const vote=e.target.closest('[data-vote-review]');
      if(vote)this.vote(vote.dataset.voteReview,vote.dataset.approve==='yes');
    });
    $('#reviewCards').addEventListener('change',e=>{
      const form=e.target.closest('[data-review-form]');
      if(form&&e.target.matches('input[type=file],input[type=password]')){
        this.verified.delete(this.proofKey(form.dataset.reviewForm));
        form.querySelector('[data-inspected]').checked=false;
        form.querySelector('[data-proof-status]').textContent='Bukti berubah. Periksa kembali.';
      }
    });
  },
  proofKey(id){return JP.account.toLowerCase()+':'+id;},
  async configure(){
    if(isBusy||isLoading||isSelectingActor||JP.pending)return;
    isSelectingActor=true;updateWalletUI();
    const feedback=$('#deploymentFeedback'),button=$('#quorumDeploymentForm button');button.disabled=true;
    feedback.textContent='Memeriksa deployment Sepolia…';
    const ticket=JP.generation;
    try{
      const wallet=window.ethereum?.providers?.find(p=>p.isMetaMask)||window.ethereum;
      if(!wallet)throw new Error('Buka melalui browser yang memiliki MetaMask.');
      if(await wallet.request({method:'eth_chainId'})!=='0xaa36a7')throw new Error('Pilih Sepolia di MetaMask terlebih dahulu.');
      const address=ethers.getAddress($('#quorumAddress').value.trim().toLowerCase());
      const block=Number($('#quorumBlock').value);
      if(!Number.isSafeInteger(block)||block<1)throw new Error('Nomor blok deployment tidak valid.');
      const provider=new ethers.BrowserProvider(wallet);
      if(block>await provider.getBlockNumber())throw new Error('Nomor blok lebih tinggi dari blok jaringan saat ini.');
      const [code,previousCode]=await Promise.all([provider.getCode(address,block),provider.getCode(address,block-1)]);
      if(code==='0x'||previousCode!=='0x')throw new Error('Blok tersebut bukan blok pertama munculnya kontrak. Gunakan nomor blok dari receipt deployment.');
      const response=await fetch('quorum-abi.json',{cache:'no-store'});if(!response.ok)throw new Error('ABI quorum tidak tersedia.');
      const contract=new ethers.Contract(address,await response.json(),provider);
      if(await contract.quorumVersion()!=='JP-QUORUM-1')throw new Error('Versi kontrak tidak sesuai.');
      const committee=[...await contract.getValidators()];
      if(committee.length!==7||committee.some(a=>a===ethers.ZeroAddress)||new Set(committee.map(a=>a.toLowerCase())).size!==7)throw new Error('Komite tidak valid.');
      if(Number(await contract.APPROVAL_THRESHOLD())!==5||Number(await contract.REJECTION_THRESHOLD())!==3)throw new Error('Threshold kontrak bukan 5 setuju / 3 tolak.');
      const roles=await Promise.all(committee.map(a=>contract.roles(a)));
      if(roles.map(Number).join(',')!=='1,1,2,2,3,4,5')throw new Error('Pemetaan role komite tidak sesuai.');
      if(JP.generation!==ticket||await wallet.request({method:'eth_chainId'})!=='0xaa36a7')throw new Error('Wallet atau jaringan berubah saat pemeriksaan. Ulangi konfigurasi.');
      localStorage.setItem('jp:quorum-deployment',JSON.stringify({address,block}));
      feedback.textContent='Deployment sesuai. Memuat ulang aplikasi…';location.reload();
    }catch(error){feedback.textContent='Belum disimpan: '+JP.error(error);showToast(JP.error(error),true);}
    finally{isSelectingActor=false;button.disabled=false;updateWalletUI();}
  },
  render(){
    if(!this.initialized)this.init();
    const ready=JP.quorum&&hasSnapshot&&state.quorum;
    const disabled=isBusy||JP.pending||isSelectingActor||isLoading;
    $('#quorumConnection').textContent=ready?'Komite dibaca dari kontrak Sepolia. Lima persetujuan membuka penerimaan; tiga penolakan menutup pengajuan.':JP.quorum?'Kontrak quorum terhubung. Tunggu pemuatan data atau klik Muat ulang.':'Kontrak quorum belum aktif. Deployment lama tetap dapat digunakan, tetapi belum memiliki pemungutan suara. Buka konfigurasi di bawah untuk menyiapkan tujuh alamat dan memasukkan kontrak baru.';
    $('#quorumConnection').classList.toggle('ready',!!ready);
    const permitted=new Set(JP.availableAccounts.map(a=>a.toLowerCase()));
    $('#committeeActors').innerHTML=this.labels.map((label,i)=>{
      const address=JP.committee[i]||'',active=!!address&&address.toLowerCase()===JP.account.toLowerCase();
      return `<button class="committee-actor ${active?'active':''}" data-committee-index="${i}" ${!address||disabled?'disabled':''} aria-pressed="${active}"><span class="seat-number">${String(i+1).padStart(2,'0')}</span><strong>${esc(label)}</strong><code>${address?esc(address.slice(0,8)+'…'+address.slice(-4)):'Isi setelah deploy'}</code><small>${active?'● Aktif':address?(permitted.has(address.toLowerCase())?'Terhubung':'Hubungkan akun'):'Belum dikonfigurasi'}</small></button>`;
    }).join('');
    const filter=$('#reviewFilter').value;
    const reviews=(ready?state.reviews:[]).filter(r=>filter==='all'||String(r.decision)===filter).slice().reverse();
    const member=JP.committee.findIndex(a=>a.toLowerCase()===JP.account.toLowerCase());
    $('#reviewCards').innerHTML=reviews.map(r=>{
      const canVote=r.decision===0&&member>=0&&!r.votes[member];
      const status=this.decisions[r.decision]||'Tidak dikenal';
      const batch=getBatch(r.batchId);
      return `<article class="panel review-card"><header><div><span class="eyebrow">PENGAJUAN #${esc(r.id)}</span><h2>${esc(r.batchId)} <small>· ${esc(batch?.product||'Batch pangan')}</small></h2></div><span class="review-badge decision-${r.decision}">${esc(status)}</span></header><div class="review-facts"><div><small>Pengirim → penerima</small><strong>${esc(this.labelOf(r.from))} → ${esc(this.labelOf(r.to))}</strong></div><div><small>Barang & kondisi</small><strong>${fmt(r.quantityKg)} kg · ${esc(r.condition)}</strong></div><div><small>Lokasi</small><strong>${esc(r.location)}</strong></div></div><div class="review-proof"><small>SHA-256 bukti pengajuan</small><code>${esc(r.evidenceHash)}</code></div><div class="review-votes"><div class="vote-summary"><span>${r.approvals}/5 setuju</span><span>${r.rejections}/3 tolak</span></div><div class="vote-track"><span style="width:${r.approvals/7*100}%"></span><i style="width:${r.rejections/7*100}%"></i></div><div class="vote-seats">${this.labels.map((label,i)=>`<div class="vote-seat vote-${r.votes[i]}"><strong>${esc(label)}</strong><small>${['Menunggu','Setuju','Tolak'][r.votes[i]]}</small></div>`).join('')}</div></div>${canVote?`<div data-review-form="${esc(r.id)}" class="review-form"><p>Suara dari <strong>${esc(this.labels[member])}</strong>. Periksa paket bukti dan data pengajuan sebelum menyetujui.</p><div class="form-grid"><div class="field"><label for="review-file-${r.id}">Paket .jpb dari pengirim</label><input id="review-file-${r.id}" data-proof-file type="file" accept=".jpb"></div><div class="field"><label for="review-password-${r.id}">Kata sandi berkas</label><input id="review-password-${r.id}" data-proof-password type="password" autocomplete="off" minlength="12"></div></div><button type="button" class="btn btn-ghost" data-verify-review="${r.id}" ${disabled?'disabled':''}>Cocokkan hash & periksa dokumen</button><p data-proof-status role="status">Bukti belum diperiksa untuk akun ini.</p><label class="review-inspection"><input data-inspected type="checkbox"> Saya telah memeriksa dokumen dan data pengajuan.</label><div class="field"><label for="review-reason-${r.id}">Catatan / alasan penolakan (publik, maksimal 160 byte)</label><input id="review-reason-${r.id}" data-reason maxlength="160" placeholder="Alasan wajib diisi jika menolak"></div><div class="review-actions"><button class="btn btn-danger" data-vote-review="${r.id}" data-approve="no" ${disabled?'disabled':''}>Tolak pengajuan</button><button class="btn btn-green" data-vote-review="${r.id}" data-approve="yes" ${disabled?'disabled':''}>Setuju dari ${esc(this.labels[member])}</button></div></div>`:`<div class="review-footnote">${r.decision===0?(member<0?'Pilih akun pemeriksa yang sudah terhubung untuk memberi suara.':'Akun ini sudah memberikan suara.'):r.decision===1?'Quorum tercapai. Penerima yang dituju dapat memeriksa barang dan mengonfirmasi di Serah terima.':'Pemungutan suara pengajuan ini sudah ditutup. Riwayat suara tetap tersimpan.'}</div>`}</article>`;
    }).join('')||`<div class="panel empty-area"><h4>${ready?'Belum ada pengajuan pada filter ini':'Pemungutan suara menunggu kontrak baru'}</h4><p>${ready?'Pemegang batch membuat proposal di Serah terima terlebih dahulu.':'Tiga alamat tambahan dapat diisi nanti. Jangan menganggap kontrak lama sudah menerapkan quorum.'}</p></div>`;
    const link=$('#networkContractLink');link.textContent=JP_CONFIG.address;link.href='https://sepolia.etherscan.io/address/'+JP_CONFIG.address;
    $('#networkDeployment').textContent='Mode: '+(JP.quorum?'quorum organisasi 5 dari 7':'deployment lama, quorum belum aktif')+'. Blok awal: '+JP_CONFIG.deploymentBlock+'.';
  },
  labelOf(address){const i=JP.committee.findIndex(a=>a.toLowerCase()===address.toLowerCase());return i>=0?this.labels[i]:address;},
  async verify(id){
    if(isBusy||isSelectingActor||isLoading||JP.pending)return;
    const r=state.reviews?.find(r=>r.id===id),form=document.querySelector('[data-review-form="'+id+'"]');if(!r||!form)return;
    const status=form.querySelector('[data-proof-status]'),button=form.querySelector('[data-verify-review]');
    const account=JP.account,ticket=JP.generation,file=form.querySelector('[data-proof-file]').files[0],password=form.querySelector('[data-proof-password]').value;
    this.verified.delete(this.proofKey(id));form.querySelector('[data-inspected]').checked=false;button.disabled=true;
    try{
      if(!file||file.size>JPEvidence.maxPackageBytes)throw new Error('Pilih paket .jpb maksimal 10 MB.');
      const hash=await JPEvidence.digest(await file.arrayBuffer());
      if(hash.toLowerCase()!==r.evidenceHash.toLowerCase())throw new Error('Hash berkas tidak cocok dengan pengajuan.');
      const proof=await JPEvidence.decrypt(file,password);
      if(proof.batchId!==r.batchId||proof.purpose!=='propose')throw new Error('Dokumen bukan bukti pengajuan untuk batch ini.');
      if(ticket!==JP.generation||account!==JP.account||!form.isConnected||file!==form.querySelector('[data-proof-file]').files[0]||password!==form.querySelector('[data-proof-password]').value)throw new Error('Akun atau berkas berubah. Periksa kembali.');
      this.verified.set(this.proofKey(id),hash);
      JPEvidence.download(proof.bytes,proof.name);
      status.textContent='Hash cocok. Dokumen '+proof.name+' diunduh untuk diperiksa. Centang pemeriksaan setelah selesai.';
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  },
  async vote(id,approve){
    if(isBusy||isSelectingActor||isLoading||JP.pending)return;
    const r=state.reviews?.find(r=>r.id===id),form=document.querySelector('[data-review-form="'+id+'"]');if(!r||!form)return;
    const hash=this.verified.get(this.proofKey(id)),reason=form.querySelector('[data-reason]').value.trim();
    if(approve&&(!hash||hash.toLowerCase()!==r.evidenceHash.toLowerCase()||!form.querySelector('[data-inspected]').checked)){showToast('Cocokkan bukti dan centang pemeriksaan sebelum menyetujui.',true);return;}
    if(new TextEncoder().encode(reason).length>160||(!approve&&new TextEncoder().encode(reason).length<3)){showToast('Alasan penolakan minimal 3 byte; catatan maksimal 160 byte.',true);return;}
    isBusy=true;updateWalletUI();form.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{await applyAction({action:'vote',id:r.batchId,proposalId:r.id,approve,evidenceHash:approve?hash:ethers.ZeroHash,reason});showToast('Suara berhasil dicatat di Sepolia.');}
    catch(error){showToast(JP.error(error),true);}
    finally{isBusy=false;updateWalletUI();this.render();}
  }
};
