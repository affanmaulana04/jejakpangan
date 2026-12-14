'use strict';
// Encrypted evidence stays in user-managed .jpb files, outside the blockchain.
// Only SHA-256 of the exact encrypted file is submitted to the contract.
const JPEvidence = {
  maxOriginalBytes: 5 * 1024 * 1024,
  maxPackageBytes: 10 * 1024 * 1024,
  iterations: 600000,
  toBase64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  },
  fromBase64(text) {
    if (typeof text !== 'string') throw new Error('Format berkas bukti tidak valid.');
    return Uint8Array.from(atob(text), c => c.charCodeAt(0));
  },
  async digest(bytes) {
    const result = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return '0x' + [...result].map(b => b.toString(16).padStart(2, '0')).join('');
  },
  async key(password, salt, iterations) {
    if (!crypto.subtle) throw new Error('Enkripsi memerlukan localhost atau HTTPS.');
    if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
      throw new Error('Gunakan kata sandi berkas 12–256 karakter; bukan password atau seed phrase MetaMask.');
    }
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  },
  async encrypt(file, password, batchId, purpose) {
    if (!file || file.size <= 0 || file.size > this.maxOriginalBytes) throw new Error('Pilih dokumen 1 byte sampai 5 MB.');
    if (!['register','propose'].includes(purpose)) throw new Error('Tujuan bukti tidak valid.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await this.key(password,salt,this.iterations);
    const original = new Uint8Array(await file.arrayBuffer());
    const plain = new TextEncoder().encode(JSON.stringify({batchId,purpose,name:file.name,type:file.type||'application/octet-stream',data:this.toBase64(original)}));
    const cipher = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain));
    const envelope = {format:'JEJAKPANGAN-EVIDENCE',version:1,kdf:'PBKDF2-SHA256',iterations:this.iterations,cipher:'AES-256-GCM',salt:this.toBase64(salt),iv:this.toBase64(iv),ciphertext:this.toBase64(cipher)};
    const bytes = new TextEncoder().encode(JSON.stringify(envelope));
    return {bytes,hash:await this.digest(bytes),batchId,purpose,name:batchId+'-'+purpose+'-'+new Date().toISOString().replace(/[-:.TZ]/g,'')+'.jpb'};
  },
  async decrypt(file,password) {
    if (!file || file.size <= 0 || file.size > this.maxPackageBytes) throw new Error('Pilih berkas .jpb maksimal 10 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let envelope;
    try { envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
    catch { throw new Error('Berkas bukan paket bukti JejakPangan yang valid.'); }
    if (envelope.format !== 'JEJAKPANGAN-EVIDENCE' || envelope.version !== 1 || envelope.kdf !== 'PBKDF2-SHA256' || envelope.cipher !== 'AES-256-GCM' || envelope.iterations !== this.iterations) {
      throw new Error('Versi atau algoritma paket bukti tidak didukung.');
    }
    const salt=this.fromBase64(envelope.salt),iv=this.fromBase64(envelope.iv);
    if(salt.length!==16||iv.length!==12) throw new Error('Salt/IV bukti tidak valid.');
    const key=await this.key(password,salt,envelope.iterations);
    let plain;
    try { plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,this.fromBase64(envelope.ciphertext)); }
    catch { throw new Error('Kata sandi salah atau berkas terenkripsi telah berubah.'); }
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));
    if(typeof data.name!=='string'||typeof data.batchId!=='string'||!['register','propose'].includes(data.purpose)) throw new Error('Isi bukti tidak valid.');
    const original=this.fromBase64(data.data);
    if(original.length>this.maxOriginalBytes) throw new Error('Isi bukti melebihi batas.');
    return {...data,bytes:original,hash:await this.digest(bytes)};
  },
  download(bytes,name,type='application/octet-stream') {
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const link=document.createElement('a');link.href=url;link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  },
  senderFields() {
    return `<div class="field full"><label for="proofFile">Dokumen bukti (maksimal 5 MB)</label><input id="proofFile" type="file" required><p class="hint">Pilih dokumen. Browser mengenkripsi menjadi .jpb; simpan berkas hasilnya dan kirim salinan yang sama kepada penerima.</p></div><div class="field full"><label for="proofPassword">Kata sandi berkas</label><input id="proofPassword" type="password" minlength="12" maxlength="256" autocomplete="off" required><p class="hint">Khusus berkas bukti, bukan password MetaMask. Bagikan ke penerima melalui jalur terpisah.</p></div><div class="field full"><button type="button" class="btn btn-ghost" id="prepareProof">Enkripsi & unduh bukti</button><p id="proofStatus" class="hint" aria-live="polite">Bukti belum disiapkan.</p><label for="preparedProofHash">SHA-256 berkas terenkripsi</label><input id="preparedProofHash" readonly></div>`;
  },
  receiverFields() {
    return `<div class="field full"><label for="receivedProofFile">Berkas .jpb dari pengirim</label><input id="receivedProofFile" type="file" accept=".jpb" required><label for="receivedProofPassword">Kata sandi berkas</label><input id="receivedProofPassword" type="password" minlength="12" maxlength="256" autocomplete="off" required><button type="button" class="btn btn-ghost" id="verifyProof">Cocokkan hash & buka bukti</button><p id="receivedProofStatus" class="hint" aria-live="polite">Berkas belum diperiksa.</p><button type="button" class="btn btn-ghost hidden" id="downloadOriginalProof">Unduh dokumen asli untuk diperiksa</button><label class="hint"><input type="checkbox" id="inspectedProof" required> Saya sudah memeriksa dokumen, kondisi, dan jumlah barang.</label></div>`;
  },
  bind(form,type,batch) {
    const q=selector=>form.querySelector(selector);
    if(['register','propose'].includes(type)) {
      const invalidate=()=>{form.preparedProof=null;q('#preparedProofHash').value='';q('#proofStatus').textContent='Bukti berubah. Enkripsi dan simpan kembali.';};
      for(const field of ['#proofFile','#proofPassword','[name="id"]']) q(field)?.addEventListener('input',invalidate);
      q('#prepareProof').addEventListener('click',async()=>{
        const button=q('#prepareProof');button.disabled=true;
        try {
          const id=q('[name="id"]').value;
          if(!/^[A-Z0-9][A-Z0-9-]{2,31}$/.test(id)) throw new Error('Isi ID batch yang valid terlebih dahulu.');
          const selected=q('#proofFile').files[0],password=q('#proofPassword').value;
          const proof=await this.encrypt(selected,password,id,type);
          if(q('[name="id"]').value!==id || q('#proofFile').files[0]!==selected || q('#proofPassword').value!==password) throw new Error('Formulir berubah saat enkripsi. Ulangi persiapan bukti.');
          form.preparedProof=proof;q('#preparedProofHash').value=proof.hash;
          this.download(proof.bytes,proof.name);
          q('#proofStatus').textContent='Simpan '+proof.name+'. Hanya hash ini yang dikirim ke contract. Unduh ulang untuk mengirim salinan yang identik.';
          button.textContent='Enkripsi ulang & unduh bukti';
          let again=q('#downloadPreparedProof');
          if(!again){again=document.createElement('button');again.id='downloadPreparedProof';again.type='button';again.className='btn btn-ghost';again.textContent='Unduh ulang salinan yang sama';button.after(again);again.onclick=()=>{if(form.preparedProof)this.download(form.preparedProof.bytes,form.preparedProof.name);};}
        } catch(error){q('#proofStatus').textContent=error.message;form.preparedProof=null;q('#preparedProofHash').value='';}
        finally{button.disabled=false;}
      });
    } else if(['accept','inspect'].includes(type)) {
      const invalidate=()=>{form.verifiedProof=null;q('#downloadOriginalProof').classList.add('hidden');q('#receivedProofStatus').textContent='Berkas berubah. Verifikasi kembali.';};
      q('#receivedProofFile').addEventListener('change',invalidate);q('#receivedProofPassword').addEventListener('input',invalidate);
      q('#verifyProof').addEventListener('click',async()=>{
        const button=q('#verifyProof');button.disabled=true;form.verifiedProof=null;
        try {
          const file=q('#receivedProofFile').files[0],password=q('#receivedProofPassword').value;
          if(!file||file.size>this.maxPackageBytes) throw new Error('Pilih berkas .jpb maksimal 10 MB.');
          const hash=await this.digest(await file.arrayBuffer());
          if(hash.toLowerCase()!==batch.pending.evidenceHash.toLowerCase()) throw new Error('EVIDENCE_MISMATCH: berkas berbeda dari hash proposal. Jangan konfirmasi.');
          const decoded=await this.decrypt(file,password);
          if(decoded.batchId!==batch.id||decoded.purpose!=='propose') throw new Error('Berkas tidak sesuai batch atau tujuan serah terima.');
          if(q('#receivedProofFile').files[0]!==file||q('#receivedProofPassword').value!==password) throw new Error('Berkas berubah saat verifikasi. Ulangi.');
          form.verifiedProof=decoded;q('[name="evidenceHash"]').value=hash;
          q('#receivedProofStatus').textContent='Hash cocok dengan proposal. Dokumen: '+decoded.name+'. Unduh dan periksa sebelum menerima.';
          q('#downloadOriginalProof').classList.remove('hidden');
        }catch(error){q('#receivedProofStatus').textContent=error.message;}
        finally{button.disabled=false;}
      });
      q('#downloadOriginalProof').onclick=()=>{const d=form.verifiedProof;if(d)this.download(d.bytes,d.name);};
    }
  },
  validate(form,type,id) {
    if(['register','propose'].includes(type)) {
      const proof=form.preparedProof;
      if(!proof||proof.batchId!==id||proof.purpose!==type) throw new Error('Klik Enkripsi & unduh bukti terlebih dahulu, lalu simpan berkas .jpb.');
      return proof.hash;
    }
    if(['accept','inspect'].includes(type)) {
      const proof=form.verifiedProof;
      if(!proof||proof.batchId!==id) throw new Error('Cocokkan hash dan buka berkas bukti dari pengirim terlebih dahulu.');
      if(proof.hash!==form.querySelector('[name="evidenceHash"]').value) throw new Error('EVIDENCE_MISMATCH: hash penerimaan berubah setelah verifikasi.');
      return proof.hash;
    }
    return null;
  }
};
window.JPEvidence=JPEvidence;
