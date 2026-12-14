'use strict';
// Organization review quorum. Ethereum consensus is unchanged (Sepolia PoS).
const JPQuorum = {
  labels:['Koperasi A','Koperasi B','Logistik A','Logistik B','Distributor','Peritel','Auditor'],
  decisions:['Menunggu validasi akhir','Terverifikasi komite','Validasi akhir ditolak','Pemeriksaan dibatalkan'],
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
        if(e.target.matches('input[type=file]')){
          form.querySelector('[data-file-passwords]').innerHTML=[...e.target.files].map((f,i)=>`<div class="field"><label>Kata sandi khusus ${esc(f.name)}</label><input type="password" data-file-index="${i}" autocomplete="off" placeholder="Kosongkan jika sama dengan kata sandi umum"></div>`).join('');
        }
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
      if(await contract.quorumVersion()!=='JP-PRE-RETAIL-3')throw new Error('Versi kontrak tidak sesuai aturan sebelum penerimaan Peritel. Deploy JejakPanganFinalValidation dan gunakan alamat barunya.');
      const committee=[...await contract.getValidators()];
      if(committee.length!==7||committee.some(a=>a===ethers.ZeroAddress)||new Set(committee.map(a=>a.toLowerCase())).size!==7)throw new Error('Komite tidak valid.');
      if(Number(await contract.APPROVAL_THRESHOLD())!==5||Number(await contract.REJECTION_THRESHOLD())!==3)throw new Error('Threshold kontrak bukan 5 setuju / 3 tolak.');
      const roles=await Promise.all(committee.map(a=>contract.roles(a)));
      if(roles.map(Number).join(',')!=='1,1,2,2,3,4,5')throw new Error('Pemetaan role komite tidak sesuai.');
      if(JP.generation!==ticket||await wallet.request({method:'eth_chainId'})!=='0xaa36a7')throw new Error('Wallet atau jaringan berubah saat pemeriksaan. Ulangi konfigurasi.');
      localStorage.setItem('jp:pre-retail-deployment:v3',JSON.stringify({address,block}));
      feedback.textContent='Deployment sesuai. Memuat ulang aplikasi…';location.reload();
    }catch(error){feedback.textContent='Belum disimpan: '+JP.error(error);showToast(JP.error(error),true);}
    finally{isSelectingActor=false;button.disabled=false;updateWalletUI();}
  },
  render(){
    if(!this.initialized)this.init();
    const ready=JP.quorum&&hasSnapshot&&state.quorum;
    const disabled=isBusy||JP.pending||isSelectingActor||isLoading;
    $('#quorumConnection').textContent=ready?'Logistik dan Distributor menerima tanpa voting. Setelah Peritel memeriksa kedatangan, komite menilai seluruh riwayat. Lima setuju membuka penerimaan final; tiga tolak memblokirnya.':JP.quorum?'Menunggu pembacaan data kontrak validasi akhir…':'Deploy kontrak JejakPanganFinalValidation, lalu isi alamat dan blok pada konfigurasi di bawah. Kontrak lama tidak mendukung aturan baru ini.';
    $('#quorumConnection').classList.toggle('ready',!!ready);
    const permitted=new Set(JP.availableAccounts.map(a=>a.toLowerCase()));
    $('#committeeActors').innerHTML=this.labels.map((label,i)=>{
      const address=JP.committee[i]||'',active=!!address&&address.toLowerCase()===JP.account.toLowerCase();
      return `<button class="committee-actor ${active?'active':''}" data-committee-index="${i}" ${!address||disabled?'disabled':''} aria-pressed="${active}"><span class="seat-number">${String(i+1).padStart(2,'0')}</span><strong>${esc(label)}</strong><code>${address?esc(address.slice(0,8)+'…'+address.slice(-4)):'Menunggu deployment'}</code><small>${active?'● Aktif':address?(permitted.has(address.toLowerCase())?'Terhubung':'Hubungkan akun'):'Belum dikonfigurasi'}</small></button>`;
    }).join('');
    const filter=$('#reviewFilter').value;
    const reviews=(ready?state.reviews:[]).filter(r=>filter==='all'||String(r.decision)===filter).slice().reverse();
    const member=JP.committee.findIndex(a=>a.toLowerCase()===JP.account.toLowerCase());
    $('#reviewCards').innerHTML=reviews.map(r=>{
      const b=getBatch(r.batchId),canVote=r.decision===0&&member>=0&&!r.votes[member];
      const evidence=this.evidenceFor(b);
      return `<article class="panel review-card"><header><div><span class="eyebrow">VALIDASI AKHIR</span><h2>${esc(b.id)} <small>· ${esc(b.product)}</small></h2></div><span class="review-badge decision-${r.decision}">${esc(this.decisions[r.decision])}</span></header><div class="review-facts"><div><small>Pemegang saat ini</small><strong>${esc(this.labelOf(b.custodianAddress))}</strong></div><div><small>Jumlah</small><strong>${fmt(b.quantityKg)} kg</strong></div><div><small>Serah terima diterima</small><strong>${b.acceptedTransfers.length}/3 tahap</strong></div></div><div class="review-proof"><small>Digest pemeriksaan akhir</small><code>${esc(r.historyHash)}</code></div><div class="final-history"><details><summary>Periksa riwayat dan hash empat bukti</summary>${this.reviewTrail(b).map(t=>`<p><strong>${esc(this.labelOf(t.from))} → ${esc(this.labelOf(t.to))}</strong><br>${fmt(t.quantityKg)} kg · ${esc(t.condition)} · ${esc(t.location)}</p>`).join('')}${evidence.map(e=>`<p><strong>${esc(e.label)}</strong><br><code>${esc(e.hash)}</code></p>`).join('')}<button class="btn btn-ghost" data-open-trace="${esc(b.id)}">Lihat riwayat batch</button></details></div><div class="review-votes"><div class="vote-summary"><span>${r.approvals}/5 setuju</span><span>${r.rejections}/3 tolak</span></div><div class="vote-track"><span style="width:${r.approvals/7*100}%"></span><i style="width:${r.rejections/7*100}%"></i></div><div class="vote-seats">${this.labels.map((label,i)=>`<div class="vote-seat vote-${r.votes[i]}"><strong>${esc(label)}</strong><small>${['Menunggu','Setuju','Tolak'][r.votes[i]]}</small></div>`).join('')}</div></div>${canVote?`<div data-review-form="${esc(b.id)}" class="review-form"><p>Suara dari <strong>${esc(this.labels[member])}</strong>. Pilih paket panen dan tiga paket pengajuan yang digunakan sepanjang distribusi. Berkas tetap diproses di browser.</p><div class="form-grid"><div class="field full"><label for="review-file-${esc(b.id)}">Paket bukti .jpb (pilih semua bukti batch)</label><input id="review-file-${esc(b.id)}" data-proof-file type="file" accept=".jpb" multiple></div><div class="field full"><label for="review-password-${esc(b.id)}">Kata sandi umum berkas</label><input id="review-password-${esc(b.id)}" data-proof-password type="password" autocomplete="off" minlength="12"><p class="hint">Jika tiap paket berbeda, isi kata sandi khusus pada baris berkas.</p></div></div><div data-file-passwords class="form-grid"></div><button type="button" class="btn btn-ghost" data-verify-review="${esc(b.id)}" ${disabled?'disabled':''}>Periksa riwayat & semua bukti</button><p data-proof-status role="status">Riwayat dan paket belum diperiksa untuk akun ini.</p><label class="review-inspection"><input data-inspected type="checkbox"> Saya sudah memeriksa seluruh riwayat dan dokumen batch.</label><div class="field"><label for="review-reason-${esc(b.id)}">Catatan / alasan penolakan (publik, maksimal 160 byte)</label><input id="review-reason-${esc(b.id)}" data-reason maxlength="160" placeholder="Wajib diisi jika menolak"></div><div class="review-actions"><button class="btn btn-danger" data-vote-review="${esc(b.id)}" data-approve="no" ${disabled?'disabled':''}>Tolak validasi akhir</button><button class="btn btn-green" data-vote-review="${esc(b.id)}" data-approve="yes" ${disabled?'disabled':''}>Setuju dari ${esc(this.labels[member])}</button></div></div>`:`<div class="review-footnote">${r.decision===0?(member<0?'Pilih akun anggota komite yang terhubung.':'Akun ini sudah memberikan suara akhir.'):r.decision===1?(b.pending?'Lima persetujuan tercapai. Peritel dapat menerima final melalui Serah terima.':'Penerimaan final selesai. Pemegang resmi sudah Peritel.'):'Penerimaan final diblokir atau pengajuan dibatalkan. Riwayat tetap tersimpan; pemegang resmi masih Distributor sampai penerimaan final.'}</div>`}</article>`;
    }).join('')||`<div class="panel empty-area"><h4>${ready?'Belum ada batch pada filter ini':'Kontrak validasi akhir belum aktif'}</h4><p>${ready?'Voting muncul setelah Peritel mencatat pemeriksaan kedatangan. Penerimaan final menunggu lima persetujuan.':'Masukkan deployment kontrak baru pada konfigurasi. Wallet lama bisa digunakan kembali.'}</p></div>`;
    const link=$('#networkContractLink');link.textContent=JP_CONFIG.address||'Belum dikonfigurasi';link.href=JP_CONFIG.address?'https://sepolia.etherscan.io/address/'+JP_CONFIG.address:'#';
    $('#networkDeployment').textContent=JP.quorum?'Validasi akhir 5/7 sebelum Peritel menerima final. Blok awal: '+JP_CONFIG.deploymentBlock+'.':'Menunggu deployment JejakPanganFinalValidation.';
  },
  labelOf(address){const i=JP.committee.findIndex(a=>a.toLowerCase()===address.toLowerCase());return i>=0?this.labels[i]:address;},
  reviewTrail(b){
    const trail=b.acceptedTransfers.slice(0,2);
    const p=b.pending;
    if(p&&String(p.id)===String(b.finalReview.proposalId))trail.push({proposalId:p.id,from:p.fromAddress,to:p.toAddress,quantityKg:p.quantityKg,condition:p.condition,evidenceHash:p.evidenceHash,location:p.location,occurredAt:Math.floor(Date.parse(p.occurredAt)/1000),acceptedAt:b.finalReview.inspectedAt});
    else if(b.acceptedTransfers[2])trail.push({...b.acceptedTransfers[2],acceptedAt:b.finalReview.inspectedAt});
    return trail;
  },
  evidenceFor(b){return [{label:'Bukti panen',hash:b.harvestEvidenceHash,purpose:'register'},...this.reviewTrail(b).map((t,i)=>({label:'Bukti pengajuan tahap '+(i+1),hash:t.evidenceHash,purpose:'propose'}))];},
  validateHistory(b){
    if(!b.finalReview?.exists||!b.pending||b.pending.to!=='Org4MSP'||b.acceptedTransfers.length!==2||String(b.pending.id)!==String(b.finalReview.proposalId))throw new Error('Batch belum siap untuk validasi akhir.');
    const coder=ethers.AbiCoder.defaultAbiCoder(),trail=this.reviewTrail(b);
    let hash=ethers.keccak256(coder.encode(['bytes32','string','uint256','string','uint256','bytes32','address'],[ethers.keccak256(ethers.toUtf8Bytes(b.id)),b.product,b.quantityKg,b.origin,Math.floor(Date.parse(b.harvestedAt)/1000),b.harvestEvidenceHash,trail[0].from]));
    for(let i=0;i<trail.length;i++){
      const t=trail[i];if(t.quantityKg!==b.quantityKg||(i&&t.from.toLowerCase()!==trail[i-1].to.toLowerCase()))throw new Error('Urutan atau jumlah pada riwayat tidak cocok.');
      hash=ethers.keccak256(coder.encode(['bytes32','uint256','address','address','uint256','uint8','bytes32','string','uint256','uint256'],[hash,t.proposalId,t.from,t.to,t.quantityKg,t.condition==='GOOD'?0:1,t.evidenceHash,t.location,t.occurredAt,t.acceptedAt]));
    }
    if(trail[2].from.toLowerCase()!==b.custodianAddress.toLowerCase()||hash.toLowerCase()!==b.finalReview.historyHash.toLowerCase()||b.version!==b.finalReview.batchVersion)throw new Error('Digest riwayat atau versi batch tidak cocok.');
    return hash;
  },
  async verify(id){
    if(isBusy||isSelectingActor||isLoading||JP.pending)return;
    const b=getBatch(id),form=document.querySelector('[data-review-form="'+id+'"]');if(!b||!form)return;
    const status=form.querySelector('[data-proof-status]'),button=form.querySelector('[data-verify-review]');
    const account=JP.account,ticket=JP.generation,files=[...form.querySelector('[data-proof-file]').files];
    const passwords=files.map((_,i)=>form.querySelector('[data-file-index="'+i+'"]').value||form.querySelector('[data-proof-password]').value);
    this.verified.delete(this.proofKey(id));form.querySelector('[data-inspected]').checked=false;button.disabled=true;
    try{
      const historyHash=this.validateHistory(b),expected=this.evidenceFor(b),seen=new Set(),decoded=[];
      if(!files.length||files.length>4)throw new Error('Pilih paket panen dan paket pengajuan, maksimal empat berkas.');
      for(let i=0;i<files.length;i++){
        const file=files[i];if(file.size>JPEvidence.maxPackageBytes)throw new Error('Berkas maksimal 10 MB.');
        const hash=(await JPEvidence.digest(await file.arrayBuffer())).toLowerCase(),matches=expected.filter(e=>e.hash.toLowerCase()===hash);
        if(!matches.length||seen.has(hash))throw new Error('Paket tidak cocok dengan hash riwayat atau dipilih dua kali.');
        const proof=await JPEvidence.decrypt(file,passwords[i]);
        if(proof.batchId!==id||matches.some(e=>e.purpose!==proof.purpose))throw new Error('ID batch atau tujuan paket tidak cocok.');
        seen.add(hash);decoded.push(proof);
      }
      if(expected.some(e=>!seen.has(e.hash.toLowerCase())))throw new Error('Bukti belum lengkap. Sertakan paket panen dan ketiga pengajuan transfer.');
      const nowFiles=[...form.querySelector('[data-proof-file]').files];
      if(ticket!==JP.generation||account!==JP.account||!form.isConnected||nowFiles.length!==files.length||files.some((f,i)=>f!==nowFiles[i]||passwords[i]!== (form.querySelector('[data-file-index="'+i+'"]').value||form.querySelector('[data-proof-password]').value)))throw new Error('Akun, berkas, atau kata sandi berubah. Ulangi pemeriksaan.');
      this.verified.set(this.proofKey(id),historyHash);
      const host=form.querySelector('[data-proof-status]');host.replaceChildren(document.createTextNode('Riwayat dan semua hash cocok. Buka dokumen di bawah, periksa, lalu centang konfirmasi.'));
      decoded.forEach(proof=>{const button=document.createElement('button');button.type='button';button.className='btn btn-ghost proof-download';button.textContent='Unduh '+proof.name;button.onclick=()=>JPEvidence.download(proof.bytes,proof.name);host.append(button);});
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  },
  async vote(id,approve){
    if(isBusy||isSelectingActor||isLoading||JP.pending)return;
    const b=getBatch(id),form=document.querySelector('[data-review-form="'+id+'"]');if(!b||!form)return;
    const hash=this.verified.get(this.proofKey(id)),reason=form.querySelector('[data-reason]').value.trim();
    if(approve&&(!hash||hash.toLowerCase()!==b.finalReview.historyHash.toLowerCase()||!form.querySelector('[data-inspected]').checked)){showToast('Periksa seluruh riwayat dan bukti, lalu centang pemeriksaan.',true);return;}
    if(new TextEncoder().encode(reason).length>160||(!approve&&new TextEncoder().encode(reason).length<3)){showToast('Alasan penolakan minimal 3 byte dan maksimal 160 byte.',true);return;}
    isBusy=true;updateWalletUI();form.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{await applyAction({action:'finalVote',id,approve,historyHash:approve?hash:ethers.ZeroHash,reason});showToast('Suara validasi akhir berhasil dicatat di Sepolia.');}
    catch(error){showToast(JP.error(error),true);}
    finally{isBusy=false;updateWalletUI();this.render();}
  }
};
