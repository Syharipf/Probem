> **Arsip Supabase.** Untuk versi saat ini, gunakan [Probem Host](hosting.md).

# Berbagi proyek Probem

Probem desktop membagikan salinan laporan STLC per proyek. Penerima bisa melihat waktu publikasi, versi, progres, hambatan, dan enam tahap pengujian. Perubahan lokal baru terlihat setelah pemilik memilih **Review update → Publish update**. Tombol **Refresh** memuat versi terbaru yang sudah dipublikasikan.

## Akses web dan pembaruan

Setelah migrasi berbagi proyek, jalankan [migrasi Realtime](https://github.com/Syharipf/Probem/blob/88c3e2cb9497033f7603ea9f9ed208ddf1956d4c/supabase/migrations/20261222000200_realtime_signals.sql) satu kali. Periksa publikasi `supabase_realtime` untuk tabel `public.probem_signals`. Hanya revisi milik pengguna yang dapat dibaca. Saat sinyal diterima, aplikasi memuat ulang data melalui RPC yang memeriksa hak akses.

Untuk web, isi `.env.local` dengan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`. Jalankan `bun run web`, lalu buka [Shared projects](http://127.0.0.1:4173/?shared). Tambahkan URL itu ke Redirect URLs di Supabase. Web memakai sesi per tab. Browser menerima perubahan lewat WebSocket dan memeriksa revisi tiap 30 detik. Desktop memeriksa revisi tiap lima detik saat panel berbagi terbuka.

Untuk akses perangkat lain, gunakan hosting HTTPS dengan isi folder `dist/` saja dan daftarkan URL HTTPS tujuan dengan akhiran `/?shared`. Terapkan header keamanan seperti pada `vite.config.ts` di hosting. Jangan publikasikan server pengembangan, folder repositori, atau database lokal.

## Penyiapan Supabase

1. Terapkan [migrasi akses proyek](https://github.com/Syharipf/Probem/blob/88c3e2cb9497033f7603ea9f9ed208ddf1956d4c/supabase/migrations/20261222000100_project_sharing.sql) satu kali di proyek Supabase khusus Probem. Skrip pengujian lokal tersedia di [revisi yang diarsipkan](https://github.com/Syharipf/Probem/blob/88c3e2cb9497033f7603ea9f9ed208ddf1956d4c/supabase/tests/sharing.sh) dan memerlukan PostgreSQL.
2. Aktifkan [email dan kata sandi](https://supabase.com/docs/guides/auth/passwords) serta konfirmasi email. Atur Site URL untuk halaman tujuan setelah verifikasi. Setelah mengonfirmasi, pengguna kembali ke Probem untuk masuk.
3. Untuk [Google OAuth](https://supabase.com/docs/guides/auth/social-login/auth-google), daftarkan callback yang ditampilkan oleh Supabase pada klien OAuth Google. Masukkan Client ID dan Client Secret di pengaturan provider Google di Supabase.
4. Tambahkan `http://127.0.0.1:42873/auth/callback` ke [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) Supabase. Probem menjalankan browser sistem dan menunggu callback pada alamat loopback ini selama maksimal 150 detik.
5. Tetapkan dua variabel publik di lingkungan build sebelum menjalankan desktop. Ganti placeholder berikut dengan nilai dari proyek tersebut.

```sh
export PROBEM_SUPABASE_URL="https://PROJECT_REF.supabase.co"
export PROBEM_SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."
bun run tauri dev
```

Jangan memasukkan service role, secret key, kata sandi database, atau Google client secret ke aplikasi. Sesi cloud disimpan di memori hingga kedaluwarsa atau aplikasi ditutup. Masuk ulang jika diperlukan. Tanpa konfigurasi, proyek lokal tetap dapat digunakan.

## Mengundang anggota

Di menu akun kanan atas, pilih **Sign in**. Masuk menggunakan Google atau email yang terverifikasi. Dari folder aktif, gunakan **Team access → Invite member**. Untuk proyek lokal dengan login, publikasi dari UI tersedia bagi QA Lead. Periksa nama proyek dan pratinjau laporan sebelum memilih **Publish as owner**. Judul disembunyikan secara bawaan. Lampiran, skrip, bukti mentah, dan file sumber tetap lokal.

### Undangan melalui tautan

Jalankan [migrasi tautan undangan](https://github.com/Syharipf/Probem/blob/88c3e2cb9497033f7603ea9f9ed208ddf1956d4c/supabase/migrations/20261222000400_invite_links.sql) sekali setelah migrasi sebelumnya. Untuk instalasi desktop dengan domain web sendiri, tetapkan `VITE_PUBLIC_WEB_URL` saat build. Nilai bawaan adalah `https://probem.syharipf.my.id`.

Di proyek bersama, Owner memilih **Invite link**, memilih peran, lalu menekan **Create link → Copy link**. Salin sebelum menutup panel. Satu tautan berlaku 24 jam untuk satu akun terverifikasi. Siapa pun yang memperoleh tautan bisa mengambil peran tersebut terlebih dahulu. Bagikan secara pribadi. Gunakan **Revoke link** untuk membatalkan undangan yang belum dipakai atau cabut akses anggota jika sudah bergabung.

Penerima membuka tautan, masuk di tab yang sama, memeriksa nama proyek dan peran, lalu memilih **Join project**. Menutup pratinjau tidak menghabiskan tautan. Anggota aktif tidak dapat mengubah peran lewat tautan. Bila ada undangan email yang masih tertunda di proyek yang sama, selesaikan terlebih dahulu.

### Undangan melalui alamat email

Untuk membatasi undangan ke satu alamat tertentu, pilih **Email invitation**. Pilih alamat email dan peran anggota. Undangan muncul di aplikasi tanpa pengiriman email undangan. Penerima masuk dengan alamat tersebut, membuka **Shared with me → Invitations**, lalu memilih **Accept** atau **Decline**. Tautan folder dengan proyek cloud disimpan di perangkat pemilik per akun.

| Peran cloud | Hak tambahan setelah membaca laporan |
|---|---|
| Owner | Memperbarui laporan, mengelola undangan, mencabut akses, menulis semua jenis catatan, menghentikan pembagian |
| QA Lead | Menulis catatan tinjauan |
| Tester | Menulis catatan pengujian |
| Developer | Menulis catatan perbaikan |
| Viewer (PM / PO) | Hanya membaca |

Catatan dapat dibaca semua anggota. Hindari kredensial dan informasi sensitif. **Stop sharing** menghapus salinan cloud beserta keanggotaan dan catatan. Hak cloud terpisah dari akun folder lokal dan [token MCP](mcp.md).

## Kolaborasi lintas perangkat

Sesudah kedua migrasi di atas, jalankan [migrasi hybrid](https://github.com/Syharipf/Probem/blob/88c3e2cb9497033f7603ea9f9ed208ddf1956d4c/supabase/migrations/20261222000300_hybrid.sql) sekali melalui SQL Editor. Gunakan build desktop dan web yang baru. Proyek yang sudah dibagikan tetap memakai undangan dan peran semula.

1. Pemilik membuka proyek QA di desktop dan menerbitkan laporan setelah memeriksa pratinjau. Pastikan tahap Execution menyertakan defect untuk revisi aktif.
2. Anggota masuk dengan email yang diundang dan menerima undangan melalui **Shared with me**. Browser atau desktop bisa membuka proyek tanpa folder QA.
3. Buka **Live defects** untuk memperbarui status. Developer, Tester dan Owner dapat melanjutkan satu tahap hingga **Ready for retest** dan mengirim bukti. Hanya Tester dan Owner yang dapat mencatat hasil retest dengan keterangan. Hasil gagal membuka kembali defect.
4. **Recent activity and evidence** menampilkan 100 pembaruan terbaru. Semua anggota dapat melihat teks dan screenshot yang sengaja dikirim. Gambar PNG, WebP atau JPEG hingga 10 MiB dikonversi ke JPEG maksimal 1920 piksel pada sisi terpanjang dan 1 MiB. Data disimpan dalam tabel privat PostgreSQL. Hapus informasi sensitif sebelum berbagi. **Stop sharing** menghapus riwayat dan gambar untuk semua anggota.

Pembaruan cloud memicu refresh melalui sinyal Realtime. Versi lama ditolak jika dua orang menulis bersamaan. Status live mengikuti ID defect, revisi, kasus, attempt dan retest yang dipublikasikan. Versi baru dari laporan lokal tidak menimpa progres cloud untuk referensi yang sama. Perubahan pada referensi tersebut memulai status dari laporan yang baru.

Laporan STLC tetap berupa snapshot yang dipilih pemilik. Bukti cloud dan status live tidak mengubah SQLite, perhitungan kelulusan, atau persetujuan rilis desktop. Catat hasil resmi di desktop sebelum membuat keputusan rilis. Berkas lokal, token lokal, dan skrip tidak disalin otomatis ke cloud.

Untuk penggunaan AI tanpa folder lokal, lihat [MCP cloud](mcp.md#mcp-cloud).
