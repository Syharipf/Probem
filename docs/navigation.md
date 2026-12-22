# Navigasi Probem

Keputusan desain untuk desktop gelap. Semua navigasi ada di sidebar. Pilih proyek lokal di bagian Projects. Overview merangkum seluruh tahap untuk proyek aktif dalam satu halaman. Enam kelompok STLC dan setiap submenu dapat dilipat secara terpisah. Tombol di kiri atas area kerja menyembunyikan atau menampilkan sidebar. Probem mengingat posisi navigasi tiap proyek selama sesi berjalan. Ctrl+O membuka folder, Ctrl+Tab berpindah proyek, Ctrl+W menutup proyek aktif.

**Open folder** membuka proyek lokal dan menyiapkan [`.probem/`](stlc-files.md) di dalam folder pada desktop. Memilih folder yang sudah terbuka mengaktifkannya kembali. Tombol × menutup proyek dan menyimpannya di Recent projects. Ikon folder bertanda minus (**Remove from list**) di sidebar dan Overview menghilangkan proyek folder dari kedua daftar. Folder asli dan data QA tetap tersimpan. Buka kembali folder yang sama melalui Open folder untuk memulihkannya. Proyek lama tanpa folder hanya dapat ditutup. Di desktop, daftar proyek dan proyek aktif dipulihkan saat aplikasi dimulai ulang. Pratinjau browser memakai pemilih direktori jika tersedia dan menyimpan pilihan selama sesi halaman saja. Pintasan browser dapat mengambil alih Ctrl+W dan Ctrl+Tab.

Transisi sidebar, submenu dan perpindahan proyek mengikuti preferensi pengurangan gerak sistem.

Semua menu bebas dibuka sejak awal, termasuk sebelum memilih proyek. Urutan kelompok hanya menunjukkan urutan STLC yang umum. Pengguna bisa langsung memilih pengujian tertentu atau hanya melihat laporan. Tahap sebelumnya tidak mengunci navigasi.

## Peta menu

| Kelompok | Menu sidebar |
| --- | --- |
| Analysis | Requirements, Risk Register, Open Questions, Traceability |
| Planning | Test Plan, Test Strategy, Risk Mitigation, Entry & Exit Criteria |
| Development | Test Repository, Test Data, Automation Scripts, Coverage |
| Environment | Environments, Devices & Browsers, Tools & Integrations, Readiness |
| Execution | Manual Testing, Project Scripts, UI Automation, API Testing, Performance Testing, Security Testing, Accessibility Testing, Compatibility Testing, Defects, Evidence |
| Closure | Metrics & Analytics, Quality Gates, Release Decision, Reports, Lessons Learned, Archive |

## Submenu

| Menu | Submenu |
| --- | --- |
| Requirements | Details, Acceptance Criteria, Risks, Testability, Clarifications |
| Test Plan | Scope & Objectives, Resources & Estimation, Schedule & Milestones, Deliverables |
| Test Strategy | Test Types, Test Techniques, Quality Characteristics |
| Test Repository | Scenarios, Test Cases, Test Suites |
| Environments | Configuration, Variables, Endpoints, Dependencies |
| UI Automation | Playwright, Cypress, Selenium |
| API Testing | HTTP Client, Newman, Manual API |
| Performance Testing | JMeter, k6 |
| Security Testing | Manual security, OWASP ZAP (impor) |
| Accessibility Testing | Manual accessibility, Lighthouse, axe-core |
| Project Settings | Repositories, Integrations, MCP, Workflow |

## Keputusan untuk implementasi berikutnya

- Flexible menjadi mode default. Analisis, perencanaan, persetujuan, readiness dan traceability bersifat opsional. Jelaskan kebutuhan teknis saat pengguna menjalankan aksi terkait.
- Structured menerapkan validasi rencana, persetujuan, readiness, traceability dan keputusan rilis pada aksi yang relevan. Navigasi tetap bebas.
- Gunakan sumber data yang sama untuk risiko dan mitigasi, traceability dan coverage, serta bukti dan hasil pengujian.

Pemilih mode belum tersedia. Aturan backend yang sudah ada tetap berlaku.

## Analysis → Requirements → Details

Untuk menyimpan data lokal, pilih **Open folder** di aplikasi desktop. Proyek baru langsung memakai mode pribadi tanpa login, pembatasan peran atau kewajiban persetujuan. Siapa pun yang bisa memakai akun desktop ini dapat mengedit proyek pribadi. Proyek lama yang dilindungi tetap terkunci. Untuk beralih sekali saja, pilih **QA lead**, masukkan kata sandi lama dan centang **Remove both passwords** saat membuka proyek. Workspace tanpa folder dan pratinjau browser memakai data sementara yang hilang saat halaman dimuat ulang.

