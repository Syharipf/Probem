# Dari Execution sampai Closure

Semua menu bisa dibuka tanpa urutan wajib. Untuk menyimpan pekerjaan, buka proyek lokal di Probem desktop. Pratinjau browser dan workspace tanpa proyek menyimpan perubahan selama sesi halaman. Keduanya bisa digunakan untuk mencoba alur manual dan membaca metrik. Gunakan desktop untuk impor, runner, persetujuan, tanda tangan, snapshot, ekspor dan pemulihan.

## Persiapan

1. Buat requirement dan kasus uji. Pilih peran Mandatory untuk pengujian wajib atau Optional untuk kasus tambahan. Gunakan jenis Performance untuk hasil JMeter dan k6. Gunakan mapping key unik dan tinjau kasus sampai Ready.
2. Di **Scope & Objectives**, isi ringkasan rencana dan target build. Untuk persetujuan baseline, petakan semua requirement aktif ke kasus uji, sertakan setidaknya satu kasus Mandatory dan selesaikan catatan pertanyaan lama. Pilihan cakupan di Planning tidak membatasi pemeriksaan ini.
3. Di **Readiness**, periksa build, akses, data, target dan plugin sebelum mengonfirmasi kesiapan. Pada proyek pribadi pengujian bisa dimulai setelah konfirmasi. Keputusan Go tetap membutuhkan baseline yang disetujui. Pada proyek terlindungi, lead harus menyetujui baseline dan mengonfirmasi kesiapan sebelum tester mencatat hasil.
4. Jika lingkungan berubah, batalkan kesiapan dengan mencatat alasannya. Untuk mengubah baseline yang telah disetujui, gunakan **Start revision**. Snapshot menyimpan keadaan sebelumnya. Revisi baru mempertahankan kasus dan defect, serta mengosongkan hasil eksekusi, waiver, kesiapan dan tanda tangan.

## Execution

Pada proyek pribadi di desktop, buka **Execution → API Testing → HTTP Client**. Pilih kasus non-performa, URL HTTP loopback atau endpoint HTTPS yang disimpan di Staging atau Production, metode, dan status harapan (200–599). POST, PUT dan PATCH mendukung JSON opsional hingga 64 KiB. Permintaan yang mengubah data pada endpoint Production meminta konfirmasi. Token dapat dibaca dari nama variabel lingkungan setelah memilih endpoint tersimpan.

Gunakan **Optional response checks** untuk memeriksa isi body, nilai header, dan waktu hingga header diterima. **Save endpoint and status to test case** menyimpan endpoint, metode, status dan batas waktu. Bukti menyimpan origin dan hasil pemeriksaan. Permintaan dibatasi 10 detik, dan pemeriksaan body membaca hingga 256 KiB. Redireksi dikembalikan sebagai status respons.

**Test Runs** mengelompokkan pengujian per build dan revisi. Tetapkan kasus dan tester, simpan draft per langkah, tempel screenshot, lalu lanjutkan pengujian setelah jeda. Blocked dan Skipped membutuhkan alasan. Setelah ada hasil, bandingkan run atau buat retest dari kasus gagal dan terhambat.

**Manual Testing**, **Manual API**, **Manual security**, **Manual accessibility** dan **Compatibility Testing** mencatat hasil pengujian yang dilakukan pengguna. Pilih kasus, hasil, lingkungan dan perangkat yang sesuai. **Evidence** menampilkan percobaan lama, koreksi tambahan, grup kegagalan, hasil yang dikarantina dan p95. ZAP dan axe-core mendukung catatan triage pada hasil impor. Ekspor ZIP run mencakup bukti teks yang disensor dan dapat menyertakan lampiran asli.

| Menu | Impor desktop | Pemetaan |
| --- | --- | --- |
| Playwright | JSON Playwright atau XML JUnit | JSON memakai project/suite/test, JUnit memakai suite/classname/testcase. Gunakan mapping key kasus non-latensi |
| JMeter | JTL CSV atau XML | Label mengikuti mapping key kasus Latency |
| Cypress, Selenium | JUnit XML | Gunakan `suite/classname/testcase` dari XML untuk mapping key. Karakter `/` di dalam segmen menjadi `%2F` dan `%` menjadi `%25`. |
| Newman | Laporan JSON hasil eksekusi koleksi Postman | `newman`. Permintaan atau assertion yang gagal menghasilkan fail. Tanpa assertion atau dengan pemeriksaan tertunda, hasil bisa unknown. |
| k6 | JSON ringkasan dengan metrics | `k6`, gate Latency. Sedikitnya lima permintaan HTTP, p95 ≤ 300 ms, tanpa kegagalan, checks dan thresholds terpenuhi. Laporan agregat tidak memiliki sampel individual. |
| Lighthouse | LHR JSON dengan kategori accessibility | `lighthouse`. Menilai audit aksesibilitas otomatis. Pemeriksaan manual tetap terpisah. |
| axe-core | JSON hasil axe.run | `axe`. Pelanggaran menghasilkan fail. Tanpa pelanggaran tetapi ada pemeriksaan yang belum lengkap, hasilnya unknown. |
| OWASP ZAP | Laporan JSON lokal berisi site dan alerts | `zap`. Hanya menghitung temuan menurut risiko. Temuan Low, Medium atau High menghasilkan fail. Tanpa pemindaian aktif. |

