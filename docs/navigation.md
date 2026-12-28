# Navigasi Probem

Keputusan desain untuk desktop gelap. Semua navigasi ada di sidebar. Pilih proyek lokal di bagian Projects. Overview merangkum seluruh tahap untuk proyek aktif dalam satu halaman. Enam kelompok STLC dan setiap submenu dapat dilipat secara terpisah. Tombol di kiri atas area kerja menyembunyikan atau menampilkan sidebar. Probem mengingat posisi navigasi tiap proyek selama sesi berjalan. Ctrl+O membuka folder, Ctrl+Tab berpindah proyek, Ctrl+W menutup proyek aktif.

**Open folder** membuka proyek lokal dan menyiapkan [`.probem/`](stlc-files.md) di dalam folder pada desktop. Memilih folder yang sudah terbuka mengaktifkannya kembali. Tombol × menutup proyek dan menyimpannya di Recent projects. Ikon folder bertanda minus (**Remove from list**) di sidebar dan Overview menghilangkan proyek folder dari kedua daftar. Folder asli dan data QA tetap tersimpan. Buka kembali folder yang sama melalui Open folder untuk memulihkannya. Proyek lama tanpa folder hanya dapat ditutup. Di desktop, daftar proyek dan proyek aktif dipulihkan saat aplikasi dimulai ulang. Pratinjau browser memakai pemilih direktori jika tersedia dan menyimpan pilihan selama sesi halaman saja. Pintasan browser dapat mengambil alih Ctrl+W dan Ctrl+Tab.

Jika folder proyek masih ada tetapi `.probem` hilang, pilih **Restore from backup** dan pilih folder backup yang berisi `.probem` dengan ID asli. Probem menyalin database, lampiran dan bukti. Bila sudah mengembalikan folder asli secara manual, pilih **Check again**. Untuk memulai dari nol pada lokasi yang sama, pilih **Create new project here → Create empty project**. Setelah konfirmasi, katalog memakai ID workspace baru. Jika ID folder yang ada berbeda, simpan folder tersebut di tempat aman terlebih dahulu dan periksa lokasi proyek.

Transisi sidebar, submenu dan perpindahan proyek mengikuti preferensi pengurangan gerak sistem.

Setiap halaman menu memiliki tombol informasi **i** di area kontennya. Buka untuk membaca panduan khusus halaman tersebut: alur kerja, tanggung jawab peran, langkah penggunaan beserta contoh, hubungan dengan menu lain, dan catatan penting. Tab **Hubungan** menyediakan pintasan untuk membuka panduan menu terkait.

Semua menu bebas dibuka sejak awal, termasuk sebelum memilih proyek. Urutan kelompok hanya menunjukkan urutan STLC yang umum. Pengguna bisa langsung memilih pengujian tertentu atau hanya melihat laporan. Tahap sebelumnya tidak mengunci navigasi.

## Peta menu

| Kelompok | Menu sidebar |
| --- | --- |
| Analysis | Requirements, Risk Register, Open Questions, Traceability |
| Planning | Test Plan, Test Strategy, Risk Mitigation, Entry & Exit Criteria |
| Development | Test Repository, Test Data, Automation Scripts, Coverage |
| Environment | Environments, Devices & Browsers, Project Tools, Readiness |
| Execution | Manual Testing, Project Scripts, UI Automation, API Testing, Performance Testing, Security Testing, Accessibility Testing, Compatibility Testing, Defects, Evidence |
| Closure | Metrics & Analytics, Quality Gates, Release Decision, Reports, Lessons Learned, Archive |
| Assurance Case | Overview, Editor, Evidence Links, Gaps, Review, Templates, Snapshots |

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
| Tools & Integrations | Konfigurasi runner untuk perangkat |
| Project Settings | Repositories, CI Workflows, MCP, Workflow, My Access |

See [Assurance Case](assurance-case.md) for its argument model, automatic statuses, review roles, release gate, snapshots and exports.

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

