# MCP untuk proyek pribadi dan tim

## Mulai dari web

1. Masuk ke proyek dan buka **Project Settings → MCP**. Komputer host harus tetap menjalankan server. Klien AI tidak memerlukan folder proyek atau aplikasi desktop.
2. Pilih **Token lifetime** lalu klik **Issue read-only token**. Jika perlu menulis, QA Lead, Tester dan Developer dapat mencentang **Allow write access for this token** sebelum menerbitkan token. Batas tiap peran tercantum di bawah.
3. Pilih **Streamable HTTP** di klien MCP. Salin **Server URL** persis seperti yang tampil, termasuk parameter proyek jika ada. Di domain tim, alamat proyek utama adalah `https://probem.syharipf.my.id/mcp`. Gunakan HTTPS untuk akses jarak jauh.
4. Simpan token di pengelola rahasia klien dan kirim sebagai header `Authorization: Bearer <token>`. **Copy configuration** hanya menyalin alamat dan jenis koneksi. Klien harus mendukung token Bearer kustom. Jangan masukkan token ke URL.
5. Coba `probem_overview`. Gunakan **Revoke my token** untuk memutus akses klien. Menerbitkan ulang token web membatalkan token web sebelumnya untuk akun dan proyek yang sama. Token desktop tetap terpisah.

Untuk token MCP dan **CI import token**, pilih **1 day** (bawaan), **1 week**, **1 month** (30 hari), **3 months** (90 hari), **6 months** (180 hari), **1 year** (365 hari), atau **Custom**. Pada **Custom**, isi **Amount** dengan bilangan bulat positif dan pilih **Unit**. Batasnya 525.600 menit, 8.760 jam, atau 365 hari. Pilihan setiap kartu berlaku terpisah dan baru diterapkan saat Anda menerbitkan atau mengganti token. Semua token memiliki tanggal kedaluwarsa.

Token lama tanpa tanggal kedaluwarsa atau melewati batas satu tahun dianggap kedaluwarsa saat dipakai, jadi terbitkan token baru. Token tamu sementara berakhir paling lambat saat akses sementara habis. Mendaftarkan passkey tidak memperpanjang token yang sudah terbit. Pencabutan keanggotaan, penghapusan akun, atau perubahan kata sandi membatalkan akses terkait.

## Mulai dari desktop

Satu proses MCP mengakses satu proyek Probem melalui STDIO. Mode bawaan hanya mengizinkan pembacaan.

Di **Project Settings → MCP**, pilih izin, buat token, lalu klik **Copy configuration**. Gabungkan entri server ke `mcpServers` di konfigurasi JSON klien. Untuk pengaturan manual, pilih STDIO lalu masukkan `command` dan setiap argumen dalam `args` secara terpisah. Klien harus bisa menjalankan Probem dan mengakses folder proyek. Setelah koneksi dimulai ulang, minta asisten menampilkan daftar tool Probem.


Akses baca aktif secara bawaan. Untuk mengizinkan penulisan, pilih **Include write access in configuration** sebelum menyalin. Menyalin teks tidak mengubah konfigurasi klien. Jika server sudah terdaftar, perbarui entri yang ada untuk mengubah hak akses.

## Token desktop untuk proyek pribadi dan tim

Semua koneksi, termasuk Personal dan akses baca, wajib memakai token. Setelah memperbarui Probem, hentikan proses MCP lama, buka ulang desktop versi baru, lalu terbitkan token baru. Token lama tidak berlaku pada versi ini.

Untuk proyek tim, masuk dengan akun lokal pemilik token. Di **Project Settings → MCP**, pilih cakupan lalu klik **Issue read-only token** atau **Issue write token**. Gunakan **Copy token** dan simpan sebagai `PROBEM_MCP_TOKEN` di lingkungan proses server MCP untuk proyek ini saja. Gunakan pengelola rahasia klien dan hindari variabel global lintas proyek. Pilihan **Token lifetime** sama seperti di web. Waktu kedaluwarsa ditampilkan dalam zona waktu perangkat. Mengubah isian tidak memperpanjang token yang sudah terbit. Penerbitan ulang menggantikan token sebelumnya. **Revoke my token**, penghapusan akun, dan penggantian kata sandi membatalkan token yang terkait. Jangan tempel token ke chat, argumen CLI, atau repositori.