Untuk laporan agregat, buat satu kasus per kunci di **Development → Test Repository → Test Cases**. Pilih jenis Performance untuk JMeter dan k6, serta peran rilis sesuai kebutuhan. Buka **Environment → Readiness**, lalu pilih alat di **Execution**. Pilih format, isi receipt dan build, opsional pilih test run terbuka, lalu klik **Choose and preview report**. Tinjau kecocokan, pasangkan entri yang belum cocok, atau pilih untuk melewatinya sebelum impor. Laporan UTF-8 dibatasi 4 MiB. Untuk dataset tertentu, gunakan kunci kasus diikuti `::` dan ID dataset. Hasil menyimpan versi test case, build dan referensi ke laporan asli.

Masukkan receipt unik untuk satu impor. Mengulang receipt dengan laporan identik tidak menggandakan hasil. Periksa [kontrak plugin](plugins.md) untuk format dan penanda akhir laporan. Delapan profil [suite contoh](local-suites.md) bisa dijalankan jika [runner lokal](runner.md) sudah disiapkan. Menyimpan referensi skrip tidak menginstal runner.

Di **Project Settings → CI Workflows**, periksa cabang, commit, dan nama file workflow lokal. **Export CI manifest** menyimpan revisi, commit dan daftar berkas sebagai JSON. Jika CI memiliki akses ke folder workspace, terbitkan **CI import token** dari pengaturan MCP desktop dan simpan sebagai rahasia `PROBEM_CI_TOKEN`, siapkan mapping kasus dan readiness, lalu jalankan:

```sh
probem import-report --project /path/to/project --format pw --report report.json --receipt "${CI_RUN_ID}" --build "${TARGET_BUILD}"
```

Gunakan ID CI yang stabil untuk retry pada laporan yang sama. CLI memeriksa token, target build, readiness, mapping dan duplikasi sebelum menyimpan hasil.

Di **Defects**, pilih hasil fail terbaru atau langkah yang gagal untuk membuat laporan. Catat severity, priority, kasus lain yang terdampak dan workaround untuk known issues. Gunakan antrean **Ready for retest** untuk pengujian ulang pada target yang sama. Defect yang telah diperiksa ulang dapat ditutup atau dibuka kembali. Ekspor tersedia sebagai draft Markdown untuk GitHub Issues dan CSV untuk Jira.

## Closure

- **Metrics & Analytics** menampilkan cakupan requirement, AC dan risiko, hasil per kasus termasuk Skipped dan Not run, serta sebaran defect menurut modul, severity dan umur. Klik status untuk melihat kasus penyusunnya. Rasio lulus memakai kasus konklusif pada build target. Snapshot revisi sebelumnya menjadi dasar perbandingan rilis.
- **Quality Gates** menampilkan status aturan dan tautan untuk menindaklanjuti hambatan. QA Lead dapat memilih Hotfix atau Major release, menyesuaikan ambang dan memeriksa riwayat perubahannya. Tes performa membutuhkan setidaknya lima sampel, p95 maksimal 300 ms, dan bukti yang memenuhi kriteria alat. Waiver berlaku untuk hasil fail yang dipilih sampai tenggat.
- **Release Decision** menghitung Go, Conditional atau No-go dan menjelaskan aturan yang mendasarinya. Conditional memerlukan tindakan, pemilik dan tenggat. Kebijakan dapat mewajibkan QA Lead mencatat persetujuan dua orang untuk bukti saat ini. Catat known issues di Defects beserta workaround, serta rencana rollback dan pemeriksaan setelah rilis. **Sign decision** menyimpan backup sebelum mencatat keputusan.
- **Reports** menyimpan data lewat **Freeze snapshot**. Buka pratinjau untuk membandingkan snapshot, memeriksa sensor teks bebas, menyalin catatan rilis, atau mengekspor HTML dan ringkasan PDF satu halaman. SHA-256 tersedia sebagai berkas pendamping HTML dan sebagai checksum hasil ekspor PDF.
- **Lessons Learned** mencatat pelajaran, kategori penyebab, defect terkait dan verifikasi dampak. Tandai tindak lanjut agar tindakan terbuka muncul di Planning.
- **Archive** menampilkan backup lokal dan riwayat aktivitas. Proyek folder juga menyimpan [salinan lokal](stlc-files.md) di `.probem/backups/`. Gunakan **Verify and preview restore** untuk memeriksa integritas dan melihat perubahan sebelum memulihkan. Pemulihan membuat backup pengaman, mengganti data tersimpan dan mengosongkan kesiapan serta tanda tangan. Target masa simpan menandai backup lama. **Save encrypted backup** memakai GnuPG dan tar untuk menyimpan salinan ke luar folder proyek dengan fingerprint kunci enkripsi lokal. **Verify encrypted backup** memeriksa arsip dengan kunci privat yang cocok. Untuk pemulihan folder, buka arsip dengan GnuPG dan ekstrak ke folder baru, lalu pilih `.probem` hasil ekstraksi melalui **Restore from backup**.

Pada proyek terlindungi, persetujuan, waiver, tanda tangan dan pemulihan membutuhkan akses lead. Pembuatan revisi dan pencatatan eksekusi menggunakan akses tester.
