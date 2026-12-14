# JejakPangan — validasi akhir sebelum Peritel menerima

Versi kontrak **JP-PRE-RETAIL-3**. Frontend statis untuk Vercel, smart contract Ethereum Sepolia. Tidak menggunakan Docker, Sawtooth, PHP atau konsensus PBFT. Tujuh wallet adalah komite aplikasi; konsensus jaringan Sepolia tetap Proof of Stake.

## Alur yang berlaku

1. Koperasi mendaftarkan batch dan mengajukan pengiriman ke Logistik.
2. Logistik memeriksa paket bukti, kondisi dan jumlah, lalu menerima. Tidak ada voting komite.
3. Logistik mengajukan ke Distributor; Distributor memeriksa dan menerima. Tidak ada voting komite.
4. Distributor mengajukan ke Peritel. Ketika barang tiba, Peritel memilih **Periksa kedatangan**, memeriksa dokumen dan fisik, lalu **Catat pemeriksaan kedatangan**. Ini satu transaksi inspeksi, bukan penerimaan final; pemegang resmi tetap Distributor.
5. Menu **Validasi akhir** menampilkan dua penerimaan terdahulu, pengajuan terakhir dan pernyataan pemeriksaan Peritel. Setiap anggota memeriksa empat paket bukti dan memberi satu suara atas digest yang sama.
6. **5 setuju:** Peritel kembali ke **Serah terima → Terima final**, memverifikasi kembali paket pengajuan terakhir, lalu mengonfirmasi. Baru sekarang pemegang resmi menjadi Peritel.
7. **3 tolak:** penerimaan final diblokir. Gunakan Sengketa atau pembatalan untuk tindak lanjut; riwayat tidak dihapus. Pengajuan ulang setelah perbaikan memerlukan inspeksi dan voting baru, tanpa membawa suara lama.

Kondisi yang tidak sesuai bukan alasan untuk menekan Setuju. Pilih kondisi/jumlah yang benar; kontrak menolak ketidakcocokan. Gunakan **Sengketa** untuk mencatat masalah. Kontrak tidak dapat melihat kondisi fisik barang; kejujuran inspeksi tetap tanggung jawab organisasi.

## Struktur paket

```text
public/                     frontend yang dihosting Vercel
  contracts/                source kontrak yang dapat dibaca dari web
  quorum-abi.json           ABI kontrak revisi
  vendor/                   library frontend lokal
contracts/                  source, compiler input dan build hasil kompilasi
scripts/compile-final.cjs    pembuat ABI dan build
tests/                      tes kontrak, adapter, bukti dan pemilihan akun
docs/                       script demo dan ringkasan verifikasi
vercel.json                 outputDirectory public, tanpa build/install
```

## Prasyarat operasional

Browser desktop dengan MetaMask, akses Sepolia, tujuh alamat publik berbeda dan SepoliaETH pada akun yang mengirim transaksi. Urutan constructor: **Koperasi A, Koperasi B, Logistik A, Logistik B, Distributor, Peritel, Auditor**. Jangan memasukkan private key atau recovery phrase ke source atau Vercel. Akun tambahan dengan role bisnis dapat ditetapkan admin; keanggotaan komite tetap tujuh alamat constructor.

## Deploy kontrak baru melalui Remix

Kontrak lama immutable. Mengganti web saja tidak mengubah aturan kontrak lama. Data lama tidak dipindahkan otomatis; gunakan ID batch baru untuk demo revisi.

1. Buka Remix. Pada **Files / File Explorer** di kiri, buat atau unggah `contracts/JejakPanganFinalValidation.sol` dari paket ini. Pastikan file revisi, bukan JejakPanganQuorum.sol lama.
2. Klik **Solidity compiler** pada sidebar kiri. Pilih compiler **0.8.34**, optimizer aktif dengan **200 runs**, EVM **Cancun**, viaIR tidak aktif. Klik **Compile JejakPanganFinalValidation.sol**. Source pragma mengizinkan ^0.8.24; build yang diuji menggunakan 0.8.34.
3. Di web, klik **Validasi akhir → Konfigurasi & persiapan deployment**. Isi tujuh alamat sesuai label, klik **Susun argumen constructor**, lalu salin array tujuh alamat. Wallet yang sama boleh dipakai kembali.
4. Kembali ke Remix, klik **Deploy** pada sidebar kiri. Pilih **Browser Extension → MetaMask**, pastikan **Sepolia** dan akun deployer benar. Pilih kontrak `JejakPanganFinalValidation`, tempel array constructor, Value **0**, lalu **Deploy**. Konfirmasikan sendiri transaksi di MetaMask.
5. Setelah berhasil, salin alamat kontrak dari **Deployed Contracts**. Buka transaksi deployment pada **Transaction History** atau terminal Remix dan baca `blockNumber` dari receipt. Simpan alamat dan nomor blok transaksi deploy itu.
6. Web → **Validasi akhir → Konfigurasi & persiapan deployment**: isi **Alamat kontrak validasi akhir Sepolia** dan **Nomor blok deployment**, klik **Periksa & gunakan kontrak validasi akhir**. Web memeriksa bytecode pada blok pertama, marker JP-PRE-RETAIL-3, tujuh anggota, role dan threshold.

Alamat kontrak lama `0xD5CDF8410f8b954E997EC2C165Ee7ed114145dF7` bukan deployment revisi ini. Alamat tersebut sengaja tidak dijadikan default. Paket revisi belum mengklaim deployment Sepolia baru berhasil.

