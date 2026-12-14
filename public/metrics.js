'use strict';
// Actual observations only. Passwords, original documents and private keys are never recorded.
const JPMetrics = {
  get key(){return 'jejakpangan:sepolia:'+(typeof JP_CONFIG!=='undefined'&&JP_CONFIG.address?JP_CONFIG.address.toLowerCase():'unconfigured')+':pre-retail-v3:measurements';},
  memory:[],
  read() {
    try {const data=JSON.parse(localStorage.getItem(this.key)||'[]');return Array.isArray(data)?data:[];}
    catch{return this.memory;}
  },
  add(record) {
    const rows=this.read();rows.push(record);this.memory=rows;
    try{localStorage.setItem(this.key,JSON.stringify(rows));}catch{}
    window.dispatchEvent(new Event('jp:metricsChanged'));
  },
  clear() {this.memory=[];try{localStorage.removeItem(this.key);}catch{}},
  csv() {
    const columns=['chainId','contract','action','batchId','wallet','status','txHash','blockNumber','gasUsed','gasPriceWei','feeEth','evidenceHash','historyHash','evidenceFile','approvalRequestedAt','submittedAt','receiptObservedAt','observedConfirmationMs','error'];
    const cell=value=>{let s=String(value??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    return [columns,...this.read().map(row=>columns.map(name=>row[name]))].map(row=>row.map(cell).join(',')).join('\r\n');
  },
  exportCSV() {
    const bytes=new TextEncoder().encode('\ufeff'+this.csv());
    JPEvidence.download(bytes,'JejakPangan_pengukuran_'+new Date().toISOString().slice(0,10)+'.csv','text/csv;charset=utf-8');
  }
};
window.JPMetrics=JPMetrics;
