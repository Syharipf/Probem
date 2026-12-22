> **Arsip Supabase.** Untuk versi saat ini, gunakan [Probem Host](hosting.md).

# Probem di Cloudflare Pages

Build web membuka **Shared projects** saat pengunjung masuk ke halaman utama. Pemilik tetap mengelola proyek dan menerbitkan laporan lewat desktop. Berkas SQLite, token MCP, dan lampiran lokal tidak diperlukan di server.

## Memperbarui deployment Probem

[probem.syharipf.my.id](https://probem.syharipf.my.id/) menggunakan Direct Upload. Di Supabase Auth, gunakan Site URL `https://probem.syharipf.my.id` dan tambahkan `https://probem.syharipf.my.id/?shared` ke Redirect URLs. Tautan undangan dari `probem.pages.dev` diarahkan ke domain ini. Push ke GitHub menjalankan CI. Untuk menerbitkan build baru dari komputer yang memiliki akses Cloudflare dan konfigurasi Supabase di `.env.local`, jalankan perintah berikut.

```sh
bun install --frozen-lockfile
bun run build:pages
bunx wrangler@4.168.0 pages deploy dist --project-name probem --branch main
```

Upload hanya isi `dist/`. Jangan menjalankan build desktop di antara build Pages dan upload karena proses itu juga menulis ulang `dist/`.

## Hubungkan GitHub untuk proyek Pages baru

1. Selesaikan [penyiapan Supabase](cloud.md), termasuk keempat migrasi SQL.
2. Di **Workers & Pages**, buat proyek Pages dengan integrasi Git dan pilih `Syharipf/Probem`. Gunakan pengaturan berikut.

| Pengaturan | Nilai |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Root directory | Root repositori |
| Build command | `bun install --frozen-lockfile && bun run build:pages` |
| Build output directory | `dist` |
| BUN_VERSION | `1.4.4` |
| NODE_VERSION | `22.16.0` |

3. Atur `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` di lingkungan Production. Gunakan URL proyek tanpa garis miring di akhir dan kunci publishable. Semua nilai `VITE_*` yang dipakai aplikasi dapat dibaca pengunjung. Jangan masukkan kunci service role, kata sandi database, atau rahasia OAuth.
4. Nonaktifkan build Preview bila belum memiliki proyek Supabase pengujian terpisah. Build Pages berhenti jika konfigurasi Supabase tidak valid.
5. Pilih **Save and Deploy**. Di Supabase Auth, tetapkan Site URL ke alamat HTTPS hasil deploy dan tambahkan `https://<nama-proyek>.pages.dev/?shared` ke Redirect URLs. Pertahankan callback desktop yang sudah dipakai. Saat menggunakan domain sendiri, daftarkan juga URL domain tersebut dengan akhiran `/?shared`.

## Verifikasi

Salin `.env.example` ke `.env.local` jika belum ada, isi nilainya, lalu jalankan `bun run build:pages`. Vite menghasilkan [aturan header Pages](https://developers.cloudflare.com/pages/configuration/headers/) di `dist/_headers` untuk membatasi koneksi ke proyek Supabase yang dikonfigurasi.

Setelah deploy, periksa header dengan `curl -I https://<nama-proyek>.pages.dev/`. Pastikan halaman utama membuka login, pengguna undangan bisa melihat laporan, dan pengguna lain tidak bisa membacanya. Terbitkan perubahan dari desktop dan pastikan versi terbaru muncul di browser. Lakukan build ulang setelah mengganti variabel lingkungan.