## Update Vercel

Gunakan source paket ini sebagai root repositori, dengan `public`, `contracts`, `vercel.json` dan README pada tingkat yang sama. Jangan unggah folder pembungkus sebagai subfolder tanpa mengatur Root Directory.

Untuk pengunjung situs langsung melihat kontrak yang benar, setelah deployment baru berhasil, edit dua nilai publik paling atas pada `public/chain.js`: `address: ''` menjadi alamat baru dan `deploymentBlock: 0` menjadi nomor blok baru. Ini alamat publik, bukan kunci rahasia. Jangan mengubah chainId Sepolia. Konfigurasi tersimpan lokal di browser dapat mengungguli default; periksa ulang menu konfigurasi di browser lama.

1. Perbarui source pada repositori GitHub yang terhubung ke proyek Vercel. Jika proyek baru, pilih **Add New → Project → Import** repositori.
2. **Framework Preset: Other**, **Root Directory:** root repositori paket ini, **Output Directory: public**, tanpa perintah build dan install. `vercel.json` sudah menetapkan nilai tersebut.
3. Deploy / redeploy dan buka URL HTTPS hasilnya. Hubungkan MetaMask melalui **Hubungkan akun demo**, izinkan tujuh akun demo, pastikan Sepolia.
4. Buka **Jaringan**, periksa alamat kontrak baru. Uji satu batch baru sampai penerimaan final. Dokumen tidak diunggah ke Vercel; pengguna menyimpan dan membagikan .jpb sendiri.

Hosting frontend dan deployment kontrak adalah dua tindakan berbeda. Paket ini siap dipublikasikan, tetapi belum memperbarui situs Vercel atau menandatangani deployment wallet pengguna secara otomatis.

## Penggunaan bukti dan wallet

Registrasi dan tiap pengajuan menghasilkan satu paket .jpb; satu perjalanan penuh memiliki empat paket. Klik **Enkripsi & unduh bukti** dan simpan salinan yang sama, jangan mengenkripsi ulang hanya untuk membagikannya karena byte/hash baru akan berbeda. Password minimal 12 karakter, bagikan terpisah dari paket. Penerima memilih paket pengajuan terkait, klik **Cocokkan hash & buka bukti**, unduh dokumen asli bila perlu, periksa fisik, lalu centang pemeriksaan. Komite memilih keempat paket sekaligus, mengisi password umum atau password khusus tiap file, lalu **Periksa riwayat & semua bukti** dan centang pemeriksaan sebelum Setuju. Penggantian akun atau file mewajibkan pemeriksaan ulang.

Pemilihan aktor di UI meminta transaksi dari wallet terkait yang diizinkan MetaMask. Setiap transaksi tetap memerlukan konfirmasi wallet. Jika akun belum diizinkan, gunakan **Hubungkan akun demo**. UI tidak menyimpan private key atau menandatangani tanpa MetaMask.

## Pengujian pengembang (opsional; bukan syarat menjalankan web)

Node.js 22 atau lebih baru, npm:

```powershell
npm install
npm run compile
npm test
```

Dependency pengembang dipatok di package.json: solc 0.8.34, Ganache 7.9.2. `npm install` menghasilkan lockfile di mesin pengembang. Compile default Cancun; tes Ganache memakai target Shanghai agar kompatibel dengan EVM lokal. Keduanya mengompilasi source yang sama. Runtime default Cancun 16.378 byte. Hasil pemeriksaan versi ini: **40 tes lokal, 40 lulus, 0 gagal**. Log ada di `docs/hasil-uji-lokal.txt`. Peringatan modul native µWS dapat memakai fallback JavaScript tanpa mengubah hasil fungsi.

## Gas dan latensi

Fitur pengukuran web mencatat receipt, gasUsed, gasPriceWei, feeEth dan observedConfirmationMs. Fee = gasUsed × effective gas price; waktu observasi dihitung dari transaksi terkirim sampai receipt terlihat, bukan waktu finality Ethereum. Tunda/penolakan konfirmasi wallet bukan latensi jaringan. Ekspor CSV melalui panel pengukuran web setelah demo pada deployment baru. Jangan mencampur CSV kontrak lama atau pengujian Ganache dengan hasil Sepolia revisi. Belum ada angka gas/latensi Sepolia revisi yang dilaporkan.

Alur sukses minimal memiliki **13 transaksi tulis**: 1 registrasi + 3 pengajuan + 2 penerimaan awal + 1 inspeksi Peritel + 5 suara + 1 penerimaan final. Membaca data, mengenkripsi dan memeriksa file tidak menulis transaksi blockchain. Deployment, role tambahan, sengketa dan percobaan ulang tidak masuk hitungan 13.

## Referensi

- Ethereum: https://ethereum.org/developers/docs/consensus-mechanisms/
- Jaringan: https://ethereum.org/developers/docs/networks/
- Remix: https://remix-ide.readthedocs.io/en/latest/run.html
- Vercel: https://vercel.com/docs/builds/configure-a-build
- Castro dan Liskov, PBFT: https://www.usenix.org/conference/osdi-99/practical-byzantine-fault-tolerance

## Identitas pengumpulan

Pradita University. Isi empat nama/NIM anggota, URL repositori publik, URL Vercel, alamat dan blok deployment baru serta tautan video sebelum dikumpulkan. Artikel laporan merupakan draft akademik; format jurnal tujuan dan data evaluasi jaringan perlu dilengkapi sebelum pengajuan jurnal.