Pilih **New requirement**, isi judul, lalu pilih **Create requirement**. Probem memberi ID otomatis. Perubahan selanjutnya tersimpan setelah jeda mengetik. Buka **Version history** untuk melihat perubahan. Panel dapat diperkecil dan diperluas.

Grafik mengikuti hasil pencarian dan filter. Tren menghitung requirement yang dibuat per hari selama 14 hari UTC. Grafik lainnya menunjukkan status dan prioritas saat ini. Pilih beberapa baris untuk mengubah status, prioritas atau mengarsipkan. Pilih **Archived** lalu **Restore** untuk memulihkan pilihan. Lihat [format berkas](requirement-files.md) untuk impor, ekspor dan lampiran.

Kategori mengikuti tipe requirement. Cari atau buat kategori, modul, fitur dan tag langsung dari dropdown. Pilihan yang digunakan tersimpan bersama requirement di proyek itu. **Additional information** memuat sumber, tag, dan dependensi. Probem mencegah dependensi melingkar. Deskripsi mendukung format Markdown pada toolbar. Pratinjau menampilkan tautan sebagai teks. Seret satu berkas ke area lampiran atau klik untuk memilihnya.

## Analysis → Requirements → Acceptance Criteria

Pilih requirement aktif lalu **Add criterion**. Gunakan **Plain text** untuk satu hasil yang dapat diamati atau **Given / When / Then** untuk kondisi awal, tindakan dan hasil. Tekan **Save criterion** untuk menyimpan. Setiap requirement dapat memiliki hingga 100 kriteria. Nomor AC berlaku di dalam requirement. Gunakan panah untuk mengubah urutan. Penghapusan memerlukan konfirmasi.

Indikator menghitung requirement aktif yang sudah memiliki kriteria, termasuk teks penerimaan lama yang tetap ditampilkan. Hasil pengujian dicatat secara terpisah. Kriteria dan dependensi tidak ikut dalam ekspor tabel CSV atau Excel.

## Analysis → Requirements → Risks

Pilih requirement aktif, lalu **Add risk**. Hanya judul yang wajib ditulis. Pilih kemungkinan dan dampak melalui dropdown atau klik sel matriks. Keduanya menggunakan skala 1–5 dengan nilai awal 3. Tambahkan penyebab, konsekuensi dan mitigasi bila diketahui. Pilih **Save risk** untuk menyimpan. Nomor risiko berlaku per requirement, dengan batas 100 risiko per requirement.

Skor adalah hasil kali kemungkinan dan dampak. Probem menggunakan Low (1–4), Medium (5–9), High (10–19) dan Critical (20–25). Daftar menampilkan skor tertinggi dahulu. Matriks menghitung risiko sesuai pencarian dan filter status. Klik angka dalam matriks untuk melihat risiko di sel tersebut. Klik lagi untuk membatalkan filter sel.

Ringkasan menghitung semua risiko berstatus Open atau Mitigating pada requirement aktif. Indikator mitigasi menghitung risiko dari kelompok ini dengan skor minimal 10 dan tanpa catatan mitigasi. Catatan risiko lama tetap terlihat terpisah. Risiko tersimpan di proyek dan tidak ikut ekspor tabel CSV atau Excel.

## Analysis → Requirements → Testability

Pilih requirement aktif. Periksa kejelasan cakupan, hasil yang dapat diamati, ukuran keberhasilan, data uji, akses lingkungan dan kemampuan mengulang tes. Centang untuk memilih **Pass** atau hilangkan centang untuk kembali ke **Pending**. Pilih **Blocked** bila terhambat dan **N/A** bila pemeriksaan tidak relevan. Gunakan **Review notes** untuk mencatat hambatan atau alasan pengecualian. Panel konteks menampilkan deskripsi, kriteria penerimaan dan risiko yang belum selesai.

Satu pemeriksaan Blocked atau satu klarifikasi penghambat yang belum selesai menghasilkan status **Blocked**. Requirement menjadi **Testable** bila semua pemeriksaan relevan terpenuhi dan setidaknya satu bernilai Pass. Jika semuanya N/A, statusnya **Not applicable**. Penilaian ini tidak mengunci navigasi dan tidak menyatakan bahwa tes sudah lulus.

