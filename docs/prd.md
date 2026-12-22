# PRD Probem

Dokumen ini membantu pemilik produk dan QA lead menetapkan cakupan serta prioritas Probem. Kebutuhan yang bisa diuji ada di [SRS](srs.md).

## Pengguna dan hasil yang diharapkan

| Pengguna | Pekerjaan | Hasil |
| --- | --- | --- |
| QA lead | Menentukan risiko, baseline, dan kesiapan | Setiap risiko tinggi punya penanggung jawab dan kriteria keluar |
| Tester | Mendesain dan menjalankan tes manual | Langkah, hasil aktual, bukti, dan temuan tercatat per percobaan |
| Automation engineer | Mengimpor atau menjalankan suite | Hasil terhubung ke versi kasus, build, dan konfigurasi yang tepat |
| Pemilik rilis | Menimbang risiko sisa | Keputusan bisa ditelusuri ke snapshot, temuan, dan waiver |
| Auditor | Memeriksa histori berdasarkan izin | Dokumen dapat ditelusuri sampai sumber dan aktor |

## Cakupan produk

Satu workspace berpola multi-proyek seperti Orca membuka beberapa konteks proyek secara bersamaan. Tab, draf, antrean, log, dan ekspor mengikuti proyek asal meski pengguna berpindah tab. Tim memakai alur STLC yang sama untuk FR dan kebutuhan kualitas sistem yang diuji, termasuk asesmen keamanan defensif pada lingkungan yang diotorisasi. Pengguna dapat mendefinisikan metode manual, pengukuran, atau otomatisasi per kriteria. Kemampuan runner bawaan bergantung pada matriks dukungan plugin.

## Roadmap dan gerbang

| Tahap | Lingkup | Gerbang |
| --- | --- | --- |
| R1 Fondasi dan import-first | Desktop offline, STLC manual, dokumen, impor Playwright/JMeter untuk tuple yang lulus | Isolasi, baseline, pemulihan, rekonsiliasi laporan, dan fixture impor lulus |
| R2 Hybrid penuh | Tambah eksekusi terkelola terisolasi, pembatalan, batas sumber daya, serta paritas dengan impor. Metode manual dan bukti eksternal tetap tersedia untuk semua karakteristik kualitas | Uji sandbox, provenance, batas metrik, dan matriks runner lulus |
| R3 Web opsional | Self-hosted, kolaborasi dalam satu otoritas per proyek, transfer eksplisit | Tolak penulisan usang dan uji pemulihan serta transfer gagal |

Asumsi untuk keputusan produk meliputi sistem operasi yang akan didukung, profil kapasitas, kebijakan retensi, kebutuhan web, dan ambang kualitas per proyek. Skenario demonstrasi ada di [laporan](reporting.md) dan [penerimaan](acceptance.md).
