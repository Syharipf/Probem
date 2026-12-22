# Dari Execution sampai Closure

Semua menu bisa dibuka tanpa urutan wajib. Untuk menyimpan pekerjaan, buka proyek lokal di Probem desktop. Pratinjau browser dan workspace tanpa proyek menyimpan perubahan selama sesi halaman. Keduanya bisa digunakan untuk mencoba alur manual dan membaca metrik. Gunakan desktop untuk impor, runner, persetujuan, tanda tangan, snapshot, ekspor dan pemulihan.

## Persiapan

1. Buat requirement dan kasus uji. Pilih gate Mandatory untuk pengujian wajib, Latency untuk hasil JMeter dan k6 atau Optional untuk kasus tambahan. Gunakan mapping key yang unik untuk setiap kasus.
2. Di **Scope & Objectives**, isi ringkasan rencana dan target build. Untuk persetujuan baseline, petakan semua requirement aktif ke kasus uji, sertakan setidaknya satu kasus Mandatory dan selesaikan catatan pertanyaan lama. Pilihan cakupan di Planning tidak membatasi pemeriksaan ini.
3. Di **Readiness**, periksa build, akses, data, target dan plugin sebelum mengonfirmasi kesiapan. Pada proyek pribadi pengujian bisa dimulai setelah konfirmasi. Keputusan Go tetap membutuhkan baseline yang disetujui. Pada proyek terlindungi, lead harus menyetujui baseline dan mengonfirmasi kesiapan sebelum tester mencatat hasil.
4. Jika lingkungan berubah, batalkan kesiapan dengan mencatat alasannya. Untuk mengubah baseline yang telah disetujui, gunakan **Start revision**. Snapshot menyimpan keadaan sebelumnya. Revisi baru mempertahankan kasus dan defect, serta mengosongkan hasil eksekusi, waiver, kesiapan dan tanda tangan.

## Execution

Pada proyek pribadi di desktop, buka **Execution → API Testing → HTTP Client**. Pilih kasus non-latensi, masukkan URL HTTP pada `localhost`, `127.0.0.1` atau `[::1]`, metode dan status harapan (200–599). Klik **Send & record**. GET, HEAD dan DELETE tidak memakai body. POST, PUT dan PATCH mendukung JSON opsional hingga 64 KiB. Hanya gunakan layanan uji yang Anda izinkan, terutama untuk metode yang mengubah data.

Klien membandingkan status HTTP dan mengukur waktu hingga header diterima. Bukti menyimpan metode, origin, status harapan dan aktual serta durasi. Path, query, body dan header tidak ikut disimpan. Permintaan dibatasi 10 detik tanpa proxy atau pengalihan otomatis. Jika tidak ada respons, kesalahan ditampilkan tanpa mencatat status HTTP palsu. Untuk memeriksa isi respons atau layanan eksternal, gunakan alat terpisah dan catat hasil lewat mode manual.

**Manual Testing**, **Manual API**, **Manual security**, **Manual accessibility** dan **Compatibility Testing** mencatat hasil pengujian yang dilakukan pengguna. Pilih kasus non-latensi, pilih pass, fail, blocked atau skipped, lalu catat bukti. Pencatatan manual tidak melakukan pemindaian atau mengirim permintaan ke target. Gunakan **Evidence** untuk meninjau riwayat, sumber dan bukti. Percobaan ulang pada kasus yang sama menggantikan hasil sebelumnya untuk perhitungan terkini.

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

Untuk laporan agregat, buat satu kasus per kunci di **Development → Test Repository → Test Cases**. Gunakan Mandatory atau Optional kecuali JMeter dan k6. Buka **Environment → Readiness**, lalu pilih alat di **Execution**. Pilih **Report format**, isi **Receipt key** dan klik **Choose report and import**. Laporan harus UTF-8 dengan ukuran maksimum 4 MiB.

Masukkan receipt unik untuk satu impor. Mengulang receipt dengan laporan identik tidak menggandakan hasil. Periksa [kontrak plugin](plugins.md) untuk format dan penanda akhir laporan. Delapan profil [suite contoh](local-suites.md) bisa dijalankan jika [runner lokal](runner.md) sudah disiapkan. Menyimpan referensi skrip tidak menginstal runner.

Di **Project Settings → Integrations → Local CI workflows**, periksa cabang dan commit Git, nama file di `.github/workflows/` serta `.gitlab-ci.yml` jika tersedia. **Export CI manifest** menyimpan revisi, commit dan daftar berkas sebagai JSON. Tidak ada koneksi akun, pembacaan isi workflow atau sinkronisasi ke GitHub atau GitLab. Untuk memasukkan hasil CI, gunakan tautan alat dan pilih laporan yang sudah ada di komputer.

Di **Defects**, pilih hasil fail terbaru dan catat masalah. Lanjutkan dari Open ke Triaged, Fixing dan Ready for retest. Jalankan ulang kasus yang sama. Hasil pass menutup defect yang menunggu pengujian ulang, sedangkan hasil lain membukanya kembali.

## Closure

- **Metrics & Analytics** menunjukkan cakupan requirement, hasil konklusif, rasio lulus dan defect tertutup. Rasio lulus dihitung dari jumlah pass dibagi jumlah pass dan fail pada hasil terakhir per kasus. Tanda pisah berarti belum ada pembagi.
- **Quality Gates** memeriksa baseline dan hasil kasus. Gate Latency memerlukan sedikitnya lima sampel dan p95 maksimal 300 ms untuk lulus. Waiver hanya tersedia untuk hasil fail terakhir pada gate Latency. Catat risiko, pemilik dan waktu kedaluwarsa. Waiver berlaku untuk percobaan tersebut sampai waktu yang ditentukan.
- **Release Decision** menghitung Go, Conditional atau No-go. Baseline dan kesiapan harus valid. Kasus wajib harus lulus. Defect yang belum ditutup juga dapat menghambat rilis pada kasus opsional. Waiver latensi yang sah dapat menghasilkan Conditional jika semua pemeriksaan lain terpenuhi. **Sign decision** mencatat keputusan yang berlaku beserta alasan, termasuk No-go. Tinjau ulang setelah perubahan atau berakhirnya waiver.
- **Reports** membuat snapshot data tersimpan lewat **Freeze snapshot**. Pilih Test plan, Traceability matrix, Case catalog, Run log, Defect register atau Release closure, kemudian pilih **Export HTML** pada snapshot yang diinginkan. Lokasi file ditampilkan setelah ekspor. Penyembunyian teks bebas aktif secara default. Periksa hasil sebelum membagikannya.
- **Lessons Learned** mencatat pembelajaran dan tindak lanjut proyek. Perubahan catatan ini mempertahankan tanda tangan selama keputusan tidak berubah.
- **Archive** menampilkan riwayat aktivitas dan backup lokal. Selain titik pemulihan di database, proyek folder desktop menyimpan [salinan lokal](stlc-files.md) di `.probem/backups/`. Snapshot laporan dan backup pemulihan memiliki fungsi terpisah. Sebelum memulihkan, simpan atau batalkan draf. Pemulihan membuat backup pengaman, mengganti data tersimpan dan menghapus status siap serta tanda tangan. Konfirmasi ulang kesiapan sebelum melanjutkan.

Pada proyek terlindungi, persetujuan, waiver, tanda tangan dan pemulihan membutuhkan akses lead. Pembuatan revisi dan pencatatan eksekusi menggunakan akses tester.
