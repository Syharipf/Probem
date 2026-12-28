# Probem Host

Lihat [Login dan hak akses proyek](access.md) untuk sesi lintas proyek, penugasan peran, dan persetujuan.

Desktop dan server membaca file `.probem/workspace.sqlite` yang sama. Komputer pemilik harus menyala dan server harus berjalan. Saat hosting melalui tombol desktop, biarkan Probem terbuka. Server CLI dapat berjalan sendiri. Buat backup sebelum mengubah akses proyek.

## Mulai dari desktop

1. Di desktop, buka folder proyek. Pilih **Akun → Host workspace → Start Server**. Pemilik proyek Personal bisa langsung memulai. Jika proyek sudah memakai kata sandi, masuk sebagai `lead`.
2. Setelah **Server online**, pilih **Viewer**, **Developer**, atau **Tester** lalu klik **Create invite link**. Salin dan kirim satu tautan berbeda per orang lewat kanal pribadi. Orang pertama yang menekan **Join workspace** dan berhasil masuk mendapat role yang dipilih. Tautan kedaluwarsa setelah 24 jam.
3. Halaman awal [Probem](https://probem.syharipf.my.id/) menampilkan formulir username dan kata sandi. Tamu membuka tautan undangan untuk menampilkan formulir khusus undangan. Tekan **Join workspace** untuk memakai undangan. Di browser pribadi, centang **Resume on this trusted browser** sebelum bergabung agar sesi bisa dilanjutkan hingga delapan jam sejak bergabung. Jika browser ditutup sebelum membuat passkey, buka alamat proyek tanpa token di browser tersebut. Jika tidak mencentang opsi tadi, sesi kedaluwarsa, atau memakai browser lain, minta host mencabut akses lama dan membuat tautan baru. **My profile** menyimpan nama tampilan di proyek. Nama tampilan dipilih sendiri dan tidak memverifikasi identitas.
4. Di [domain tim](https://probem.syharipf.my.id/), pilih **Create passkey** setelah bergabung, lalu konfirmasi dengan PIN atau biometrik. Anggota lama dapat mendaftarkan passkey selama akses lamanya masih aktif. Saat kembali, pilih **Use passkey** di browser yang mendukung pengelola kredensial tersebut. Keanggotaan berlaku sampai dicabut melalui **Host workspace → Revoke**. Keluar mengakhiri sesi tanpa menghapus passkey. Pengelola kredensial dapat menyinkronkan passkey ke perangkat lain. Tanpa passkey, undangan baru hanya membuka sesi sementara. Pilih **My profile → Create passkey** sebelum menutup halaman bila sebelumnya memilih **Not now**. Jika passkey hilang, cabut akses lama dan kirim undangan baru.
5. Tutup panel untuk tetap bekerja. **Stop Server** atau keluar dari aplikasi menutup akses web. Satu folder bisa aktif pada domain tim dalam satu waktu. Akun lokal dengan kata sandi tetap tersedia di **Team access** bila diperlukan.

Tombol desktop memerlukan `cloudflared` dan kunci registrasi di `~/.config/probem/host.key` milik pengguna desktop. Simpan kunci ini di luar repositori dan jangan bagikan kepada anggota. Kunci harus sama dengan secret Pages `PROBEM_HOST_KEY`. Server mendaftarkan alamat Quick Tunnel ke Pages melalui `/connection`. Cloudflare KV menyimpan alamat tunnel selama 30 menit dan host memperbaruinya setiap 10 menit. Perubahan alamat bisa memerlukan waktu untuk tersebar. Apabila server berhenti mendadak, entri lama bisa bertahan sampai kedaluwarsa, tetapi tunnel yang sudah ditutup tidak melayani permintaan.

## MCP dari web

Buka [panduan MCP web](mcp.md#mulai-dari-web) untuk menghubungkan klien AI. Perbarui aplikasi host dan deploy Pages beserta `functions/mcp.js` agar alamat `/mcp` meneruskan permintaan ke tunnel aktif. Untuk backend tetap, pastikan proxy meneruskan POST ke `/mcp` beserta header `Authorization` dan `MCP-Protocol-Version` tanpa mencatat token.

## Alternatif terminal untuk akses lokal

Dari repositori Probem dengan dependensi desktop dan Bun yang sudah terpasang, jalankan perintah berikut. Ganti path dengan folder induk `.probem`.

```sh
bun run host --project "/home/syharipf/Projects/Portal Satu Data/QA"
```

Buka [Probem lokal](http://127.0.0.1:4780/). Login dengan username dan kata sandi proyek. Akun Google, email, undangan, catatan, dan data yang hanya ada di Supabase tidak dipindahkan. Tidak perlu menjalankan migrasi SQL untuk Host.

## Alternatif terminal untuk URL sementara

Hentikan server lokal dengan Ctrl+C sebelum menjalankan ulang. Dengan `cloudflared` terpasang, opsi berikut membuka halaman login publik melalui Cloudflare Quick Tunnel.

```sh
bun run host --project "/home/syharipf/Projects/Portal Satu Data/QA" --tunnel
```

Bagikan **Team URL** dari terminal secara privat. Sampaikan kata sandi melalui kanal terpisah. Alamat sementara berubah setiap tunnel dimulai ulang. Tekan Ctrl+C untuk menutup akses. Tanpa opsi tunnel, server hanya mendengarkan di `127.0.0.1:4780`. Jangan meneruskan port HTTP langsung ke internet.

Untuk beberapa proyek, tambahkan `--project ujiksr="/home/syharipf/Projects/UjiKSR"`. Siapkan akses untuk setiap folder secara terpisah. URL proyek tambahan berakhiran `/?project=ujiksr`. Setiap proyek memeriksa login secara terpisah.

## Deploy ulang domain tim

Gunakan `bun run build:pages` lalu `bunx wrangler pages deploy dist-pages --project-name probem --branch main` dari root repositori. Sertakan folder `functions/` dan binding `HOSTS` di `wrangler.jsonc`. Biarkan `VITE_PROBEM_SERVER_URL` kosong untuk registrasi otomatis. URL sementara dari CLI tanpa registrasi tidak mengubah domain tim.

## Alternatif tunnel tetap

Untuk satu domain, arahkan hostname pada tunnel HTTPS yang dikelola sendiri ke `http://127.0.0.1:4780` dan jalankan Host dengan `--origin https://probem.example.org`. Server sudah menyajikan UI. Pastikan proxy meneruskan WebSocket di `/live`, HTTP di `/api/*`, dan tidak menyimpan respons dalam cache.

Untuk mempertahankan frontend Cloudflare Pages pada domain terpisah, arahkan hostname backend ke tunnel tetap dan gunakan kedua origin tepercaya berikut. Sesuaikan domain sebelum menjalankan.

```sh
bun run host --project "/path/to/QA" --origin https://api.example.org --origin https://probem.example.org
VITE_PROBEM_SERVER_URL=https://api.example.org bun run build:pages
```

Deploy `dist-pages/` ke Pages. Dengan variabel tersebut, browser menghubungi backend tetap secara langsung. Pages statis saja tidak menyediakan backend. Alamat API harus HTTPS tanpa path atau garis miring penutup.

## Perilaku sinkronisasi

- Server memeriksa versi SQLite setiap detik untuk sesi web aktif dan mengirim nomor versi lewat WebSocket. Browser mengambil data terbaru setelah perubahan, memeriksa ulang saat tab aktif, dan memeriksa versi lewat HTTP setiap 1,5 detik jika WebSocket terputus. Desktop mode tim yang aktif memeriksa versi lokal setiap 1,5 detik.
- Saat ada draf, selesaikan atau salin draf dahulu. Jika versi sudah berubah, simpan ulang berdasarkan versi terbaru. Penulisan versi lama ditolak. Browser mencoba menyambung kembali saat jaringan pulih. Memuat ulang tab yang sama mempertahankan sesi selama token masih berlaku dan alamat server tetap sama. Browser menyimpan token sesi di penyimpanan tab tanpa menyimpan kata sandi. Sesi web berakhir saat keluar, server dimulai ulang, atau setelah delapan jam.
- Data STLC yang tersimpan dapat dibaca anggota proyek. Periksa teks manual untuk informasi sensitif. File lampiran, bukti otomatis mentah, riwayat lokal, token, skrip, variabel, dan konfigurasi endpoint tetap di perangkat pemilik. Eksekusi lokal dan keputusan rilis tetap melalui desktop.
- Uji dengan membuka **Analysis → Requirements → Details** di browser dan menyimpan requirement baru di desktop. Judul baru akan muncul tanpa publikasi manual. Untuk menghentikan akses anggota, hapus akun dari **Team access**.