Kolom **AC · Tests · Defects** menghitung kriteria (termasuk teks lama), kasus uji dan defect revisi ini. Gunakan **More filters** untuk mencari kekurangan cakupan atau menyaring modul, fitur, penanggung jawab, tag dan sumber. **Save filter** menyimpan kombinasi di perangkat per proyek dan akun. Di pratinjau sementara pilihan hilang setelah muat ulang. Pilih beberapa baris untuk mengganti penanggung jawab, modul, fitur atau menambah dan melepas tag.

**Duplicate** menyiapkan Draft baru dengan properti dasar. Ganti judul lalu klik **Create requirement**. Dependensi, lampiran, analisis, riwayat dan komentar tetap pada data asal. Saat membuat requirement, judul serupa ditampilkan sebagai pengingat. Gunakan **Comments → Post comment** untuk diskusi (maksimal 200 komentar per requirement, 4.096 byte per komentar). Komentar mencatat waktu dan peran pengguna. Pertanyaan yang menghambat tes sebaiknya dicatat di **Clarifications**.

Status **Approved** membutuhkan deskripsi, referensi sumber dan sedikitnya satu kriteria atau teks penerimaan lama. Perubahan isi atau metadata setelah persetujuan mengembalikan status ke **In Review** dan menandai kasus terkait **Needs retest**. Perubahan status saja, arsip dan komentar dikecualikan. Hasil lama bisa dibaca di Evidence. Jalankan ulang sampai mendapat Pass atau Fail agar hasil baru dihitung. Persetujuan baseline proyek tetap terpisah.

## Analysis → Requirements → Acceptance Criteria

Pilih requirement aktif lalu **Add criterion**. Gunakan **Plain text** untuk satu hasil yang dapat diamati atau **Given / When / Then** untuk kondisi awal, tindakan dan hasil. Tekan **Save criterion** untuk menyimpan. Setiap requirement dapat memiliki hingga 100 kriteria. Nomor AC berlaku di dalam requirement. Gunakan panah untuk mengubah urutan. Penghapusan memerlukan konfirmasi.

Indikator menghitung requirement aktif yang sudah memiliki kriteria, termasuk teks penerimaan lama yang tetap ditampilkan. Hasil pengujian dicatat secara terpisah. Kriteria dan dependensi tidak ikut dalam ekspor tabel CSV atau Excel.

Pilih **Link or create test case** pada AC. Centang beberapa kasus dari requirement yang sama lalu **Save links**. Untuk kasus baru, pilih **Create test case**. Given mengisi Preconditions, When mengisi Steps dan Then mengisi Expected result. Untuk teks biasa, isi langkah sendiri. Periksa mapping key dan pilih **Create and link**. Duplikasi AC menghasilkan draf dengan nomor baru tanpa tautan kasus.

Status memakai hasil Execution terakhir tiap kasus. Failed didahulukan, lalu Blocked. Passed memerlukan semua kasus tertaut lulus. Sisanya berstatus Not tested, termasuk AC tanpa tes atau hasil skipped saja. Gunakan filter **No test cases** dan **Needs retest** untuk melihat kekurangan. Perubahan isi atau contoh AC menandai kasus terkait untuk pengujian ulang. Jika proyek lama belum memiliki tautan AC sama sekali, perubahan isi AC yang sudah disetujui dapat memerlukan pengujian ulang seluruh kasus requirement. Riwayat tetap tersedia di Evidence.

Saat menambah AC, pilih template Login, Form validation, Permissions atau File upload. Peringatan istilah ambigu bersifat saran. Untuk menguji banyak data, tulis placeholder seperti `<email>` dan `<result>` pada langkah Gherkin, lalu pilih **Add Scenario Outline**. Gunakan 1–10 kolom dan 1–50 baris data fiktif. Pilih satu baris ketika membuat draf test case. Ulangi untuk variasi lain jika memerlukan hasil terpisah.

**Export .feature** mengekspor seluruh AC Gherkin pada requirement yang dipilih, termasuk Examples. Buat step definitions di Cucumber atau playwright-bdd dan jalankan suite secara terpisah.

## Analysis → Requirements → Risks

Pilih requirement aktif, lalu **Add risk**. Hanya judul yang wajib ditulis. Pilih kemungkinan dan dampak melalui dropdown atau klik sel matriks. Keduanya menggunakan skala 1–5 dengan nilai awal 3. Tambahkan penyebab, konsekuensi dan mitigasi bila diketahui. Pilih **Save risk** untuk menyimpan. Nomor risiko berlaku per requirement, dengan batas 100 risiko per requirement.

