'use strict';
// Actual observations only. Passwords, original documents and private keys are never recorded.
const JPMetrics = {
  key:'jejakpangan:sepolia:0xd5cdf8410f8b954e997ec2c165ee7ed114145df7:measurements:v1',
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
    const columns=['chainId','contract','action','batchId','wallet','status','txHash','blockNumber','gasUsed','gasPriceWei','feeEth','evidenceHash','evidenceFile','approvalRequestedAt','submittedAt','receiptObservedAt','observedConfirmationMs','error'];
    const cell=value=>{let s=String(value??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    return [columns,...this.read().map(row=>columns.map(name=>row[name]))].map(row=>row.map(cell).join(',')).join('\r\n');
  },
  exportCSV() {
    const bytes=new TextEncoder().encode('\ufeff'+this.csv());
    JPEvidence.download(bytes,'JejakPangan_pengukuran_'+new Date().toISOString().slice(0,10)+'.csv','text/csv;charset=utf-8');
  }
};
window.JPMetrics=JPMetrics;
