# Probem

**Software Testing Workspace** · Every test leaves evidence.

Probem (pro-bem) adalah workspace untuk mengelola seluruh siklus pengujian software, dari requirement dan test plan sampai hasil eksekusi dan bukti rilis. Namanya terinspirasi dari *probare*, bahasa Latin untuk menguji atau membuktikan.

## Mulai menggunakan Probem

- **Desktop** — [Jalankan aplikasi](#menjalankan-desktop) dan buka folder proyek dengan Ctrl+O. Untuk pengujian lintas layanan, pilih **Dedicated QA Repository** di **Project Settings → Repositories**.
- **Web** — [Masuk ke Probem](https://probem.syharipf.my.id/), [buka laporan bersama](docs/cloud.md) atau [siapkan Cloudflare Pages](docs/cloudflare.md). Pemilik proyek menentukan kapan laporan baru dipublikasikan.
- **MCP** — [Hubungkan klien AI](docs/mcp.md) dengan token khusus proyek. Akses awal hanya baca.

## Dokumentasi

| Jika Anda ingin | Baca |
| --- | --- |
| Menentukan sasaran, pengguna, dan tahapan produk | [PRD dan roadmap](docs/prd.md) |
| Menilai kebutuhan dan kriteria kualitas | [SRS](docs/srs.md) |
| Mengikuti proses dari rencana sampai keputusan rilis | [Alur STLC dan aturan bisnis](docs/stlc.md) |
| Meninjau komponen, batas kepercayaan, dan kepemilikan data | [Arsitektur](docs/architecture.md) |
| Mengintegrasikan penyimpanan atau hasil tes | [Kontrak data dan API](docs/contracts.md) |
| Menguji monorepo atau beberapa repo lokal | [Repositories dan Project Scripts](docs/navigation.md#repositori-lokal) |
| Menghubungkan MCP ke proyek pribadi atau tim | [MCP lokal melalui STDIO](docs/mcp.md) |
| Menjalankan tes di proyek pribadi | [HTTP Client, impor hasil dan CI lokal](docs/workflow.md#execution) serta [8 suite Podman](docs/local-suites.md) |
| Menilai kesiapan Playwright dan JMeter | [Matriks plugin](docs/plugins.md) |
| Mereproduksi dokumen, angka, dan grafik | [Spesifikasi laporan](docs/reporting.md) |
| Menjalankan pemeriksaan penerimaan setelah implementasi | [Skenario penerimaan](docs/acceptance.md) |

## Menjalankan desktop

Siapkan Bun, Node.js, Rust stable dan dependensi sistem Tauri 2. Jalankan perintah berikut dari direktori utama.

```sh
bun install --frozen-lockfile
cargo run --manifest-path src-tauri/Cargo.toml
```

Dari direktori `src-tauri`, cukup jalankan `cargo run`. Fitur default `custom-protocol` menyertakan hasil build React dalam aplikasi. Port 1420 boleh tertutup. Build pertama memerlukan dependensi frontend dan Rust.

Untuk pengembangan dengan hot reload, jalankan `bun run tauri dev` dari direktori utama. Tauri CLI menjalankan Vite di `localhost:1420` dan Cargo tanpa fitur default. Pengelolaan proyek lokal memerlukan aplikasi desktop. Untuk mencoba laporan di browser, ikuti [panduan web](docs/cloud.md).

## Navigasi saat ini

Buka [peta menu dan keputusan workflow](docs/navigation.md). Halaman **Analysis → Requirements → Details** menyediakan daftar, editor, grafik dan [impor, ekspor serta lampiran](docs/requirement-files.md). **Acceptance Criteria** menyimpan kriteria per requirement dalam bentuk teks atau Given / When / Then. **Risks** mencatat risiko dan mitigasi per requirement dengan matriks interaktif 5×5. **Testability** menilai kesiapan tiap requirement melalui enam pemeriksaan. **Clarifications** mencatat pertanyaan, keputusan dan hambatan. Lihat [pemeriksaan standar Requirements](docs/requirements-review.md). **Analysis → Risk Register** menggabungkan risiko seluruh requirement aktif di satu proyek. **Open Questions** menggabungkan pertanyaan dan hambatan proyek. **Traceability** menghubungkan requirement dengan kasus uji serta menampilkan hasil eksekusi, bukti dan defect jika tersedia. **Planning → Test Plan → Scope & Objectives** menyimpan tujuan, batas pengujian dan pilihan requirement per proyek. Buka folder lokal lewat Ctrl+O. Lihat [penyimpanan proyek dan unduhan STLC](docs/stlc-files.md).

### Proyek bersama

Lihat [login Google atau email dan undangan per proyek](docs/cloud.md). Overview merangkum progres tes, hambatan dan keputusan rilis untuk PM atau PO. Publikasi laporan dilakukan manual.

### Akses tim lokal

Di menu akun kanan atas, pilih **My profile** untuk mengatur nama tampilan dan warna avatar di perangkat ini. Akun tim juga dapat memilih **Change password** atau **Sign out**. Setelah kata sandi berubah, masuk kembali dengan kata sandi baru.

Buka folder proyek di desktop, pilih **avatar kanan atas → Team access**, lalu buat dua kata sandi berbeda untuk akun bawaan `lead` dan `tester`. Setelah masuk sebagai QA Lead, buka kembali **Team access** untuk membuat atau mencabut akun bernama. Bagikan kredensial kepada masing-masing anggota melalui saluran pribadi.

| Peran | Wewenang |
|---|---|
| QA Lead | Mengelola akun, menyetujui baseline, mengonfirmasi readiness, memberi waiver dan menandatangani keputusan rilis |
| Tester | Menyusun rencana, menjalankan pengujian, mencatat defect dan memverifikasi hasil retest |
| Developer | Memperbarui defect hingga Ready for Retest |
| Viewer | Membaca data dan mengunduh laporan |

Semua peran dapat membaca data proyek. Pembatasan berlaku di aplikasi. Akses langsung ke berkas SQLite tetap mengikuti izin sistem operasi. Akun berlaku di folder tersebut dan tidak tersinkron antar salinan. MCP mewajibkan token per akun dan folder untuk akses baca maupun tulis, termasuk dalam mode pribadi. Mode tim menonaktifkan integrasi repositori. Untuk kembali ke mode pribadi, masuk sebagai `lead` dan centang opsi penghapusan seluruh akun proyek.

## Bukti pengujian dan penyimpanan

Di **Execution**, pilih hasil pengujian untuk membandingkan hasil aktual dengan ekspektasi. Tambahkan screenshot atau log melalui **Attach file**. Di **Defects**, pilih **Log defect** untuk menghubungkan kegagalan terbaru dengan langkah reproduksi, pemilik, dan tingkat keparahan.

Lampiran tersimpan lokal dengan batas 10 MiB per berkas dan 50 berkas per catatan. Lampiran lokal tidak diunggah otomatis. Tim dapat membagikan screenshot secara terpisah melalui [Live defects](docs/cloud.md#kolaborasi-lintas-perangkat). Gunakan data uji dan hapus informasi sensitif sebelum merekam bukti.

Di desktop, proyek folder memakai `.probem/workspace.sqlite`. Proyek tanpa folder tetap memakai `com.axiom.qa/<project>/workspace.sqlite` di direktori data aplikasi. Simpan salinan backup di perangkat terpisah. Draf yang belum disimpan hilang saat keluar. Draf, bukti teks dan ekspor tidak dienkripsi oleh aplikasi. Hindari memasukkan rahasia.

## Struktur dan pemeriksaan

- `src-tauri/src/domain/` memuat model, eksekusi dan aturan keputusan rilis. Domain tidak mengakses Tauri, Podman atau SQLite.
- `src-tauri/src/workspace/` menangani autentikasi, transaksi SQLite dan snapshot. `desktop.rs` menghubungkan perintah Tauri dan dialog file. Adapter hasil, runner dan pembuat laporan berada di modul terpisah.
- `src/features/` berisi tampilan per fitur. `useWorkspace.ts` mengatur sesi, status permintaan dan pemuatan ulang tiap proyek.

```sh
bun run build
bun test tests
bash supabase/tests/sharing.sh
cargo build --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

[Planning](docs/planning.md) mencakup Test Plan, Test Strategy, Risk Mitigation serta Entry & Exit Criteria.

[Development dan Environment](docs/navigation.md#development) terhubung dengan [Execution dan Closure](docs/workflow.md).

Tes berbagi proyek menggunakan PostgreSQL lokal sementara dan memerlukan `initdb`, `pg_ctl` serta `psql` di PATH.

Lihat [identitas visual Probem](design/probem/README.md) dan [arsip prototipe Axiom](design/REQUIREMENTS.md).