Skor adalah hasil kali kemungkinan dan dampak. Probem menggunakan Low (1–4), Medium (5–9), High (10–19) dan Critical (20–25). Daftar menampilkan skor tertinggi dahulu. Matriks menghitung risiko sesuai pencarian dan filter status. Klik angka dalam matriks untuk melihat risiko di sel tersebut. Klik lagi untuk membatalkan filter sel.

Ringkasan menghitung semua risiko berstatus Open atau Mitigating pada requirement aktif. Indikator mitigasi menghitung risiko dari kelompok ini dengan skor minimal 10 dan tanpa catatan mitigasi. Catatan risiko lama tetap terlihat terpisah. Risiko tersimpan di proyek dan tidak ikut ekspor tabel CSV atau Excel.

**Score guide** membantu tim memakai skala yang sama. Catat pemilik, tenggat, dan rencana mitigasi. Isi kedua nilai residual setelah memperkirakan efektivitas mitigasi. Skor awal tetap terlihat untuk dibandingkan dengan skor sisa. Risiko berdampak 5 mendapat penanda khusus. Hubungkan risiko ke test case dari requirement yang sama dan periksa risiko High atau Critical yang belum punya tautan.

## Analysis → Requirements → Testability

Pilih requirement aktif. Periksa kejelasan cakupan, hasil yang dapat diamati, ukuran keberhasilan, data uji, akses lingkungan dan kemampuan mengulang tes. Centang untuk memilih **Pass** atau hilangkan centang untuk kembali ke **Pending**. Pilih **Blocked** bila terhambat dan **N/A** bila pemeriksaan tidak relevan. Gunakan **Review notes** untuk mencatat hambatan atau alasan pengecualian. Panel konteks menampilkan deskripsi, kriteria penerimaan dan risiko yang belum selesai.

Satu pemeriksaan Blocked atau satu klarifikasi penghambat yang belum selesai menghasilkan status **Blocked**. Requirement menjadi **Testable** bila semua pemeriksaan relevan terpenuhi dan setidaknya satu bernilai Pass. Jika semuanya N/A, statusnya **Not applicable**. Penilaian ini tidak mengunci navigasi dan tidak menyatakan bahwa tes sudah lulus.

Pilih **Save review** untuk menyimpan penilaian lengkap maupun sebagian. Draf bertahan saat berpindah menu selama proyek tetap terbuka. Simpan atau batalkan perubahan sebelum memilih requirement lain. Penilaian tidak ikut ekspor tabel CSV atau Excel.

**Review notes** wajib untuk Blocked dan N/A. Pemilik hambatan dan tenggat dapat dicatat pada assessment. Isi requirement atau AC yang berubah mengembalikan checklist ke Pending dan mempertahankan catatan untuk review ulang. Klarifikasi blocking yang masih terbuka tetap membuat status keseluruhan Blocked. Daftar hambatan proyek mengelompokkan requirement menurut penyebab. Dari review yang sudah disimpan, **Create clarification** menyalin catatan, pemilik dan tenggat menjadi pertanyaan blocking.

## Analysis → Requirements → Clarifications

Pilih requirement, lalu **Add question**. Isi pertanyaan dan pilih **Save question**. Konteks, jawaban, referensi dan penanda penghambat bersifat opsional. Gunakan **Open** untuk pertanyaan yang masih ditelusuri, **Answered** untuk jawaban yang menunggu konfirmasi dan **Resolved** untuk keputusan final. Dua status terakhir memerlukan jawaban. Pilih **Reopen** untuk membuka kembali pertanyaan beserta jawaban lama.

**Blocks testing until resolved** memengaruhi penilaian Testability sampai status menjadi Resolved. Penanda ini tidak mengunci menu lain. **Blocking only** menampilkan pertanyaan penghambat yang belum selesai. Catatan lama tetap muncul di panel referensi. Setiap requirement menampung hingga 100 pertanyaan. Ekspor tabel Details tidak mencakup pertanyaan ini.