Pilih **Save review** untuk menyimpan penilaian lengkap maupun sebagian. Draf bertahan saat berpindah menu selama proyek tetap terbuka. Simpan atau batalkan perubahan sebelum memilih requirement lain. Penilaian tidak ikut ekspor tabel CSV atau Excel.

## Analysis → Requirements → Clarifications

Pilih requirement, lalu **Add question**. Isi pertanyaan dan pilih **Save question**. Konteks, jawaban, referensi dan penanda penghambat bersifat opsional. Gunakan **Open** untuk pertanyaan yang masih ditelusuri, **Answered** untuk jawaban yang menunggu konfirmasi dan **Resolved** untuk keputusan final. Dua status terakhir memerlukan jawaban. Pilih **Reopen** untuk membuka kembali pertanyaan beserta jawaban lama.

**Blocks testing until resolved** memengaruhi penilaian Testability sampai status menjadi Resolved. Penanda ini tidak mengunci menu lain. **Blocking only** menampilkan pertanyaan penghambat yang belum selesai. Catatan lama tetap muncul di panel referensi. Setiap requirement menampung hingga 100 pertanyaan. Ekspor tabel Details tidak mencakup pertanyaan ini.

## Analysis → Risk Register

Register merangkum risiko semua requirement aktif di proyek yang dipilih. Risiko memiliki ID lokal. Gunakan pasangan seperti REQ-002 / R-001 untuk membedakannya. Risiko ikut tersembunyi saat requirement diarsipkan dan muncul kembali setelah pemulihan. Catatan risiko lama ditampilkan terpisah tanpa skor.

Pilih ringkasan untuk menyaring daftar. Kelompok tinggi dan kritis menghitung risiko Open atau Mitigating dengan skor minimal 10. Pilih kotak matriks untuk mempersempit hasil. Pencarian mencakup ID, judul, modul, fitur, deskripsi, kategori dan mitigasi.

Pilih **Add risk**, lalu pastikan requirement tujuan di dropdown sebelum menyimpan. Buka baris untuk membaca mitigasi, mengedit atau menghapus dengan konfirmasi. Kedua menu risiko memakai data yang sama. Menghapus dari register juga menghapus risiko pada requirement asal.

## Analysis → Open Questions

Daftar awal menampilkan pertanyaan Open dan Answered dari semua requirement aktif. Gunakan filter status untuk melihat pertanyaan yang sudah selesai atau **Blocking only** untuk mencari hambatan. Nomor pertanyaan berlaku per requirement, misalnya REQ-002 / Q-001.

Pilih **Add question** dan periksa requirement tujuan sebelum menyimpan. Perubahan, termasuk penyelesaian, pembukaan kembali dan penghapusan, juga terlihat di **Requirements → Clarifications**.

## Analysis → Traceability

Buka baris requirement untuk melihat sumber, dependensi, kriteria, risiko, pertanyaan yang belum selesai dan kasus uji. Gunakan pencarian untuk menelusuri ID requirement, kasus uji, bukti atau defect. Buka kasus uji untuk melihat riwayat eksekusi jika tersedia.

Pilih **Add test case** lalu isi judul dan hasil yang diharapkan. Gunakan mapping key unik untuk mencocokkan laporan otomatis atau kosongkan agar aplikasi membuatnya. Setiap kasus uji terhubung ke satu requirement. Requirement yang sudah terhubung tidak dapat diarsipkan.

**Mapped** menghitung persentase requirement aktif yang memiliki kasus uji. Kasus baru berstatus **Not run** sampai ada hasil eksekusi. Jumlah **Passed** ditampilkan terpisah.

Lihat [hasil pemeriksaan standar Requirements](requirements-review.md).

## Planning → Test Plan → Scope & Objectives

Isi **Test objectives** lalu pilih **Save scope**. Kolom In scope, Out of scope, Assumptions & constraints dan pilihan requirement bersifat opsional. Batas tiap kolom teks adalah 4096 byte. Setiap proyek menyimpan satu cakupan yang dapat diperbarui.

Cari requirement aktif berdasarkan ID, judul, modul atau fitur. Indikator menunjukkan jumlah requirement yang dipilih dari seluruh requirement aktif. Pilihan ini tidak mengubah perhitungan Traceability atau hasil eksekusi. Requirement yang diarsipkan disembunyikan dan dilepas dari cakupan saat penyimpanan berikutnya.

Draf tetap ada selama berpindah menu atau proyek dalam sesi yang sama. Pilih **Discard changes** untuk kembali ke data tersimpan. Di desktop, simpan dalam proyek lokal agar data tersedia saat aplikasi dibuka ulang. Pratinjau browser hanya menyimpan data selama sesi halaman.