Untuk proyek tim, konfigurasi desktop menambahkan `--team`. Tambahkan `--write` hanya bila token mengizinkan penulisan. Setiap panggilan alat mengikuti izin peran token dan cakupan yang diberikan saat token diterbitkan.

## Berganti peran sebagai Installation owner

Saat Anda mengganti **Active role**, token MCP yang sudah ada tetap sama dan masa berlakunya tetap. Perubahan hanya berlaku untuk akun dan proyek itu pada kanal yang sedang digunakan. Token desktop (stdio) dan web (Streamable HTTP) terpisah, begitu pula token proyek lain. Peran MCP terakhir tetap berlaku setelah keluar, masuk kembali, atau memulai ulang aplikasi.

Di **Project Settings → MCP**, periksa **MCP role** untuk melihat peran token yang berlaku. Jika peran sesi berbeda, pilih **Apply current role to MCP** untuk menerapkan peran sesi tanpa mengganti token. Tindakan ini dapat mengaktifkan kembali akses tulis. Misalnya, saat Anda beralih ke Viewer, token tulis hanya dapat membaca. Saat Anda beralih lagi ke Tester, token yang sama dapat kembali menulis sesuai izin Tester. Token baca tetap hanya dapat membaca dalam semua peran. Untuk mengubah cakupan atau masa berlaku, terbitkan token pengganti.

Token impor CI terpisah. Untuk menerbitkannya sebagai Installation owner, gunakan peran Installation owner di desktop.

## Hak akses MCP web dan desktop

| Akun | Akses tulis MCP |
|---|---|
| Installation owner, QA Lead | Semua alat MCP, termasuk seluruh akses Tester dan Developer |
| Viewer | Hanya baca |
| Product Manager | Hanya baca. Dapat menerbitkan token baca untuk dirinya sendiri; akses tulis tidak tersedia |
| Developer | Hanya `probem_transition_defect` dengan `id` dan `version`. Satu langkah per permintaan dari Open atau Reopened ke Triaged, Fixing, lalu Ready for Retest |
| Tester | Requirement, acceptance criteria, planning, kasus uji, environment dan hasil manual sesuai batasan baseline |
| Personal | Alat tulis yang sama dengan Tester dengan token Personal yang mengizinkan penulisan |

Semua role bisa membaca ringkasan, skema, daftar data, detail requirement dan closure. Tester dan QA Lead dapat mencatat hasil retest. Tidak ada akses persetujuan rilis melalui MCP. Izin ini berlaku untuk operasi melalui Probem. Batasi juga akses langsung klien AI ke file SQLite dan terminal lewat izin sistem operasi. Undangan cloud tidak memberikan akses ke MCP lokal.

## Persiapan STDIO

