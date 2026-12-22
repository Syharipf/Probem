# Arsitektur Probem

Dokumen ini membantu tim engineering meninjau proposal AX-03. Desktop offline memakai Tauri 2, React/TypeScript untuk antarmuka, Rust untuk domain dan I/O, SQLite serta penyimpanan artefak terlingkup proyek. Web self-hosted adalah opsi terpisah dengan layanan untuk otoritas proyek dan kontrak domain yang sama. [Model proses Tauri](https://v2.tauri.app/concept/process-model/)

## Komponen dan batas kepercayaan

```mermaid
flowchart LR
  UI["React + TypeScript"] --> IPC["Command Tauri dengan izin minimum"]
  WEB["Klien web opsional"] --> API["API self-hosted"]
  IPC --> D["Domain Rust pada otoritas proyek"]
  API --> D
  D --> DB["SQLite dan audit per proyek"]
  D --> A["Penyimpanan artefak per proyek"]
  D --> Q["Antrean, scheduler, dan kuota"]
  Q --> S["Runner terisolasi"]
  S --> I["Karantina dan normalisasi"]
  I --> D
```

Domain memeriksa autentikasi, peran, project ID, epoch, dan state pada setiap command, termasuk pembacaan artefak dan ekspor. Jalankan renderer tanpa akses bebas ke filesystem atau shell. Akar artefak ditentukan server, referensi berupa ID, dan akses file memvalidasi akar serta menolak symlink atau path yang keluar. Upload melalui staging dengan batas ukuran. Setelah validasi dan penulisan blob berhasil, satu transaksi merekam metadata dan audit. Bersihkan blob staging yatim secara aman setelah crash.

Antrean menyimpan project ID, epoch, baseline dan digest konfigurasi saat job dibuat. Fair scheduling serta kuota global dan per proyek mencegah satu proyek menghabiskan slot. Runner terpisah dari domain, DB, dan penyimpanan akhir. Dokumen [plugin](plugins.md) menetapkan aturan runner.

## Transfer, backup, dan pemulihan

```mermaid
stateDiagram-v2
  [*] --> AktifSumber
  AktifSumber --> Dibekukan
  Dibekukan --> StagingTujuan
  StagingTujuan --> AktifSumber: abort sebelum pencabutan
  StagingTujuan --> SumberDicabut: cabut otoritas tulis secara durabel
  SumberDicabut --> AktifTujuan: aktivasi epoch berikutnya
  AktifTujuan --> Dibekukan: transfer balik eksplisit
```

1. Bekukan penulisan baru, tuntaskan atau batalkan job aktif, lalu buat bundle yang konsisten dari snapshot DB dan artefak yang dirujuk.
2. Pulihkan bundle di staging tujuan dan validasi skema, manifest, digest artefak, relasi, dan audit.
3. Cabut hak tulis sumber secara persisten, lalu serahkan bukti handoff satu kali untuk tujuan yang dituju. Aktifkan tujuan pada epoch berikutnya setelah bukti diverifikasi. Klien dan job dengan epoch lama menerima konflik.
4. Jika gagal sebelum pencabutan, hapus staging dan lanjutkan di sumber. Setelah pencabutan, ulangi handoff yang sama secara idempoten. Pemulihan ke sumber membutuhkan transfer balik eksplisit atau prosedur pemulihan yang memastikan tujuan telah difencing. Jika status tujuan tidak bisa dipastikan, tahan semua aktivasi.
5. Untuk restore biasa, validasi bundle di staging, uji baca, dan ganti direktori aktif secara atomik selama penulisan berhenti. Simpan salinan sebelumnya untuk rollback pra-aktivasi. Setelah ada penulisan pada hasil restore, rollback memerlukan keputusan administrator dengan rekonsiliasi data.

Rancangan mengasumsikan otoritas mempercayai mekanisme handoff yang tervalidasi dan dapat melindungi catatan pencabutan dari restore lama. Detail identitas, fencing, kunci, retensi serta target RPO/RTO perlu prototipe dan persetujuan. Backup mengecualikan nilai secret. Restore ke lokasi lain tetap staging sampai hak tulis sah. Lihat [kontrak](contracts.md).

## Fencing dan identitas otoritas R3

Registry fencing independen dari backup proyek menyimpan projectId, identitas authorityId terverifikasi, epoch, status dan transferId. Setiap mutasi termasuk commit job membutuhkan izin registry. Proposal memakai izin transaksi serial per proyek. Transfer menghentikan izin baru, menunggu transaksi aktif tuntas atau membuktikan sumber terisolasi, lalu mencabut sumber sebelum mengaktifkan tujuan. Jika registry atau bukti drain tidak tersedia, tolak tulis. Desktop lokal R1/R2 harus didaftarkan dan dibekukan sebelum transfer R3.

Handoff mengikat projectId, transferId, identitas sumber/tujuan, epoch lama/baru dan digest bundle. Hanya tujuan terdaftar boleh menerapkannya. Backup tidak dapat menurunkan epoch atau menghidupkan otoritas lama. Setelah tujuan aktif, pulihkan backup sumber pra-transfer hanya sebagai staging/read-only. Percobaan write menerima 409 authority_stale. Pemulihan registry wajib membuktikan epoch tertinggi dan fencing lama sebelum aktivasi. Mekanisme autentikasi dan penyimpanan registry linearizable masih perlu keputusan desain.