Lihat [panduan dan acuan sembilan halaman Planning](planning.md).

## Development

- **Scenarios** merekam perilaku dan hasil yang diharapkan. Pilih requirement dan kasus terkait bila tersedia.
- **Test Cases** memakai daftar yang sama dengan Traceability. Pembuatan dari sini menyimpan langkah, prasyarat, ekspektasi, gate dan mapping key bersama kasus. Setelah tersimpan, langkah dan prasyarat bisa diperbarui. Untuk mengubah ekspektasi atau identitas kasus, buat kasus baru agar bukti terdahulu tetap merujuk pada ekspektasi semula.
- **Test Suites** mengelompokkan satu atau lebih kasus. **Test Data** mencatat referensi fixture dan prosedur penyiapan. **Automation Scripts** mencatat lokasi sumber dan hubungan ke kasus. Menyimpan referensi tidak menjalankan skrip.
- **Coverage** membedakan pemetaan, hasil konklusif dan kelulusan. Gunakan filter cakupan jika ingin meninjau pilihan dari Planning.

## Environment

Buat lingkungan melalui **Configuration**. Kaitkan **Variables**, **Endpoints**, **Dependencies**, **Devices & Browsers** atau **Tools & Integrations** bila diperlukan. Lepaskan tautan sebelum menghapus lingkungan. Simpan referensi rahasia saja karena catatan memakai teks biasa. Daftar ini mendokumentasikan konfigurasi. Probem tidak memanggil endpoint atau memasang alat ketika data disimpan.

Batas tiap daftar katalog adalah 200 entri dan 4096 byte per kolom. Lihat [Readiness, Execution dan Closure](workflow.md) untuk alur pengujian dan arsip.

## Overview

Di Workspace, buka folder lokal atau lanjutkan proyek dari daftar. Setelah proyek dipilih, Overview merangkum revisi aktif dan memberi pintasan ke enam tahap STLC.

- **Requirements mapped** menghitung requirement aktif yang memiliki kasus uji.
- **With test evidence** menghitung requirement aktif yang memiliki setidaknya satu hasil eksekusi dengan bukti terisi pada revisi ini. Hasil gagal juga merupakan bukti. Beberapa percobaan untuk requirement yang sama hanya dihitung satu kali.
- **Cases passed** menghitung kasus dengan hasil terakhir Pass dari semua kasus. Angka ini memakai penyebut berbeda dari pass rate pada Metrics & Analytics yang hanya memakai hasil konklusif.
- **Needs attention** menunjukkan kasus gagal, defect terbuka, klarifikasi penghambat, risiko tinggi atau kritis yang belum selesai dan requirement tanpa bukti. Buka daftar untuk melihat ID requirement.
- **Latest results** memakai percobaan terakhir tiap kasus. **Test lifecycle** membuka halaman terkait tanpa mengharuskan urutan tertentu.

## Navigasi atas

Klik **Workspace** atau nama proyek untuk kembali ke Overview. Klik tahap seperti **Analysis** untuk memilih menu, atau nama induk seperti **Requirements** untuk memilih submenu. **All stages** membuka daftar tahap. Di Overview, klik **Overview** untuk membuka daftar tersebut. Gunakan tombol panah, Enter dan Escape saat menavigasi dengan keyboard. Draf tetap tersedia ketika berpindah lewat jalur ini.

Buka baris **Test lifecycle** untuk melihat rekap tiap submenu dan berpindah langsung ke halaman terkait. **Execution & defects** menghitung semua percobaan termasuk retest dan defect baru pada revisi aktif selama 7 atau 30 hari kalender lokal. Defect lama tanpa tanggal pembuatan tidak masuk grafik dan tetap dihitung pada status defect. **Attempts by test type** menghitung seluruh percobaan pada revisi aktif, termasuk pengulangan.

**Effort & milestones** membandingkan estimasi dengan alokasi bila datanya lengkap. Tonggak, deliverable, dan tindakan mitigasi yang belum selesai dihitung terlambat mulai sehari setelah jatuh tempo. **Release readiness** merangkum baseline, lingkungan, gate, kriteria keluar dan tanda tangan. Keputusan rilis tetap mengikuti Quality Gates. **Recent activity** menampilkan enam peristiwa proyek terakhir, termasuk aktivitas sebelum revisi ini.

## Repositori lokal

