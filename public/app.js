// JejakPangan: wallet signing and Sepolia contract state.
'use strict';
const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
const icon = (name, className = '') => `<svg class="ico ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const esc = (s = '') => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ORGS = {
  Org1MSP:{name:'Koperasi Sejahtera',short:'Koperasi',role:'KOPERASI',icon:'leaf'},
  Org2MSP:{name:'Nusantara Logistik',short:'Logistik',role:'LOGISTIK',icon:'truck'},
  Org3MSP:{name:'Prima Distributor',short:'Distributor',role:'DISTRIBUTOR',icon:'package'},
  Org4MSP:{name:'Ritel Mart',short:'Peritel',role:'PERITEL',icon:'check'},
  Org5MSP:{name:'Auditor Independen',short:'Auditor',role:'AUDITOR',icon:'shield'},
};
const NEXT = {Org1MSP:'Org2MSP',Org2MSP:'Org3MSP',Org3MSP:'Org4MSP'};
const EVENT_NAME = {REGISTERED:'Registrasi batch',PROPOSED:'Pengajuan serah-terima',ACCEPTED:'Serah-terima diterima',DISPUTED:'Sengketa barang',CANCELLED:'Pengajuan dibatalkan',FINAL_PENDING:'Menunggu validasi akhir',VOTED:'Suara validasi akhir',VALIDATED:'Terverifikasi komite',REJECTED:'Validasi akhir ditolak'};
const EVENT_ICON = {REGISTERED:'leaf',PROPOSED:'truck',ACCEPTED:'check',DISPUTED:'alert',CANCELLED:'x'};
let state = JP.empty();
let org = 'Org1MSP';
let page = 'dashboard';
let batchFilter = 'ALL';
let traceSelected = '';
let isBusy = false;
let isSelectingActor = false;
let isLoading = false;
let hasSnapshot = false;
function safeRead(k) {try{return localStorage.getItem(k);}catch{return null;}}
function safeWrite(k,v) {try{localStorage.setItem(k,v);}catch{}}
function orgShort(id) {return ORGS[id]?.short || id;}
function orgName(id) {return ORGS[id]?.name || id;}
function dateLabel(s) {try{return new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(s));}catch{return '-';}}
function timeAgo(s) {const ms = Date.now()-new Date(s).getTime();if(!Number.isFinite(ms))return '-';if(ms<60e3)return 'baru saja';if(ms<3600e3)return `${Math.floor(ms/60e3)} mnt`;if(ms<86400e3)return `${Math.floor(ms/3600e3)} jam`;return dateLabel(s);}
function roleName(id) {return ORGS[id]?.role || id;}
function getBatch(id) {return state.batches.find(b=>b.id===id);}
function getEvents(id) {return state.events.filter(e=>!id||e.batchId===id).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)||b.version-a.version);}
function statusFor(b) {
  if(b.pending){
    if(b.pending.to==='Org4MSP'&&b.finalReview?.exists){
      if(b.finalReview.decision===1)return {name:'Siap diterima final',cls:'badge-green'};
      if(b.finalReview.decision===2)return {name:'Penerimaan final diblokir',cls:'badge-red'};
      return {name:'Menunggu validasi akhir',cls:'badge-amber'};
    }
    return {name:b.pending.to==='Org4MSP'?'Menunggu inspeksi Peritel':'Menunggu penerimaan',cls:'badge-amber'};
  }
  if(b.custodian==='Org4MSP'){
    if(b.finalReview?.decision===1)return {name:'Diterima final · terverifikasi',cls:'badge-green'};
    if(b.finalReview?.decision===2)return {name:'Validasi akhir ditolak',cls:'badge-red'};
    return {name:'Diterima Peritel',cls:'badge-green'};
  }
  if(getEvents(b.id)[0]?.type==='DISPUTED')return {name:'Perlu tindak lanjut',cls:'badge-red'};
  if(b.custodian==='Org1MSP')return {name:'Di koperasi',cls:'badge-gray'};
  return {name:'Dalam distribusi',cls:'badge-blue'};
}
function badge(b) {const st=statusFor(b);return `<span class="badge ${st.cls}">${esc(st.name)}</span>`;}
function fmt(n) {return new Intl.NumberFormat('id-ID').format(n);}
function showToast(message,error=false) {
  const host=$('#toastHost');const el=document.createElement('div');el.className=`toast ${error?'error':''}`;
  el.innerHTML=icon(error?'alert':'check')+`<span>${esc(message)}</span>`;host.append(el);
  setTimeout(()=>{el.style.opacity='0';el.style.transform='translateY(5px)';setTimeout(()=>el.remove(),300);},4600);
}
async function applyAction(args) {
  const event = await JP.action(args);
  try { await refresh(); }
  catch (error) {
    JP.status('Transaksi berhasil, tetapi pemuatan data belum selesai. Klik Muat ulang.', event.txId);
    showToast('Transaksi berhasil. Data belum diperbarui: ' + JP.error(error), true);
  }
  return event;
}
function updateWalletUI() {
  org = JP.role ? 'Org' + JP.role + 'MSP' : '';
  $('#roleSelect').value = org;
  const permitted = new Set(JP.availableAccounts.map(a=>a.toLowerCase()));
  $$('.user-switch').forEach(button=>{
    const id=button.dataset.user, address=JP_CONFIG.wallets[id];
    const active=address.toLowerCase()===JP.account.toLowerCase();
    const connected=permitted.has(address.toLowerCase());
    button.classList.toggle('active',active);
    button.classList.toggle('needs-permission',!connected);
    button.setAttribute('aria-pressed',String(active));
    button.disabled=isBusy||JP.pending||isSelectingActor||isLoading;
    button.querySelector('.actor-state').textContent=active?'● Aktif':connected?'Terhubung':'Hubungkan akun';
    button.querySelector('code').textContent=address.slice(0,6)+'…'+address.slice(-4);
  });
  const actorAccounts=JP.quorum?JP.committee:Object.values(JP_CONFIG.wallets);
  $('#accountCoverage').textContent=actorAccounts.filter(a=>permitted.has(a.toLowerCase())).length+' dari '+actorAccounts.length+' akun terhubung';
  $('#connectionText').textContent = JP.account ? 'Aktor aktif: '+orgShort(org)+' · '+JP.account : 'Wallet belum terhubung · pilih Hubungkan MetaMask';
  $('#connectWallet').textContent = JP.account ? 'Wallet terhubung' : 'Hubungkan MetaMask';
  $('#connectWallet').disabled = isLoading||isSelectingActor||isBusy||JP.pending;
  $('#setupAccounts').disabled = isLoading||isSelectingActor||isBusy||JP.pending;
  $('#roleBadge').textContent = JP.role ? roleName(org) : 'BELUM TERHUBUNG';
}
async function refresh() {
  isLoading=true; updateWalletUI(); renderNextAction();
  try { state=await JP.snapshot(); hasSnapshot=!!JP.account; }
  finally { isLoading=false; updateWalletUI(); renderAll(); }
}
async function selectActor(target, overrideAddress='', overrideLabel='') {
  const actorAddress=overrideAddress||JP_CONFIG.wallets[target];
  const actorLabel=overrideLabel||orgShort(target);
  if(isSelectingActor||isBusy||JP.pending||isLoading)return false;
  isSelectingActor=true; updateWalletUI();
  try {
    if(!JP.account) { if(!await JP.connect(true))return false; }
    try { await JP.selectAccount(actorAddress); }
    catch(error) {
      if(error.code!=='ACCOUNT_NOT_CONNECTED')throw error;
      JP.status('Izinkan akun '+actorLabel+' di MetaMask. Pilih akun-akun demo yang diperlukan agar berikutnya cukup lewat UI.');
      await JP.authorizeAccounts();
      await JP.selectAccount(actorAddress);
    }
    closeModal(); closeDrawer();
    if(!hasSnapshot) await refresh();
    JP.status('Aktor aktif: '+actorLabel+'. Transaksi berikutnya diminta dari wallet ini; konfirmasi tetap melalui MetaMask.');
    return true;
  }catch(error){showToast(JP.error(error),true);JP.status(JP.error(error));return false;}
  finally{isSelectingActor=false;updateWalletUI();renderAll();}
}
function renderNextAction(){
  const title=$('#nextActionTitle'),body=$('#nextActionBody');if(!title)return;
  if(isLoading){title.textContent='Sedang membaca data blockchain…';body.innerHTML='<p>Tunggu sampai pembacaan selesai sebelum melanjutkan.</p>';return;}
  if(!JP.account){title.textContent='Hubungkan wallet untuk memulai';body.innerHTML='<p>Izinkan akun demo, lalu pilih Koperasi untuk mendaftarkan batch pertama.</p>';return;}
  if(!hasSnapshot){title.textContent='Data blockchain belum berhasil dimuat';body.innerHTML='<p>Klik Muat ulang dan periksa pesan koneksi. Angka nol belum menunjukkan keadaan jaringan.</p>';return;}
  const incoming=state.batches.filter(b=>b.pending?.toAddress?.toLowerCase()===JP.account.toLowerCase());
  const ready=state.batches.filter(b=>b.custodianAddress.toLowerCase()===JP.account.toLowerCase()&&!b.pending&&NEXT[org]);
  if(incoming.length){title.textContent=incoming.length+' pengiriman menunggu pemeriksaan '+orgShort(org);body.innerHTML='<p>Cocokkan berkas bukti dan periksa barang sebelum menyetujui penerimaan.</p><button class="btn btn-green" data-page="transfers">Periksa penerimaan ↗</button>';}
  else if(ready.length){title.textContent=ready.length+' batch siap diteruskan oleh '+orgShort(org);body.innerHTML='<p>Pemegang tetap sama sampai penerima menyetujui proposal pengiriman.</p><button class="btn btn-green" data-page="transfers">Lanjutkan serah terima ↗</button>';}
  else if(org==='Org1MSP'){title.textContent='Mulai perjalanan batch baru';body.innerHTML='<p>Siapkan dokumen panen, lalu daftarkan batch dari akun Koperasi.</p><button class="btn btn-green" data-action="open-register">Registrasi batch +</button>';}
  else {title.textContent='Belum ada tindakan untuk '+orgShort(org);body.innerHTML='<p>Pengirim perlu membuat proposal terlebih dahulu. Pilih aktor pemegang batch untuk melanjutkan.</p><button class="btn btn-ghost" data-page="transfers">Lihat seluruh pengiriman ↗</button>';}
}
async function connectWallet(request = true) {
  if (isBusy || JP.pending) return;
  const button = $('#connectWallet'); button.disabled = true;
  try {
    if (await JP.connect(request)) {
      updateWalletUI();
      JP.status('Memuat data dan riwayat dari Sepolia…');
      await refresh();
      JP.status('Data Sepolia dimuat sampai blok ' + state.readAtBlock + '.');
    }
  } catch (error) {
    hasSnapshot=false; renderAll(); updateWalletUI();
    JP.status('Koneksi belum siap: ' + JP.error(error));
    showToast(JP.error(error), true);
  } finally { button.disabled = false; }
}
async function boot() {
  state = JP.empty();
  attachEvents(); updateWalletUI(); renderAll();
  $('#connectWallet').addEventListener('click', () => connectWallet(true));
  $$('.user-switch').forEach(button=>button.addEventListener('click',()=>selectActor(button.dataset.user)));
  $('#setupAccounts').addEventListener('click',async()=>{
    if(isBusy||JP.pending||isSelectingActor||isLoading)return;
    isSelectingActor=true;updateWalletUI();
    try { await JP.authorizeAccounts();await refresh();JP.status('Akun diperbarui. Pilih aktor dari kartu di atas; akun yang belum diizinkan ditandai Hubungkan akun.'); }
    catch(error){showToast(JP.error(error),true);JP.status(JP.error(error));}
    finally{isSelectingActor=false;updateWalletUI();renderAll();}
  });
  window.addEventListener('jp:accountsChanged',()=>{
    closeModal();closeDrawer();updateWalletUI();renderAll();
    if(!JP.account)JP.status('Akun aktif tidak lagi diizinkan atau wallet terkunci. Hubungkan kembali atau pilih aktor lain.');
  });
  $('#refreshChain').addEventListener('click', async () => {
    if (isBusy || JP.pending) return;
    const button = $('#refreshChain'); button.disabled = true;
    try { await refresh(); JP.status(JP.account ? 'Data diperbarui sampai blok ' + state.readAtBlock + '.' : 'Hubungkan MetaMask untuk membaca data.'); }
    catch (error) { JP.status('Data belum diperbarui: ' + JP.error(error)); showToast(JP.error(error), true); }
    finally { button.disabled = false; }
  });
  window.addEventListener('jp:metricsChanged',renderMetrics);
  window.addEventListener('jp:walletChanged', () => {
    closeModal(); closeDrawer(); state = JP.empty(); hasSnapshot=false; updateWalletUI(); renderAll();
    JP.status('Akun atau jaringan berubah. Klik Connect MetaMask untuk memuat ulang.');
  });
  await connectWallet(false);
}
function renderAll(){if(typeof JPQuorum!=='undefined')JPQuorum.render();renderNextAction();renderMetrics();renderDashboard();renderBatches();renderTransfers();renderTrace();renderNetwork();$('#navBatchCount').textContent=state.batches.length;$('#roleBadge').textContent=JP.role ? roleName(org) : 'BELUM TERDAFTAR';}
function renderDashboard(){
  const batches=state.batches,pending=batches.filter(b=>b.pending).length,done=batches.filter(b=>b.custodian==='Org4MSP').length,events=state.events.length;
  const metrics=[
    {name:'Total batch tercatat',value:batches.length,note:'Batch pada contract Sepolia',symbol:'package',color:'dark'},
    {name:'Menunggu serah-terima',value:pending,note:'Proposal butuh konfirmasi',symbol:'truck',color:'gold'},
    {name:'Tiba di peritel',value:done,note:'Tahap distribusi akhir',symbol:'check',color:''},
    {name:'Aktivitas tercatat',value:events,note:'Event transaksi pada Sepolia',symbol:'trace',color:'blue'},
  ];
  $('#metrics').innerHTML=metrics.map(m=>`<div class="metric"><div class="metric-top"><span class="metric-name">${esc(m.name)}</span><div class="metric-icon ${m.color}">${icon(m.symbol)}</div></div><div class="metric-value">${fmt(m.value)}</div><div class="metric-desc">${esc(m.note)}</div></div>`).join('');
  $('#dashboardRows').innerHTML=batches.slice(-5).reverse().map((b,i)=>`<button class="manifest-card" data-detail="${esc(b.id)}" aria-label="Telusuri batch ${esc(b.id)}"><span class="manifest-index">${String(i+1).padStart(2,'0')}</span><span class="manifest-main"><span class="manifest-name">${esc(b.product)}</span><span class="manifest-meta">${esc(b.id)} <span class="manifest-sep">/</span> ${esc(orgShort(b.custodian))}</span></span><span class="manifest-status">${badge(b)}<small>EVENT v${b.version}</small></span><span class="manifest-open">${icon('arrow')}</span></button>`).join('')||'<div class="empty-area"><h4>Perjalanan berikutnya dimulai di sini</h4><p>Batch akan muncul setelah data jaringan dimuat dan registrasi berhasil.</p></div>';
  $('#activityList').innerHTML=getEvents().slice(0,4).map(e=>`<div class="activity-entry"><div class="activity-icon ${e.type==='DISPUTED'?'amber':''}">${icon(EVENT_ICON[e.type]||'trace')}</div><div class="activity-content"><strong>${esc(EVENT_NAME[e.type]||e.type)}</strong><p><span>${esc(e.batchId)}</span> · ${esc(orgShort(e.actor))}</p></div><div class="activity-time">${esc(timeAgo(e.submittedAt))}</div></div>`).join('')||'<div class="empty-area">Belum ada aktivitas yang dimuat.</div>';
}
function renderBatches(){
  const q=($('#batchSearch')?.value||'').trim().toLowerCase();
  const filtered=state.batches.filter(b=>{
    const matched=(b.id+' '+b.product+' '+b.origin+' '+orgShort(b.custodian)).toLowerCase().includes(q);
    if(!matched)return false;
    if(batchFilter==='PENDING')return !!b.pending;
    if(batchFilter==='DONE')return b.custodian==='Org4MSP';
    if(batchFilter==='OTHER')return !b.pending && b.custodian!=='Org4MSP';
    return true;
  });
  $('#batchRows').innerHTML=filtered.map(b=>`<tr><td class="batch-cell"><strong>${esc(b.id)}</strong><small>${esc(b.product)}</small></td><td>${esc(b.origin||'—')}</td><td><strong style="color:#315e42">${fmt(b.quantityKg)} kg</strong></td><td class="org-name">${esc(orgShort(b.custodian))}</td><td>${badge(b)}</td><td>v${b.version}</td><td><button class="cell-arrow" data-detail="${esc(b.id)}" aria-label="Detail ${esc(b.id)}">${icon('arrow')}</button></td></tr>`).join('')||`<tr><td colspan="7"><div class="empty-area">Tidak ada batch yang cocok dengan pencarian.</div></td></tr>`;
  $('#batchCountLabel').textContent=`Menampilkan ${filtered.length} dari ${state.batches.length} batch · data dibaca dari contract Sepolia`;
}
function renderTransfers(){
  const pending=state.batches.filter(b=>b.pending);
  $('#transferPending').textContent=pending.length;
  $('#transferDone').textContent=state.events.filter(e=>e.type==='ACCEPTED').length;
  $('#transferDisputes').textContent=state.events.filter(e=>e.type==='DISPUTED').length;
  $('#pendingCards').innerHTML=pending.length?pending.map(b=>{
    const sender=b.pending.fromAddress.toLowerCase()===JP.account.toLowerCase();
    const recipient=b.pending.toAddress.toLowerCase()===JP.account.toLowerCase();
    return `<div class="pending-card"><div class="pending-info"><div class="pending-symbol">${icon('truck')}</div><div><h4>${esc(b.id)} <span>· ${esc(b.product)}</span></h4><p>${esc(orgShort(b.pending.from))} → ${esc(orgShort(b.pending.to))} · ${fmt(b.quantityKg)} kg</p><small>Proposal #${esc(b.pending.id)} · ${esc(b.pending.location)}</small></div></div><div class="pending-cta">${sender?`<button class="btn btn-ghost" data-action="open-cancel" data-id="${esc(b.id)}">Batalkan</button>`:''}${recipient?`<button class="btn btn-ghost" data-action="open-dispute" data-id="${esc(b.id)}">Sengketa</button>${b.pending.to==='Org4MSP'?(b.finalReview?.decision===1?`<button class="btn btn-green" data-action="open-accept" data-id="${esc(b.id)}">Terima final ↗</button>`:b.finalReview?.exists?`<button class="btn btn-ghost" data-page="quorum">${b.finalReview.decision===2?'Validasi ditolak':'Lihat validasi akhir'}</button>`:`<button class="btn btn-green" data-action="open-inspect" data-id="${esc(b.id)}">Periksa kedatangan ↗</button>`):`<button class="btn btn-green" data-action="open-accept" data-id="${esc(b.id)}">Periksa & terima ↗</button>`}`:`<button class="btn btn-green" data-select-actor="${esc(b.pending.to)}" data-select-address="${esc(b.pending.toAddress)}">Lanjut sebagai ${esc(orgShort(b.pending.to))} ↗</button>`}</div></div>`;
  }).join(''):'<div class="empty-area"><h4>Belum ada pengiriman yang menunggu</h4><p>Ajukan transfer dari batch siap dikirim di bawah. Setelah itu penerima bisa memeriksa dan menerima.</p></div>';
  const ready=state.batches.filter(b=>!b.pending&&NEXT[b.custodian]);
  $('#readyTransfers').innerHTML=ready.map(b=>{
    const own=b.custodianAddress.toLowerCase()===JP.account.toLowerCase();
    return `<div class="ready-row"><div class="ready-product">${icon('package')}<div><strong>${esc(b.id)}</strong><small>${esc(b.product)} · ${fmt(b.quantityKg)} kg</small></div></div><span>${esc(orgShort(b.custodian))} <span class="route-arrow">→</span> ${esc(orgShort(NEXT[b.custodian]))}</span>${own?`<button class="btn btn-green" data-action="open-propose" data-id="${esc(b.id)}">Ajukan transfer ↗</button>`:`<button class="btn btn-ghost" data-select-actor="${esc(b.custodian)}" data-select-address="${esc(b.custodianAddress)}">Pilih ${esc(orgShort(b.custodian))} ↗</button>`}</div>`;
  }).join('')||'<div class="empty-area">Belum ada batch siap dikirim. Muat data, daftarkan batch, atau selesaikan proposal yang masih aktif.</div>';
}
function renderTrace(){
  const q=($('#traceSearch')?.value||'').trim().toLowerCase();
  const batches=state.batches.filter(b=>(b.id+' '+b.product).toLowerCase().includes(q));
  if(!getBatch(traceSelected))traceSelected=state.batches[0]?.id||'';
  $('#traceBatchList').innerHTML=batches.map(b=>`<button class="trace-pick ${traceSelected===b.id?'active':''}" data-trace="${esc(b.id)}"><span class="trace-pick-icon">${icon('package')}</span><span class="trace-pick-info"><strong>${esc(b.id)}</strong><small>${esc(b.product)}</small></span>${icon('arrow')}</button>`).join('')||`<div class="empty-area">Tidak ada hasil.</div>`;
  const b=getBatch(traceSelected);
  if(!b){$('#traceDetail').innerHTML='<div class="empty-area">Belum ada batch.</div>';return;}
  const events=getEvents(b.id);
  $('#traceDetail').innerHTML=`<div class="trace-detail-head"><div><span class="eyebrow">TRACE / ${esc(b.id)}</span><h2>${esc(b.product)}</h2><p>${esc(b.id)} · Origin: ${esc(b.origin||'–')}</p></div>${badge(b)}</div><div class="trace-facts"><div><span>Pemegang sekarang</span><strong>${esc(orgShort(b.custodian))}</strong></div><div><span>Jumlah</span><strong>${fmt(b.quantityKg)} kg</strong></div><div><span>Jumlah peristiwa</span><strong>${fmt(events.length)} event</strong></div></div><div class="subheading">Jejak peristiwa <span style="color:#97ab9a;font-size:10px;font-weight:500">(event Sepolia)</span></div><div class="event-timeline">${events.map(e=>`<div class="event-item"><div class="event-bubble">${icon(EVENT_ICON[e.type]||'trace')}</div><div class="event-item-body"><div class="event-item-title"><strong>${esc(EVENT_NAME[e.type]||e.type)} · v${e.version}</strong><span>${esc(dateLabel(e.submittedAt))}</span></div><p>${esc(orgShort(e.actor))}${e.details?.location?' · '+esc(e.details.location):''}${e.details?.reason?' · '+esc(e.details.reason):''}</p><a href="https://sepolia.etherscan.io/tx/${esc(e.txId)}" target="_blank" rel="noopener noreferrer">Blok ${e.blockNumber} · ${esc(e.txId.slice(0,18))}…</a></div></div>`).join('')}</div>`;
}
function renderNetwork(){
  $('#organizationCards').innerHTML=Object.entries(ORGS).map(([id,v])=>`<div class="network-card"><div class="network-node">${icon(v.icon)}</div><strong>${esc(v.short)}</strong><small>${esc(v.name)}</small><code>${esc(JP_CONFIG.wallets[id]||'Belum dikonfigurasi')}</code></div>`).join('');
}
function setPage(next){
  if(!['dashboard','batches','transfers','trace','network','security','docs','quorum'].includes(next))return;
  page=next;$$('.page').forEach(p=>p.classList.toggle('active',p.id===`page-${page}`));
  $$('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.page===page));
  const labels={dashboard:'Ringkasan',batches:'Batch Pangan',transfers:'Serah Terima',trace:'Riwayat batch',network:'Jaringan',security:'Cek koneksi',docs:'Panduan & bukti',quorum:'Validasi akhir'};
  $('#crumbPage').textContent=labels[page];window.scrollTo({top:0,behavior:'instant'});$('#sidebar').classList.remove('open');
  if(page==='trace')renderTrace();if(page==='docs')renderMetrics();
}
function openDrawer(id){
  const b=getBatch(id);if(!b)return;
  const events=getEvents(id);
  $('#drawerContent').innerHTML=`<h2 class="drawer-title">${esc(b.id)}</h2><div class="drawer-sub">${esc(b.product)} · ${fmt(b.quantityKg)} kg</div><div style="margin-top:16px">${badge(b)}</div><div class="drawer-kpi"><div><span>Asal panen</span><strong>${esc(b.origin||'—')}</strong></div><div><span>Pemegang</span><strong>${esc(orgName(b.custodian))}</strong></div><div><span>Versi batch</span><strong>v${b.version}</strong></div><div><span>Peristiwa</span><strong>${events.length} event</strong></div></div><div class="drawer-label">Bukti digital (SHA-256)</div><div class="hash-row"><code>${esc(events[events.length-1]?.details?.evidenceHash||'Tidak ditemukan')}</code><button data-copy="${esc(events[events.length-1]?.details?.evidenceHash||'')}">${icon('copy')}</button></div>${b.pending?`<div class="context-box" style="margin-top:17px">${icon('clock')} &nbsp; Menunggu konfirmasi oleh <b>${esc(orgName(b.pending.to))}</b>.</div>`:''}<div class="drawer-label">Riwayat distribusi</div><div class="event-timeline drawer-events">${events.map(e=>`<div class="event-item"><div class="event-bubble">${icon(EVENT_ICON[e.type]||'trace')}</div><div class="event-item-body"><div class="event-item-title"><strong>${esc(EVENT_NAME[e.type]||e.type)}</strong><span>v${e.version}</span></div><p>${esc(orgShort(e.actor))} · ${esc(dateLabel(e.submittedAt))}</p><code>${esc(e.txId.slice(0,22))}…</code></div></div>`).join('')}</div><button class="btn btn-green" id="drawerTrace" data-open-trace="${esc(b.id)}" style="width:100%;margin-top:18px">Telusuri riwayat lengkap ${icon('arrow')}</button>`;
  $('#drawerBackdrop').classList.remove('hidden');
}
function closeDrawer(){$('#drawerBackdrop').classList.add('hidden');}
function formField(name,label,value='',type='text',attrs='',hint='') {return `<div class="field"><label for="f-${esc(name)}">${esc(label)}</label><input id="f-${esc(name)}" name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" ${attrs} required/>${hint?`<div class="hint">${esc(hint)}</div>`:''}</div>`;}
function formSelect(name,label,options,selected=''){return `<div class="field"><label for="f-${esc(name)}">${esc(label)}</label><select id="f-${esc(name)}" name="${esc(name)}" required>${options.map(o=>`<option value="${esc(o.value)}" ${o.value===selected?'selected':''}>${esc(o.label)}</option>`).join('')}</select></div>`;}
function formTextArea(name,label,value=''){return `<div class="field full"><label for="f-${esc(name)}">${esc(label)}</label><textarea name="${esc(name)}" id="f-${esc(name)}" rows="2" required>${esc(value)}</textarea><div class="hint">Teks contoh akan dihitung SHA-256 (demo saja; bukti dokumen asli tidak disimpan di blockchain).</div></div>`;}
function modalRender(type,id){
  if (!JP.account) { showToast('Hubungkan MetaMask dan pilih aktor terlebih dahulu.', true); return; }
  if(isLoading||isSelectingActor||JP.pending||isBusy){showToast('Tunggu proses aktif selesai.',true);return;}
  if(type==='register'&&JP.role!==1){showToast('Pilih kartu Koperasi untuk registrasi batch.',true);return;}
  const titles={inspect:['RETAIL ARRIVAL INSPECTION','Periksa kedatangan di Peritel'],register:['REGISTER NEW BATCH','Registrasi batch sayuran'],propose:['INITIATE HANDOVER','Ajukan serah-terima'],accept:['VERIFY HANDOVER','Konfirmasi penerimaan'],dispute:['RAISE DISPUTE','Catat sengketa'],cancel:['CANCEL REQUEST','Batalkan pengiriman']};
  $('#modalEyebrow').textContent=titles[type][0];$('#modalTitle').textContent=titles[type][1];
  const b=getBatch(id);const now=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  let content='';
  if(type==='register'){
    content=`<div class="context-box"><b>Hak akses:</b> hanya wallet berperan Koperasi yang boleh mendaftarkan batch. Aktor sekarang: <b>${esc(orgShort(org))}</b>.</div><div class="form-grid">${formField('id','ID Batch','SAY-'+String(Math.floor(Math.random()*90000)+10000),'text','minlength="3" maxlength="32"','Gunakan huruf kapital, angka atau tanda hubung.')}${formField('product','Nama sayuran','Kangkung Segar')}${formField('quantity','Jumlah (kg)','65','number','min="1" max="100000"')}${formField('origin','Asal panen','KEBUN-BOGOR')}${JPEvidence.senderFields()}${formField('harvestedAt','Waktu panen (lokal)',now,'datetime-local')}</div>`;
  } else if(type==='propose'){
    const elig=state.batches.filter(b=>b.custodianAddress?.toLowerCase()===JP.account.toLowerCase()&&!b.pending&&NEXT[org]);
    if(!elig.length)content=`<div class="context-box">Tidak ada batch yang dapat dikirim oleh <b>${esc(orgShort(org))}</b>. Pilih peran yang sedang memegang batch, misalnya Koperasi, lalu coba lagi.</div>`;
    else content=`<div class="context-box">Tahap alur: <b>${esc(orgShort(org))}</b> → <b>${esc(orgShort(NEXT[org]))}</b>. Hanya pemegang sah yang dapat mengajukan.</div><div class="form-grid">${formSelect('id','Batch yang dikirim',elig.map(b=>({value:b.id,label:`${b.id} • ${b.product} • ${b.quantityKg} kg`})),id&&elig.some(b=>b.id===id)?id:elig[0].id)}${formField('recipient','Alamat wallet penerima',JP_CONFIG.wallets[NEXT[org]]||'','text','pattern="0x[0-9a-fA-F]{40}"','Wallet penerima harus memiliki peran tahap berikutnya pada contract.')}${formSelect('condition','Kondisi barang',[{value:'GOOD',label:'GOOD — sesuai'},{value:'DAMAGED',label:'DAMAGED — rusak'}])}${formField('location','Lokasi serah-terima','GUDANG-BOGOR')}${JPEvidence.senderFields()}${formField('occurredAt','Waktu kejadian (lokal)',now,'datetime-local')}</div>`;
  } else if(type==='accept'||type==='inspect'){
    if(!b?.pending)return '';
    const p=b.pending;
    content=`<div class="context-box"><strong>${esc(b.id)}</strong> · ${esc(b.product)}<br>Pengirim: <b>${esc(orgShort(p.from))}</b> · Penerima terdaftar: <b>${esc(orgShort(p.to))}</b><br>Peran aktif saat ini: <b>${esc(orgShort(org))}</b>.</div><div class="form-grid">${JPEvidence.receiverFields()}${formField('evidenceHash','Hash bukti yang diverifikasi',p.evidenceHash,'text','readonly maxlength="66"','Hash dihitung ulang dari berkas .jpb, bukan tanda tangan digital.')}${formSelect('condition','Kondisi hasil inspeksi',[{value:'GOOD',label:'GOOD'},{value:'DAMAGED',label:'DAMAGED'}],p.condition)}${formField('quantityKg',type==='inspect'?'Jumlah diperiksa (kg)':'Jumlah diterima (kg)',String(p.quantityKg),'number','min="1" max="100000"')}</div><div class="context-box" style="margin-top:18px">Klik konfirmasi hanya setelah bukti, kondisi dan jumlah sesuai. Pilih berkas .jpb dari pengirim, cocokkan hash, buka dan periksa dokumennya. Pemeriksaan fisik tetap tanggung jawab penerima.</div>`;
  } else if(type==='dispute'){
    if(!b?.pending)return '';
    content=`<div class="context-box">Penerima yang dituju adalah <b>${esc(orgShort(b.pending.to))}</b>. Sengketa dicatat sebagai event baru dan pemegang batch tidak berubah.</div><div class="form-grid">${formSelect('reason','Alasan sengketa',[{value:'DAMAGED',label:'DAMAGED — barang rusak'},{value:'QTY_MISMATCH',label:'QTY_MISMATCH — jumlah tidak sesuai'},{value:'EVIDENCE_MISMATCH',label:'EVIDENCE_MISMATCH — bukti berbeda'}])}</div>`;
  } else if(type==='cancel')content=`<div class="context-box">Membatalkan proposal ini tanpa mengganti pemegang batch. Hanya pengirim yang berhak membatalkan.</div>`;
  $('#modalContent').innerHTML=`<form id="modalForm" class="modal-form" data-type="${esc(type)}" data-id="${esc(id||'')}">${content}<div class="modal-actions"><button type="button" class="btn btn-ghost" id="formCancel">Batal</button>${type==='propose'&&!state.batches.some(b=>b.custodianAddress?.toLowerCase()===JP.account.toLowerCase()&&!b.pending&&NEXT[org])?'':`<button type="submit" class="btn ${type==='dispute'||type==='cancel'?'btn-danger':'btn-green'}" id="formSubmit">${type==='register'?'Simpan batch':type==='propose'?'Buat proposal':type==='inspect'?'Catat pemeriksaan kedatangan':type==='accept'?(b?.pending?.to==='Org4MSP'?'Terima final':'Setujui transfer'):type==='dispute'?'Catat sengketa':'Batalkan proposal'} ${icon('arrow')}</button>`}</div></form>`;
  $('#modalBackdrop').classList.remove('hidden');
  const activeForm = $('#modalForm');
  if (type !== 'propose' || activeForm.querySelector('[name="id"]')) JPEvidence.bind(activeForm,type,b);
  const capture = (name, value) => {
    let input = activeForm.querySelector('input[name="' + name + '"]');
    if (!input) { input = document.createElement('input'); input.type = 'hidden'; input.name = name; activeForm.append(input); }
    input.value = value;
  };
  if (type === 'propose') {
    const select = activeForm.querySelector('select[name="id"]');
    if (select) {
      const remember = () => capture('version', String(getBatch(select.value).version));
      remember(); select.addEventListener('change', remember);
    }
  } else if (b?.pending) capture('proposalId', b.pending.id);
  $('#modalForm').addEventListener('submit',onModalSubmit);
  $('#formCancel').addEventListener('click',closeModal);
}
function closeModal(){$('#modalBackdrop').classList.add('hidden');}
async function onModalSubmit(ev) {
  ev.preventDefault();if(isBusy)return;
  const form=ev.currentTarget;const values=Object.fromEntries(new FormData(form));
  const type=form.dataset.type,id=form.dataset.id;
  const args={...values,action:type,org,id:type==='register'?values.id:type==='propose'?values.id:id};
  try {
    const evidenceHash = JPEvidence.validate(form,type,args.id);
    if(evidenceHash) args.evidenceHash = evidenceHash;
    if(form.preparedProof)args.evidenceFile=form.preparedProof.name;
    for(const key of ['harvestedAt','occurredAt'])if(args[key])args[key]=new Date(args[key]).toISOString();
  } catch(error) { showToast(error.message,true); return; }
  isBusy=true;updateWalletUI();const btn=$('#formSubmit');if(btn){btn.disabled=true;btn.innerHTML='<span class="spinner"></span> Memproses...';}
  try{
    const event=await applyAction(args);
    closeModal();renderAll();
    showToast(`${EVENT_NAME[event.type]||event.type} berhasil di Sepolia: ${event.batchId}`);
    if(event.batchId)openDrawer(event.batchId);
  }catch(e){showToast(humanError(JP.error(e)),true);if(btn)btn.disabled=false;}
  finally{isBusy=false;updateWalletUI();if(btn&&btn.isConnected)btn.textContent='Coba lagi';}
}
const errTexts={ACCESS_REGISTER_KOPERASI_ONLY:'Ditolak: hanya koperasi boleh mendaftarkan batch.',ACCESS_UNKNOWN_ORG:'Organisasi tidak dikenali.',ACCESS_CURRENT_CUSTODIAN_ONLY:'Ditolak: hanya pemegang batch yang boleh mengirim.',ACCESS_TRANSFER_PARTICIPANT_ONLY:'Ditolak: peran ini bukan pihak yang berhak mengonfirmasi.',BATCH_ALREADY_EXISTS:'ID batch sudah terdaftar.',INVALID_RECIPIENT_ROLE:'Tahapan tujuan salah; distribusi harus berurutan.',INVALID_BATCH_ID:'ID batch tidak sesuai format.',INVALID_PRODUCT:'Nama produk tidak sesuai format.',INVALID_QUANTITY_KG:'Jumlah harus bilangan bulat positif, maksimal 100.000 kg.',INVALID_LOCATION:'Lokasi harus huruf kapital, angka atau tanda -.',EVIDENCE_MISMATCH:'Hash bukti berbeda dari proposal. Transaksi ditolak.',CONDITION_MISMATCH:'Kondisi barang tidak sama. Transaksi ditolak.',QUANTITY_MISMATCH:'Jumlah barang tidak sama. Transaksi ditolak.',TRANSFER_ALREADY_PENDING:'Batch sudah memiliki proposal aktif.',TRANSFER_NOT_PENDING:'Tidak ditemukan proposal aktif untuk batch tersebut.',STALE_VERSION:'Versi batch sudah berubah.',INVALID_CONDITION:'Kondisi harus GOOD atau DAMAGED.'};
function humanError(code){return errTexts[code]||code;}
async function runSecurity() {
  const button = $('#runSecurityBtn'); button.disabled = true;
  try {
    await JP.assertWallet();
    const checks = [];
    checks.push({name:'Jaringan Sepolia', passed:(await JP.wallet.request({method:'eth_chainId'}))===JP_CONFIG.chainId});
    checks.push({name:'Bytecode contract tersedia',passed:(await JP.provider.getCode(JP_CONFIG.address.toLowerCase())) !== '0x'});
    const admin = await JP.contract.admin();
    checks.push({name:'Admin sesuai konfigurasi',passed:admin.toLowerCase()===JP_CONFIG.wallets.Org1MSP.toLowerCase()});
    for (const [id,address] of Object.entries(JP_CONFIG.wallets)) {
      const role = Number(await JP.contract.roles(address.toLowerCase()));
      checks.push({name:'Peran ' + orgShort(id),passed:role===Number(id[3])});
    }
    const passed = checks.filter(c=>c.passed).length;
    $('#securityScore').textContent = passed + '/' + checks.length;
    $('#securityBar').style.width = (passed/checks.length*100) + '%';
    $('#securityResults').innerHTML = checks.map(c=>`<div class="security-test"><div class="test-desc"><strong>${esc(c.name)}</strong><small>${c.passed?'Sesuai data contract':'Perlu diperiksa'}</small></div><span>${c.passed?'SESUAI':'PERIKSA'}</span></div>`).join('');
  } catch (error) { showToast(JP.error(error), true); }
  finally { button.disabled = false; }
}
function tourOpen() {
  $('#tourBackdrop').classList.remove('hidden');
  $('#tourTitle').textContent = 'Urutan demo melalui MetaMask';
  $('#tourDescription').textContent = 'Setiap transaksi harus disetujui wallet aktor yang berhak.';
  $('#tourBody').innerHTML = '<ol><li>Hubungkan akun demo sekali, lalu pilih kartu Koperasi di UI.</li><li>Registrasi batch dan tunggu transaksi berhasil.</li><li>Di Serah Terima, ajukan pengiriman ke Logistik.</li><li>Klik kartu Logistik di UI; wallet penandatangan mengikuti aktor tersebut.</li><li>Penerima memeriksa bukti, jumlah dan kondisi, lalu mengonfirmasi penerimaan.</li><li>Ulangi dari Logistik ke Distributor, lalu ajukan pengiriman ke Peritel. Dua penerimaan awal tidak memerlukan voting.</li><li>Di Peritel, klik Periksa kedatangan. Lalu buka Validasi akhir, periksa semua bukti dan kumpulkan lima suara. Kembali ke Serah terima untuk Terima final.</li><li>Buka Riwayat Batch untuk bukti transaksi di explorer.</li></ol><p>Akun Logistik, Distributor, dan Peritel memerlukan saldo SepoliaETH masing-masing untuk membayar gas.</p>';
  $('#tourNext').textContent = 'Buka Batch Pangan';
  $('#tourBack').style.visibility = 'hidden';
}
function tourClose() { $('#tourBackdrop').classList.add('hidden'); }
function tourAdvance() { tourClose(); setPage('batches'); }
function renderMetrics(){
  const rows=JPMetrics.read();
  $('#measurementCount').textContent=rows.length+' percobaan tercatat (termasuk preflight) di browser ini';
  $('#measurementRows').innerHTML=rows.map(r=>`<tr><td>${esc(r.action)}</td><td>${esc(r.batchId)}</td><td>${esc(r.status)}</td><td>${esc(r.gasUsed||'—')}</td><td>${esc(r.feeEth||'—')}</td><td>${r.observedConfirmationMs===null?'—':esc((r.observedConfirmationMs/1000).toFixed(2))}</td><td>${r.txHash?`<a href="https://sepolia.etherscan.io/tx/${esc(r.txHash)}" target="_blank" rel="noopener noreferrer">Lihat</a>`:'—'}</td></tr>`).join('')||'<tr><td colspan="7">Belum ada transaksi web yang tercatat di browser ini. Tidak ada angka contoh yang dianggap hasil ukur.</td></tr>';
}
function exportData(){const blob=new Blob([JSON.stringify({note:'Snapshot pembacaan contract Ethereum Sepolia; verifikasi melalui explorer',exportedAt:new Date().toISOString(),...state},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='jejakpangan-sepolia.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);showToast('Snapshot Sepolia berhasil diekspor.');}
function attachEvents(){
  $('#navigation').addEventListener('click',ev=>{const t=ev.target.closest('[data-page]');if(t)setPage(t.dataset.page);});
  document.addEventListener('click',e=>{
    const actor=e.target.closest('[data-select-actor]');if(actor)selectActor(actor.dataset.selectActor,actor.dataset.selectAddress||'');
    const nav=e.target.closest('button[data-page]');if(nav&&!nav.closest('#navigation'))setPage(nav.dataset.page);
    const action=e.target.closest('button[data-action]');if(action){
      const a=action.dataset.action;
      if(a==='open-register')modalRender('register');
      else if(a==='open-propose')modalRender('propose',action.dataset.id);
      else if(a==='open-accept')modalRender('accept',action.dataset.id);
    else if(a==='open-inspect')modalRender('inspect',action.dataset.id);
      else if(a==='open-dispute')modalRender('dispute',action.dataset.id);
      else if(a==='open-cancel')modalRender('cancel',action.dataset.id);
    }
    const detail=e.target.closest('[data-detail]');if(detail)openDrawer(detail.dataset.detail);
    const trace=e.target.closest('[data-trace]');if(trace){traceSelected=trace.dataset.trace;renderTrace();}
    const detailTrace=e.target.closest('[data-open-trace]');if(detailTrace){traceSelected=detailTrace.dataset.openTrace;closeDrawer();setPage('trace');}
    const copy=e.target.closest('[data-copy]');if(copy){navigator.clipboard?.writeText(copy.dataset.copy).then(()=>showToast('Hash tersalin')).catch(()=>showToast('Salin manual dari tampilan.',true));}
    const filter=e.target.closest('[data-filter]');if(filter){batchFilter=filter.dataset.filter;$$('.segment').forEach(b=>b.classList.toggle('active',b===filter));renderBatches();}
  });
  $('#batchSearch').addEventListener('input',renderBatches);$('#traceSearch').addEventListener('input',renderTrace);
  
  $('#disclaimerClose').addEventListener('click',()=>{$('.disclaimer').classList.add('hidden');});
  $('#modalClose').addEventListener('click',closeModal);$('#modalBackdrop').addEventListener('click',e=>{if(e.target.id==='modalBackdrop')closeModal();});
  $('#drawerClose').addEventListener('click',closeDrawer);$('#drawerBackdrop').addEventListener('click',e=>{if(e.target.id==='drawerBackdrop')closeDrawer();});
  $('#runDemoBtn').addEventListener('click',tourOpen);$('#docsDemoBtn').addEventListener('click',tourOpen);
  $('#tourClose').addEventListener('click',tourClose);$('#tourBack').addEventListener('click',tourClose);$('#tourNext').addEventListener('click',tourAdvance);
  $('#runSecurityBtn').addEventListener('click',runSecurity);
  $('#exportBtn').addEventListener('click',exportData);
  $('#exportMetrics').addEventListener('click',()=>JPMetrics.exportCSV());
  $('#clearMetrics').addEventListener('click',()=>{if(confirm('Hapus catatan pengukuran lokal browser ini? Data blockchain tidak berubah.')){JPMetrics.clear();renderMetrics();}});
  $('#menuToggle').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModal();closeDrawer();tourClose();$('#sidebar').classList.remove('open');}});

}
boot().catch(e=>{console.error(e);showToast('Gagal memuat dashboard: '+e.message,true);});