Pertanyaan dapat memiliki penjawab dan tenggat. Pertanyaan blocking yang lewat tenggat mendapat tanda overdue. Penanda Aging blocker muncul ketika pertanyaan penghambat belum selesai setelah tujuh hari. Diskusi tersimpan sebagai balasan berurutan pada pertanyaan. **Copy message** menyiapkan teks untuk dibagikan. **Create acceptance criterion** menyalin jawaban Resolved menjadi AC teks pada requirement yang sama dan menampilkan ID tautannya.

## Analysis → Risk Register

Register merangkum risiko semua requirement aktif di proyek yang dipilih. Risiko memiliki ID lokal. Gunakan pasangan seperti REQ-002 / R-001 untuk membedakannya. Risiko ikut tersembunyi saat requirement diarsipkan dan muncul kembali setelah pemulihan. Catatan risiko lama ditampilkan terpisah tanpa skor.

Pilih ringkasan untuk menyaring daftar. Kelompok tinggi dan kritis menghitung risiko Open, Mitigating atau penerimaan yang kedaluwarsa dengan skor minimal 10. Pilih kotak matriks untuk mempersempit hasil. Pencarian mencakup ID, judul, modul, fitur, deskripsi, kategori dan mitigasi.

Pilih **Add risk**, lalu pastikan requirement tujuan di dropdown sebelum menyimpan. Buka baris untuk membaca mitigasi, mengedit atau menghapus dengan konfirmasi. Kedua menu risiko memakai data yang sama. Menghapus dari register juga menghapus risiko pada requirement asal.

QA Lead atau pengguna Personal dapat memakai **Accept risk** untuk mencatat nama pemberi persetujuan, alasan dan tanggal berakhir. Peran pencatat diverifikasi oleh workspace. Risiko yang melewati tanggal berakhir diberi peringatan dan muncul dalam filter **Expired acceptances**. Perubahan deskripsi, mitigasi atau penilaian membatalkan penerimaan dan membuka kembali risiko. Riwayat skor menyimpan nilai awal dan residual, revisi, build dan waktu pencatatan, termasuk saat persetujuan baseline. Skor data lama mulai dicatat ketika pertama disimpan atau baseline disetujui.

Gunakan **Create risk from defect** untuk mengubah defect High atau Critical menjadi risiko yang ditautkan ke requirement dan test case asal. Risiko awal memakai likelihood 3 dan impact 4 atau 5 berdasarkan severity. Tinjau nilai tersebut sebelum memutuskan mitigasi. Setiap defect dapat memiliki satu risiko hasil konversi.

## Analysis → Open Questions

Daftar awal menampilkan pertanyaan Open dan Answered dari semua requirement aktif. Ringkasan **Unresolved**, **Blocking**, **Overdue blockers** dan **Resolved** dapat dipilih untuk menyaring daftar. Gunakan filter status, requirement dan penjawab atau pencarian teks untuk mempersempit hasil. Buka baris pertanyaan untuk membaca konteks, jawaban, diskusi dan menjalankan aksi. Nomor pertanyaan berlaku per requirement, misalnya REQ-002 / Q-001.

Pilih **Add question** dan periksa requirement tujuan sebelum menyimpan. Perubahan, termasuk penyelesaian, pembukaan kembali dan penghapusan, juga terlihat di **Requirements → Clarifications**.

**Link additional requirement** menautkan satu pertanyaan ke beberapa requirement. Keputusan, diskusi dan status blocking dipakai bersama. Aktifkan **Group by answer owner** untuk melihat kelompok penjawab yang diurutkan berdasarkan jumlah pertanyaan penghambat. **Copy recap** menyalin pertanyaan dalam kelompok yang ditampilkan. **Export decisions** mengunduh CSV keputusan Resolved untuk requirement dan penjawab yang dipilih, berisi keputusan, tautan requirement, tanggal penyelesaian, pemberi keputusan dan referensi. Tanggal keputusan berasal dari penyimpanan. Keputusan lama yang belum mempunyai tanggal atau pemberi keputusan tetap dapat dilihat.

## Analysis → Traceability

Buka baris requirement untuk melihat sumber, dependensi, kriteria, risiko, pertanyaan yang belum selesai dan kasus uji. Gunakan pencarian untuk menelusuri ID requirement, kasus uji, bukti atau defect. Buka kasus uji untuk melihat riwayat eksekusi jika tersedia.