Di **Project Settings → Repositories**, pilih sumber skrip lalu klik **Save settings**. Pengaturan ini tersimpan per proyek di komputer tersebut.

- **Single Repository** memindai folder utama dan komponennya.
- **Multiple Repositories** juga memindai folder tertaut. Ini mode awal agar proyek lama tetap berjalan. Tautan tetap tersimpan saat beralih mode.
- **Dedicated QA Repository** hanya menjalankan skrip dari folder QA dan komponennya. Buka repo QA lewat **Open Folder** terlebih dahulu. Repo FE dan BE tidak perlu diunduh.

Untuk mode QA, pilih **Local**, **Staging**, atau **Production**. Isi minimal satu URL aplikasi atau API untuk target aktif. Gunakan URL HTTP atau HTTPS tanpa kredensial, parameter kueri, atau fragmen. Hindari menyimpan rahasia di URL.

Di **Execution → Project Scripts**, pilih profil yang sudah diisi dan klik **Apply target** untuk berpindah target. Periksa URL pada dialog sebelum menjalankan skrip, terutama jika memakai Production. Probem meneruskan `PROBEM_TARGET` (local, staging, production), `BASE_URL` dan `API_URL` ke proses pengujian. URL yang tidak diisi diteruskan sebagai string kosong. Skrip harus membaca variabel tersebut dan memeriksa URL yang dibutuhkannya. Skrip dengan alamat tetap akan tetap memakai alamat itu.

Contoh untuk `playwright.config.ts` di repo QA yang sudah memasang Playwright dan menjalankan pengujian web dengan `test:e2e`.

```ts
import { defineConfig } from "@playwright/test";

const baseURL = process.env.BASE_URL;
if (!baseURL) throw new Error("Set BASE_URL before running web tests");
export default defineConfig({ use: { baseURL } });
```

Buka aplikasi desktop dan pilih **Open Folder** (Ctrl+O). Pilih satu folder utama untuk menyimpan data STLC dalam `.probem/`. Gunakan **Project Settings → Repositories** untuk melihat komponen dan menautkan folder tambahan di komputer ini. Membuka repo lain melalui **Open Folder** membuatnya menjadi proyek tersendiri dengan data STLC terpisah.

| Struktur | Folder utama | Folder tambahan |
| --- | --- | --- |
| Monorepo | Root yang berisi `apps/web` dan `services/api` | Komponen yang terdeteksi langsung tersedia |
| FE, BE dan QA | QA dengan skrip E2E | Tambahkan FE atau BE jika ingin menjalankan skrip di repo tersebut |
| Microservices | Folder pengujian bersama atau satu layanan | Tautkan folder layanan lain sesuai kebutuhan |

Jika aplikasi dan API sudah aktif dan skrip QA cukup mengakses URL-nya, cukup buka QA. Siapkan dependensi, konfigurasi URL dan layanan yang dibutuhkan sebelum menjalankan tes. Menautkan folder hanya mendaftarkan lokasi lokal. Melepas tautan mempertahankan berkas di disk.

Buka **Execution → Project Scripts**, pilih komponen dan skrip tes dari `package.json`, lalu periksa direktori dan perintah pada dialog konfirmasi. Contoh skrip untuk proyek yang sudah menggunakan Playwright adalah `"test:e2e": "playwright test"`. Hanya jalankan kode tepercaya. Skrip berjalan langsung dengan hak akses pengguna desktop, termasuk akses ke jaringan, berkas dan variabel lingkungan. Skrip dapat mengubah data. Periksa juga skrip pendamping sebelum menyetujui.

Status keluar proses berlaku untuk seluruh perintah. Untuk mencatat bukti per kasus, gunakan impor laporan di menu pengujian yang sesuai. Runner Podman di **Integrations** tetap menggunakan suite terisolasi.

Pencarian mencakup folder utama dan tiga tingkat subfolder, hingga 1.000 entri dan 100 komponen per repo. Penanda komponen meliputi `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`, `pom.xml`, `build.gradle`, `build.gradle.kts` dan `composer.json`. Untuk komponen yang lebih dalam, tautkan foldernya langsung. Maksimal 20 tautan per proyek.

Eksekusi langsung tersedia di Linux dengan GNU timeout untuk skrip `test`, `e2e` dan varian dengan pemisah `:` atau `-`. Lockfile terdekat hingga root repo menentukan Bun, pnpm, Yarn atau npm. Tanpa lockfile, Probem memakai npm. Batas per eksekusi 120 detik dan 64 KiB keluaran. Panel menyimpan hasil terakhir dalam memori selama proyek terbuka.
