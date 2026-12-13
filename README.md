# JejakPangan untuk Vercel

Frontend statis untuk kontrak JejakPanganQuorum pada Ethereum Sepolia. Tidak membutuhkan Docker, PHP, Apache, MySQL, atau npm untuk deployment frontend. MetaMask dan koneksi internet tetap diperlukan untuk transaksi.

## Arsitektur

Vercel menyajikan HTML/CSS/JavaScript dari folder public. ethers.js berkomunikasi dengan provider MetaMask dan RPC Sepolia. Smart contract menjalankan registrasi, pengajuan, voting, penerimaan, sengketa dan pembatalan. Dokumen dienkripsi di browser, diunduh sebagai .jpb, dan dibagikan pengguna di luar blockchain. Hosting tidak menyediakan penyimpanan dokumen otomatis.

Sepolia chain ID: 11155111. Konsensus jaringan: Proof of Stake Ethereum. Tujuh anggota adalah wallet pemeriksa aplikasi, dengan 5 persetujuan untuk membuka penerimaan dan 3 penolakan untuk menutup pengajuan. Protokol PBFT jaringan belum diimplementasikan.

## Deployment yang sudah dikonfigurasi

- Kontrak: 0xD5CDF8410f8b954E997EC2C165Ee7ed114145dF7
- Blok deployment: 12321102, berdasarkan receipt Remix pada screenshot pengguna.
- Source kontrak: contracts/JejakPanganQuorum.sol.
- Pengaturan source: Solidity 0.8.34, optimizer 200, Cancun, viaIR nonaktif.

Paket ini menggunakan kontrak yang sudah dideploy pengguna. Tidak perlu deploy ulang. Identitas komite dibaca dari kontrak sesudah koneksi. Paket ini belum dipublikasikan ke Vercel dan tidak mengklaim verifikasi bytecode independen.

## Deploy lewat GitHub dan Vercel

1. Buat repositori GitHub publik untuk kelompok, lalu unggah seluruh isi folder ini. Pastikan vercel.json dan folder public berada langsung di root repo.
2. Login Vercel dengan GitHub, pilih Add New > Project, lalu Import repo tersebut. Gunakan akun/paket Hobby untuk proyek tugas nonkomersial sesuai ketentuan Vercel.
3. Framework Preset: Other. Root Directory: root repo. Build Command dan Install Command kosong. Output Directory: public. vercel.json sudah menetapkan konfigurasi tersebut.
4. Klik Deploy. Buka domain produksi .vercel.app sesudah berhasil.
5. Di domain tersebut, hubungkan MetaMask dengan jaringan Sepolia. Izinkan tujuh akun melalui Hubungkan akun demo. Izin akun localhost tidak otomatis berlaku untuk domain Vercel.
6. Periksa bahwa alamat kontrak benar dan tujuh anggota muncul. Jalankan transaksi dari UI, lalu simpan hash dan bukti demo.

## Penggunaan

Pilih Koperasi, registrasikan batch dengan ID baru dan paket bukti. Ajukan pengiriman ke Logistik, lalu gunakan paket .jpb pengajuan yang sama untuk pemeriksaan tiap anggota. Setelah lima persetujuan, penerima memeriksa bukti/kondisi/jumlah dan menerima. Ulangi pengajuan dan kuorum baru untuk Distributor dan Peritel. Tiga penolakan pada proposal terpisah menutup pengajuan tanpa memindahkan custody.

Setiap akun penandatangan memerlukan SepoliaETH. Transaksi tetap perlu konfirmasi MetaMask. Data blockchain tetap berada di kontrak yang sama, sedangkan catatan CSV, akun pilihan dan konfigurasi lokal tidak berpindah dari localhost. Dokumen dan kata sandi juga perlu disiapkan kembali oleh pengguna.

## Struktur

- public/index.html: antarmuka, hasil konversi dari index.php yang hanya mempunyai deklarasi PHP.
- public/app.js: alur dan tampilan.
- public/chain.js: koneksi wallet, pembacaan state, dan transaksi.
- public/quorum.js: pemeriksa, konfigurasi dan suara.
- public/evidence.js: enkripsi dan hash bukti.
- public/metrics.js: pengukuran transaksi dan ekspor CSV.
- public/vendor/: ethers.js lokal dan lisensinya.
- contracts/: source kontrak dan input compiler.
- vercel.json: konfigurasi hosting statis.

Folder simulasi PHP, bukti pengguna, private key dan Docker tidak disertakan. Perubahan source frontend di public dapat dideploy kembali melalui commit GitHub.

## Pengumpulan

Isi empat nama/NIM dan kontribusi dengan bukti commit aktual. Cantumkan URL repo publik, URL produksi, tautan video dan hash transaksi. Jika memakai PPT/laporan versi XAMPP, jelaskan bahwa deployment online menyajikan frontend melalui Vercel, sementara smart contract dan proses MetaMask tetap sama.

Referensi: https://vercel.com/docs/builds/configure-a-build dan https://vercel.com/docs/plans/hobby.