Pilih **Add test case** lalu isi judul dan hasil yang diharapkan. Gunakan mapping key unik untuk mencocokkan laporan otomatis atau kosongkan agar aplikasi membuatnya. Setiap kasus uji terhubung ke satu requirement. Requirement yang sudah terhubung tidak dapat diarsipkan.

Ringkasan menampilkan persentase requirement aktif yang memiliki kasus uji, memiliki kriteria, dan lulus, serta persentase AC terstruktur yang sudah mempunyai tautan kasus uji. Gunakan tombol pada AC yang belum tercakup untuk membuat dan menautkan kasus uji. Given, When, dan Then mengisi prasyarat, langkah dan hasil yang diharapkan.

Hasil eksekusi menyimpan build saat dicatat. Hasil dari build lama atau tanpa informasi build diberi tanda dan tidak dihitung sebagai lulus untuk build yang sudah ditentukan. Bukti lama tetap tersedia. **Compare previous revision** memakai snapshot revisi sebelumnya yang tersedia. Perubahan jumlah kriteria, kasus uji dan hasil ditampilkan di daftar. **Export PDF** mengekspor matriks yang sesuai filter aktif, dan **Export XLSX** tersedia di desktop.

Lihat [hasil pemeriksaan standar Requirements](requirements-review.md).

## Planning → Test Plan → Scope & Objectives

Isi **Test objectives** lalu pilih **Save scope**. Kolom In scope, Out of scope, Assumptions & constraints dan pilihan requirement bersifat opsional. Batas tiap kolom teks adalah 4096 byte. Setiap proyek menyimpan satu cakupan yang dapat diperbarui.

Cari requirement aktif berdasarkan ID, judul, modul atau fitur. Indikator menunjukkan jumlah requirement yang dipilih dari seluruh requirement aktif. Pilihan ini tidak mengubah perhitungan Traceability atau hasil eksekusi. Requirement yang diarsipkan disembunyikan dan dilepas dari cakupan saat penyimpanan berikutnya.

Draf tetap ada selama berpindah menu atau proyek dalam sesi yang sama. Pilih **Discard changes** untuk kembali ke data tersimpan. Di desktop, simpan dalam proyek lokal agar data tersedia saat aplikasi dibuka ulang. Pratinjau browser hanya menyimpan data selama sesi halaman.

Lihat [panduan dan acuan sembilan halaman Planning](planning.md).

## Development

- **Scenarios** mencatat alur Positive, Negative, atau Alternative. Pilih AC untuk mengisi draf. Kasus dari contoh AC dapat ditinjau dan dibuat sekaligus. Daftar menandai skenario tanpa kasus.
- **Test Cases** mendukung beberapa AC dari requirement yang sama, hasil per langkah, prioritas, tag, pemilik, estimasi, data set, dan langkah bersama. Peran Mandatory atau Optional terpisah dari jenis Functional atau Performance. Latency lama dibaca sebagai Mandatory Performance. Kasus baru masuk Draft, lalu In review dan Ready. Perubahan definisi atau AC membuka peninjauan dan mempertahankan versi lama. Duplikat, edit massal, dan pratinjau impor CSV/XLSX tersedia.
- **Test Suites** menyimpan urutan kasus tetap atau membentuk daftar dinamis dari tag dan requirement yang berubah. Panel run mengikuti kasus satu per satu dan menyimpan hasil manual pada kasus. Untuk kasus performa, rekam hasil melalui adapter Execution.
- **Test Data** mencatat fixture, dataset per environment, penautan kasus, dan status Ready, Used, atau Broken. Simpan nama environment variable untuk rahasia. Peringatan mendeteksi pola data sensitif yang umum dan tetap memerlukan peninjauan pengguna.
- **Automation Scripts** melacak sumber dan pemetaan kasus. Pemindaian lokal mencari penanda statis `// probem-key:` dan bisa membuka hasil di VS Code. Scaffold Playwright berisi pengaturan pemetaan dan placeholder yang perlu dilengkapi. Commit yang ditemukan berasal dari proyek lokal saat dipindai. Indikator flaky menunjukkan hasil lulus dan gagal pada sampel yang dibandingkan.
- **Coverage** menampilkan bukti per AC dan risiko, memfilter build, manual atau otomatis, dan peran rilis. Seluruh AC terstruktur harus memiliki bukti lulus agar requirement dihitung lengkap. Filter scope mengambil pilihan dari Planning. Ekspor CSV mengikuti baris yang ditampilkan, dan tren memakai snapshot revisi sebelumnya.