1. Buka folder di aplikasi desktop dan pastikan proyek dapat dimuat. Pilih folder yang berisi `.probem/project.json` dan `.probem/workspace.sqlite`. Workspace sementara tidak didukung.
2. Gunakan executable dari build tepercaya. Untuk membangun versi pengembangan, siapkan [dependensi desktop](../README.md#menjalankan-desktop), lalu jalankan perintah berikut di root repositori.

```sh
bun install --frozen-lockfile
cargo build --manifest-path src-tauri/Cargo.toml
```

Pada Linux, executable hasil build ada di `src-tauri/target/debug/probem`. Gunakan jalur absolut executable dan proyek pada konfigurasi klien. Berikut perintah yang akan dijalankan klien.

```sh
/opt/probem/probem mcp --project "/home/user/Projects/Checkout QA"
```

Setelah variabel token tersedia, jika dijalankan di terminal, proses menunggu pesan protokol pada stdin. Klien dapat memulai proses ini sendiri. Untuk proyek kedua, buat entri server lain dengan nama, jalur, dan token berbeda. Token terikat ke lokasi database. Jika folder dipindah atau disalin, terbitkan token di lokasi baru. Peralihan mode Personal dan tim membatalkan token proyek.

## Contoh konfigurasi `mcpServers`

```json
{
  "mcpServers": {
    "probem-checkout": {
      "command": "/opt/probem/probem",
      "args": ["mcp", "--project", "/home/user/Projects/Checkout QA"]
    }
  }
}
```

Ganti kedua jalur contoh sebelum menyimpan. Jalur yang mengandung spasi tetap satu argumen. Pada Windows, gunakan executable `.exe` dan gandakan karakter garis miring terbalik dalam string JSON.

## Cek koneksi dan hak akses

Buka sesi baru dan minta klien menggunakan `probem_overview` untuk membaca versi serta ringkasan proyek. Pastikan proyek yang dimaksud sudah benar sebelum mengaktifkan penulisan. Periksa kontrak alat yang tersedia melalui `tools/list`.

| Alat baca | Masukan | Kegunaan |
| --- | --- | --- |
| `probem_get_schema` | `{"section":"techniques"}` | Pilihan resmi, tipe, batas, relasi dan field wajib. Gunakan `{}` untuk seluruh definisi yang tersedia. |
| `probem_overview` | `{}` | Ringkasan proyek dan versi data |
| `probem_list` | `{"section":"requirements","offset":0,"limit":20}` | Meninjau satu bagian secara bertahap |
| `probem_requirement_details` | `{"id":1}` | Meninjau deskripsi, kriteria penerimaan, kasus terkait dan hasil yang diharapkan |
| `probem_closure` | `{}` | Memeriksa metrik dan keputusan yang sudah tercatat |

Nilai `section` meliputi `requirements`, `cases`, `attempts`, `defects`, `environments` dan delapan bagian Planning di bawah. `offset` dimulai dari 0. Batas bawaan 20 baris dan rentang `limit` 1–50.

## Menambahkan data dengan izin tulis

Untuk konfigurasi manual, tambahkan `"--write"` sebagai argumen terakhir executable dan mulai ulang server hanya jika klien dipercaya untuk mengubah proyek. Hapus argumen itu dan mulai ulang untuk kembali ke mode baca. Gunakan proyek percobaan saat pertama mencoba.

Semua operasi tulis membutuhkan `version` terkini dari `probem_overview`. Setelah menulis, baca ulang versi sebelum perubahan berikutnya. Jika ada konflik, muat ulang data dan periksa perubahan terlebih dahulu agar tidak membuat duplikat. Baseline yang disetujui melindungi requirement, Planning, kasus uji, dan Environment. Hasil manual masih bisa ditambahkan setelah Readiness dikonfirmasi sampai keputusan ditandatangani. Retest bisa menutup atau membuka kembali defect yang menunggu retest. Klik **Refresh project data** di halaman MCP untuk melihat hasil penyimpanan terbaru di desktop.

| Tahap | Alat | Masukan selain `version` |
| --- | --- | --- |
| Analysis | `probem_add_requirement` | `title`, opsional `description`, `priority`, `kind`, `module`, `category`, `feature`, `source`, `sourceType`, `assignee`, `tags` |
| Analysis | `probem_update_requirement` | `id` aktif dan minimal satu field di atas. `tags` menggantikan seluruh daftar. |
| Analysis | `probem_add_acceptance_criterion` | `id` requirement dan `text` kriteria penerimaan |
| Planning | `probem_add_planning` | `section` dan `row` untuk menambahkan satu baris |
| Development | `probem_add_case` | `req` berupa ID requirement, `title`, `key`, `expected`, `gate` (`mandatory`, `optional`, `latency`), opsional `steps` dan `preconditions` |
| Environment | `probem_add_environment` | `title`, `notes`, opsional `owner`, `status` |
| Execution | `probem_record_manual` | `case` berupa ID kasus, `status` (`pass`, `fail`, `blocked`, `skipped`) dan `evidence` berdasarkan pengujian aktual |

Sebelum menulis, periksa `probem_get_schema`. Bagian `sections` menjelaskan field dan relasi. Untuk Planning, periksa `options`, `required`, dan `requiredWhen`. Nilai dropdown lama tetap dapat dipertahankan. Untuk risiko, gunakan ID requirement dan risiko dari `probem_requirement_details` dalam format `1:2`. Bagian `inputs` memuat kontrak alat tulis. Jika `writeTools` kosong, gunakan desktop. Sesi baca saja tetap dapat melihat kontrak tetapi tidak dapat menulis. Gunakan `configuration` untuk skema environment.

Planning mendukung `resources`, `schedule`, `deliverables`, `types`, `techniques`, `quality`, `mitigation`, dan `criteria`. Setiap nilai dalam `row` berupa string. Contoh argumen untuk `probem_add_planning` ketika versi yang terbaca adalah 3.

```json
{
  "version": 3,
  "section": "resources",
  "row": {"title": "Checkout regression", "owner": "QA", "hours": "4"}
}
```

## Contoh alur dari requirement sampai penutupan

1. Baca requirement dan kasus uji. Minta klien mencocokkan ID dan merangkum requirement yang belum memiliki kasus. Periksa seluruh halaman hasil sebelum menyimpulkan.
2. Dalam mode tulis, tambahkan kebutuhan pencegahan pesanan ganda bila belum ada. Catat estimasi upaya. Buat kasus dengan ID requirement tersebut dan mapping key unik.
3. Tambahkan catatan konfigurasi lingkungan lokal tanpa kredensial. Periksa kesiapan di **Environment → Readiness**. Jalankan pengujian melalui **Execution** di desktop.
4. Tinjau **Execution → Evidence**. Catat hasil manual melalui MCP hanya untuk pengujian nyata yang belum tercatat. Hindari menyalin ulang hasil yang sudah diimpor.
5. Minta ringkasan defect terbuka dan metrik melalui `probem_closure` dan `probem_list`. Putuskan rilis di desktop. Untuk mengekspor hasil, pilih **Overview → Download report → Execution → Outputs** lalu PDF atau JSON. Periksa pilihan **Redact text** sebelum membagikan dokumen.

MCP tidak menyediakan perintah shell, peluncuran script atau runner, persetujuan baseline, tanda tangan, maupun ekspor bukti. Data yang dibaca dapat diteruskan oleh klien ke penyedia model. Tinjau kebijakan privasi klien dan hindari memasukkan rahasia ke judul, metadata, atau bukti.

## Jika koneksi bermasalah

- **Server tidak muncul**. Periksa jalur executable dan argumen yang terpisah, lalu mulai ulang klien. Jangan arahkan `command` ke Vite atau `cargo run`.
- **Proyek tidak dapat dibuka**. Pastikan `--project` menunjuk ke folder induk `.probem` yang sudah dibuka di desktop. Setelah proyek dipindahkan, ubah jalur konfigurasi dan mulai ulang server.
- **Alat tulis tidak tersedia**. Periksa apakah server dimulai dengan `--write`. Biarkan mode baca aktif bila hanya ingin meninjau data.
- **Perubahan tidak langsung muncul di desktop**. Simpan draf lokal terlebih dahulu. Muat ulang proyek dan periksa versi terkini sebelum melanjutkan pengeditan.

## MCP cloud

Buka proyek yang telah dibagikan melalui **Shared with me → Connect AI via cloud MCP**. Salin konfigurasi dan buat token di sana. Setel `PROBEM_MCP_TOKEN` hanya untuk proses server yang dipilih. Salin token sebelum menutup panel. Token cloud berlaku per akun dan proyek, terpisah dari token lokal. Penerbitan token baru, pencabutan akses anggota atau penghentian pembagian membatalkan token lama.

Pasang executable Probem yang dibangun dengan konfigurasi [Supabase](cloud.md) yang sama di perangkat klien. Gunakan jalur absolut bila executable belum ada di PATH. Contoh argumen baca adalah `probem mcp --cloud <uuid-proyek>`. Tidak dibutuhkan folder QA, database SQLite atau akses repo FE/BE. Token cloud juga selalu berbatas waktu hingga satu tahun. Token permanen dari versi lama tidak berlaku dan harus diterbitkan ulang.

- Semua anggota dapat memakai `probem_overview`, `probem_get_schema`, `probem_report` (indeks tahap 0–5) dan `probem_list_defects`. Viewer dan Product Manager hanya membaca.
- Untuk Developer, Tester dan Owner, aktifkan izin tulis saat menerbitkan token dan tambahkan `--write`. Alat `probem_transition_defect` menerima ID seperti `DEF-001` dan `version` terbaru. Satu panggilan memajukan satu tahap hingga Ready for retest.
- Bukti, screenshot dan catatan tim tidak disediakan melalui alat cloud MCP. Retest dilakukan melalui antarmuka proyek. Persetujuan rilis tetap di desktop.
