# Acuan Planning

Gunakan tabel ini untuk meninjau rencana pengujian. Pilih bagian yang relevan dengan proyek. Nomor bagian merujuk ke [silabus ISTQB CTFL v4.0.1](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf).

| Menu | Pertanyaan saat meninjau rencana | Acuan |
| --- | --- | --- |
| Scope & Objectives | Apa tujuan uji, dasar pengujian, batas cakupan, asumsi dan kendalanya? | §5.1.1 |
| Resources & Estimation | Siapa yang bertanggung jawab? Bagaimana kebutuhan waktu, alat dan biaya diperkirakan? | §5.1.1, §5.1.4 |
| Schedule & Milestones | Kapan tiap kegiatan dimulai dan selesai? Apa yang harus tersedia lebih dulu? | §5.1.1–5.1.2 |
| Deliverables | Dokumen atau bukti apa yang diserahkan, kepada siapa dan seberapa sering? | §5.1.1, §5.3.2 |
| Test Types | Aspek apa yang diuji dan pada tingkat mana, misalnya pengujian fungsional di tingkat sistem? | §2.2 |
| Test Techniques | Bagaimana memilih kasus uji, misalnya dengan analisis nilai batas? | Bab 4 |
| Quality Characteristics | Karakteristik mana yang relevan, bagaimana mengukurnya dan mengapa yang lain dikecualikan? | ISO/IEC 25010:2023 |
| Risk Mitigation | Risiko produk atau proyek mana yang diprioritaskan berdasarkan kemungkinan dan dampaknya? Bagaimana menilai risiko yang tersisa setelah mitigasi? | §5.2 |
| Entry & Exit Criteria | Bukti apa yang cukup untuk memulai dan mengakhiri kegiatan pengujian? | §5.1.3 |

## Contoh peninjauan

Untuk fitur unggah berkas dengan batas 10 MiB, pilih pengujian fungsional dan analisis nilai batas. Siapkan berkas berukuran satu byte di bawah batas, tepat pada batas, dan satu byte di atas batas. Sebelum pengujian, pastikan ketiga berkas tersedia dan versi aplikasi diketahui. Untuk menutup pengujian fitur ini, periksa bukti bahwa dua berkas pertama diterima dan berkas terakhir ditolak dengan pesan yang sesuai.

## Batas acuan

[ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) mendefinisikan sembilan karakteristik kualitas produk. Tentukan ukuran dan ambang penerimaan sesuai kebutuhan proyek. [ISO/IEC/IEEE 29119-3:2021](https://www.iso.org/standard/79429.html) membahas templat dokumentasi pengujian. Pemetaan ini menggunakan silabus ISTQB dan ringkasan publik ISO. Verifikasi kepatuhan formal memerlukan pemeriksaan seluruh klausul yang berlaku beserta bukti proyek.

## Penggunaan di Probem

Simpan tiap entri untuk mempertahankannya di proyek lokal. Draf yang berubah tetap tersedia saat berpindah menu selama proyek terbuka. Setiap bagian daftar menerima sampai 200 entri. Batas tiap kolom adalah 4096 byte, kecuali alasan keputusan kualitas yang dibatasi 512 byte.

- **Scope & Objectives** menyimpan ringkasan rencana dan build. Requirement terpilih yang belum Approved atau belum memiliki AC diberi penanda. Pengecualian terstruktur memerlukan alasan, tujuan terukur terhubung ke kriteria Exit, dan asumsi dapat berstatus Unchecked, Verified atau Invalidated. Saran scope memakai perubahan requirement, risiko dan defect terbuka. Cakupan terpilih tidak mengubah pemeriksaan semua requirement aktif.
- **Resources & Estimation** menjumlahkan jam kerja, alokasi, jam aktual, dan cadangan retest maupun regression. Saran estimasi memakai rata-rata jam aktual per test case dari alokasi yang sudah memiliki catatan aktual. Isi minggu alokasi dan kapasitas mingguan untuk memunculkan peringatan beban. Durasi respons k6 atau JMeter tidak dianggap durasi kerja QA.
- **Schedule & Milestones** mengurutkan jadwal berdasarkan tanggal mulai. Rentang satu hari dapat digunakan untuk satu tonggak. Kaitkan dependensi milestone, catat estimasi usaha, dan isi alasan saat tanggal bergeser. Tanggal awal dipertahankan. Peringatan jadwal memakai kapasitas mingguan yang dicatat oleh tim.
- **Deliverables** memerlukan referensi penerimaan untuk status Accepted, mencatat versi, waktu penerimaan, dan alasan penolakan. Perubahan workspace setelah penerimaan memunculkan peringatan pemeriksaan ulang. Draft laporan menggunakan data tersimpan dan dokumen tahap yang dipilih.
- **Test Types** memisahkan jenis dan level tes, menghubungkan requirement, kasus uji serta environment, dan memberi saran dari requirement atau risiko.
- **Test Techniques** menyediakan generator boundary dan equivalence, tabel keputusan dan transisi state, serta sesi exploratory dengan charter, timebox dan temuan. Simpan rancangan sebelum membuat kasus uji yang tertaut. Coverage menampilkan jumlah kasus terkait dan hasil konklusif pada build aktif dibandingkan target.
- **Quality Characteristics** memerlukan alasan untuk setiap keputusan dan ukuran untuk Include. Not reviewed berarti belum ada tinjauan terstruktur. Kaitkan requirement, jenis tes atau kasus. Pengukuran otomatis mendukung k6 p95 dan failure rate serta skor accessibility Lighthouse dari hasil impor terkait.
- **Risk Mitigation** mengurutkan risiko aktif tanpa tindakan berdasarkan skor. Lepas tautan sebelum menghapus risiko. Status Done membutuhkan bukti, Blocked membutuhkan alasan, dan kasus verifikasi dapat dibuat dari tindakan yang tertaut ke risiko.
- **Entry & Exit Criteria** mendukung penilaian manual dan otomatis berdasarkan coverage, eksekusi, defect Critical dan readiness. Entry yang belum terpenuhi memunculkan peringatan, Exit yang belum terpenuhi menghalangi Go. Waiver berlaku jika alasan, penyetuju, bukti dan tenggat tercatat, dan waiver Exit menghasilkan Conditional. Suspend aktif menghentikan rekaman eksekusi. Suspend manual dapat diakhiri setelah semua Resume terpenuhi atau pemicu dilepas. Jika Suspend otomatis masih terpenuhi, QA Lead dapat mencatat waiver bertenggat untuk mengizinkan retest terkontrol.

Ringkasan Planning menunjukkan bagian yang masih kosong atau belum lengkap, perbedaan dengan baseline dan riwayat perubahan. QA Lead atau pengguna Personal dapat menyetujui baseline rencana setelah tujuan, ringkasan dan target build terisi. Template JSON bisa dipindahkan ke proyek lain dan diterapkan pada bagian yang masih kosong. Tautan lokal serta bukti harus ditinjau ulang. Hasil Execution dengan build berbeda atau build tidak tercatat ketika target sudah ditentukan tidak memenuhi coverage build aktif. Saat mengimpor laporan di aplikasi, isi build yang benar-benar menghasilkan laporan. Probem mencocokkannya dengan target dan menyimpan build tersebut pada hasil. Identitas build tidak ditebak dari isi laporan.

Laporan HTML Test plan menyertakan data dari snapshot. Referensi bukti tidak disertakan dalam laporan. Versi tersamarkan menyembunyikan isi teks rencana.
