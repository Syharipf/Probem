# Verifikasi plugin

Tim integrasi menilai setiap tuple engine, versi adapter, format, profil, runtime, OS dan arsitektur secara terpisah. Matriks ini berisi rencana. Seluruh integrasi berstatus belum diverifikasi. Playwright mendokumentasikan reporter JSON dan JUnit. JMeter mendukung hasil CSV dan XML dengan field yang bergantung konfigurasi. [Playwright Reporters](https://playwright.dev/docs/test-reporters), [JMeter Listeners](https://jmeter.apache.org/usermanual/listeners.html)

| Fixture | Format | Impor R1 | Eksekusi terkelola R2 | Pemetaan dan kesenjangan |
| --- | --- | --- | --- | --- |
| PV-01 | Playwright JSON | Normalisasi suite/test/project/retry | Pin runner, browser dan reporter JSON, lalu normalisasi lewat adapter impor | Simpan setiap retry yang tersedia. Cocokkan ID kasus lewat mapping. Uji hasil flaky, skip, timeout, file parsial, dan lampiran. |
| PV-02 | Playwright JUnit XML | Peta suite dan testcase plus failure/error/skipped | Jalankan suite dengan reporter JUnit dan profil yang sama | Percobaan atau identitas project yang tidak tersedia tetap unknown. Gunakan JSON jika kebijakan memerlukan riwayat retry utuh. |
| PV-03 | JMeter CSV JTL | Validasi header, delimiter, encoding, timestamp, elapsed, label, success | Pin JMeter dan JDK, gunakan CLI dan profil simpan CSV | Definisikan label ke slot dan agregasi per window. Tolak CSV tanpa header bila profil posisi kolom belum terdaftar. |
| PV-04 | JMeter XML JTL | Validasi struktur, field wajib, dan lingkup parent versus sub-sample | Jalankan profil XML yang sama dan gunakan parser impor | Fixture menentukan populasi sample tanpa hitung ganda. Nonaktifkan entitas eksternal dan batasi kompleksitas. |

Usulan kandidat pertama ialah Linux x86_64, Windows x86_64 dan macOS arm64. Tim memilih versi engine, browser/JDK, dan adapter yang dipin sebelum pengujian. Untuk tiap tuple, simpan checksum fixture, konfigurasi, build, OS/arsitektur, versi semua komponen, hasil per slot dan attempt, hitungan status, dan perbandingan dengan oracle. Impor kembali artefak dari managed run untuk memeriksa paritas ID, status, hitungan, dan durasi dalam presisi format. Uji file kosong/rusak, duplikat, konflik, kuota, pembatalan, dan hasil tidak lengkap. Catat penyimpangan yang diizinkan oleh profil tanpa menyembunyikan metadata yang hilang. Tanggal, pelaksana dan artefak laporan wajib sebelum menyatakan dukungan.

## Kepercayaan dan eksekusi

1. Setujui digest suite, runtime, konfigurasi, dan daftar host tujuan untuk proyek serta lingkungan berizin. Impor hanya membaca artefak. Eksekusi menerima konfigurasi terstruktur dan argumen yang diizinkan.
2. Jalankan suite dalam sandbox berprivilege minimum tanpa akses ke data proyek lain atau penyimpanan domain. Gunakan direktori kerja sementara, input read-only, egress terbatas, dan tanpa unduhan runtime spontan. Tolak managed run jika platform tidak dapat menegakkan isolasi yang disyaratkan.
3. Terapkan kuota CPU, memori, proses, disk, ukuran keluaran, concurrency, dan timeout. Profil usulan awal ialah 2 CPU, RAM 2 GiB, disk 1 GiB dan 15 menit per job. Ambil secret dari penyimpanan yang berwenang dengan lingkup job dan redaksi log. Simpan hanya referensi secret pada konfigurasi.
4. Untuk cancel, tandai permintaan atomik, hentikan grup proses dan paksa setelah masa tenggang profil, lalu verifikasi proses turunan berhenti. Simpan status cancelled dan karantina keluaran parsial. Bandingkan epoch sebelum menerima hasil. Jika completion menang lebih dulu, pertahankan status terminal.
5. Rekam bukti mentah, digest, versi, konfigurasi, batch, dan waktu. Profil threshold mencatat unit, operator, target, populasi, minimum sampel, dan toleransi missing. Exit code atau report tanpa metrik wajib tidak membuktikan gate lulus. Hasil kosong, parsial atau metadata yang hilang memberi gate unknown kecuali aturan terversi membuktikan cakupan memadai.

Lihat [kontrak](contracts.md) dan [penerimaan](acceptance.md).