## Environment

- **Configuration** membuat salinan profil dan membandingkan build, tier, referensi deployment, prosedur, dan perbedaan nama variabel antarlingkungan. Tautkan endpoint versi dalam lingkungan yang sama untuk membaca field JSON `build` atau `version`. Build berbeda dari target Planning mendapat peringatan. Salinan profil dapat ditautkan ke endpoint dan variabelnya sendiri.
- **Variables** mengenali nama variabel dan referensi seperti `env.PROBEM_TEST_TOKEN`. Pemeriksaan desktop melaporkan ketersediaan di proses Probem. Template .env hanya memuat nama-nama variabel.
- **Endpoints** menjalankan pemeriksaan HEAD ke alamat loopback HTTP(S) ketika diminta dan menyimpan riwayat. Pada proyek pribadi, alamat HTTP lokal dan endpoint HTTPS Staging atau Production yang tersimpan bisa diteruskan ke **HTTP Client**. Tautan endpoint versi perlu dilepas sebelum endpoint dipindah atau dihapus.
- **Dependencies** menautkan kasus yang terdampak dan membandingkan versi alat sistem yang didukung dengan batas versi. **Project Tools** mendeteksi versi lokal dan memeriksa kesiapan runner yang dikonfigurasi.
- **Devices & Browsers** menampilkan hasil terbaru per kasus dan perangkat pada build pilihan. Pilih lingkungan dan perangkat saat mencatat hasil untuk mengisi matriks. Evidence menyimpan metadata konfigurasi saat hasil dicatat.
- **Readiness** menampilkan checklist build, endpoint, alat, dan variabel. Gunakan **Run local checks** untuk menjalankan pemeriksaan, lalu konfirmasi kesiapan. Perubahan konfigurasi menggugurkan kesiapan. Riwayat mencatat konfirmasi, pembatalan dan pengecualian. Pengecualian membutuhkan alasan dan berlaku maksimal 24 jam. Pada proyek terlindungi, hanya QA Lead yang dapat memberikannya setelah baseline disetujui.

Batas tiap daftar katalog adalah 200 entri dan 4096 byte per kolom. Lihat [Readiness, Execution dan Closure](workflow.md) untuk alur pengujian dan arsip.

## Overview

Di Workspace, pilih aksi di bagian atas: **Open local folder**, **Temporary workspace**, atau **Shared projects** (hanya di pratinjau browser). **Open local folder** menyimpan data proyek di dalam folder `.probem`; **Temporary workspace** hilang saat halaman dimuat ulang. Bila sudah ada proyek, daftar **Projects** menampilkan status **Open** atau **Recent**, lokasi folder atau **Session only**, jumlah proyek terbuka dan total, serta tombol remove dari daftar. Bila belum ada proyek, ringkasan singkat menjelaskan pilihan folder lokal dan workspace sementara.

Setelah proyek dipilih, bagian atas Overview menampilkan nama proyek, **Revision**, **Build** atau **No target build**, penanda **Session only** atau **Read-only**, tombol **Download report**, serta status **Release decision**. Status release memakai keputusan dan status tanda tangan: **Signed** atau **Unsigned**; **No-go** yang ditandatangani dan keputusan yang belum ditandatangani memakai penanda berbeda. Klik status tersebut untuk membuka **Release Decision** (tersedia di aplikasi desktop). Persetujuan baseline tidak ditampilkan sebagai tanda tangan rilis.

- **Requirements mapped** menghitung requirement aktif yang memiliki kasus uji.
- **With test evidence** menghitung requirement aktif yang memiliki setidaknya satu hasil eksekusi dengan bukti terisi pada revisi ini. Hasil gagal juga merupakan bukti. Beberapa percobaan untuk requirement yang sama hanya dihitung satu kali.
- **Cases passed** menghitung kasus dengan hasil terakhir Pass dari semua kasus. Angka ini memakai penyebut berbeda dari pass rate pada Metrics & Analytics yang hanya memakai hasil konklusif.
- Ketiga angka tersebut tampil sebagai tile ringkas bila datanya ada. Proyek tanpa requirement atau test case tidak menampilkan tile kosong.
- **Needs attention** muncul bila ada kasus gagal, defect terbuka, klarifikasi penghambat, risiko tinggi atau kritis yang belum selesai, milestone/deliverable/tindakan mitigasi terlambat, atau requirement tanpa bukti. Setiap baris membuka halaman tujuan. Buka **Requirements without evidence** untuk melihat ID requirement dan membuka halaman pengujian yang sesuai.
- **Latest results** memakai percobaan terakhir tiap kasus. Bila belum ada test case, panel diringkas menjadi tautan ke **Traceability**. **View evidence** membuka Evidence.
- Bila belum ada requirement aktif, panel **First steps** menautkan ke **Details**, **Traceability**, dan **Manual Testing** tanpa mewajibkan urutan tahap.
- **Test lifecycle** tersusun sebagai grid adaptif berisi enam kartu tahap yang bisa dibuka: tiga kolom saat ruang cukup, dua kolom pada lebar sedang, dan satu kolom padat di layar sempit. Setiap tahap membuka halaman terkait tanpa mengharuskan urutan tertentu. **Open reports** membuka Reports (tersedia di aplikasi desktop).
- Pengguna dengan akses baca saja melihat ringkasan progres read-only dan tetap dapat membuka halaman tujuan tanpa mengubah data.

## Navigasi atas

Klik **Workspace** atau nama proyek untuk kembali ke Overview. Klik tahap seperti **Analysis** untuk memilih menu, atau nama induk seperti **Requirements** untuk memilih submenu. **All stages** membuka daftar tahap. Di Overview, klik **Overview** untuk membuka daftar tersebut. Gunakan tombol panah, Enter dan Escape saat menavigasi dengan keyboard. Draf tetap tersedia ketika berpindah lewat jalur ini.

Jika submenu yang dibuka melewati tepi area menu, daftar sidebar bergulir seperlunya agar tombol induk dan item awal terlihat; fokus keyboard tetap pada tombol induk.

Daftar hasil dan tabel yang panjang bergulir di area fokusnya sendiri; header kolom tetap terlihat selama area tersebut digulir.

Buka kartu tahap **Test lifecycle** untuk melihat rekap tiap submenu dan berpindah langsung ke halaman terkait. Menu **Project Settings → Workflow** pada desktop menampilkan ringkasan lifecycle yang sama dari revisi aktif dan menyediakan pintasan ke halaman tahap, tanpa mengubah data proyek. **Execution & defects** menghitung semua percobaan termasuk retest dan defect baru pada revisi aktif selama 7 atau 30 hari kalender lokal. Defect lama tanpa tanggal pembuatan tidak masuk grafik dan tetap dihitung pada status defect. **Attempts by test type** menghitung seluruh percobaan pada revisi aktif, termasuk pengulangan.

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

Status keluar proses berlaku untuk seluruh perintah. Untuk mencatat bukti per kasus, gunakan impor laporan di menu pengujian yang sesuai. Runner Podman di **Tools & Integrations** tetap menggunakan suite terisolasi.

Pencarian mencakup folder utama dan tiga tingkat subfolder, hingga 1.000 entri dan 100 komponen per repo. Penanda komponen meliputi `package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`, `pom.xml`, `build.gradle`, `build.gradle.kts` dan `composer.json`. Untuk komponen yang lebih dalam, tautkan foldernya langsung. Maksimal 20 tautan per proyek.

Eksekusi langsung tersedia di Linux dengan GNU timeout untuk skrip `test`, `e2e` dan varian dengan pemisah `:` atau `-`. Lockfile terdekat hingga root repo menentukan Bun, pnpm, Yarn atau npm. Tanpa lockfile, Probem memakai npm. Batas per eksekusi 120 detik dan 64 KiB keluaran. Panel menyimpan hasil terakhir dalam memori selama proyek terbuka.
