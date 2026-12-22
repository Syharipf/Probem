# Dokumen, metrik, dan grafik

QA lead memakai spesifikasi ini untuk mereproduksi laporan dan memeriksa dasar keputusan. ISO/IEC/IEEE 29119-3:2021 mendeskripsikan template dokumentasi keluaran proses pengujian pada Part 2. Artefak Probem mengadaptasi praktik dokumentasi sesuai kebutuhan proyek. Pemetaan ini tidak menyatakan kepatuhan atau sertifikasi. [ISO/IEC/IEEE 29119-3:2021](https://www.iso.org/standard/79429.html)

## Snapshot dan keluaran

Bekukan project ID, baseline, build, lingkungan, daftar slot, cutoff transaksi, seluruh attempt dan referensi bukti yang relevan, revisi defect/waiver, aturan agregasi, filter, versi template dan zona tampilan. Simpan manifest dan digest, serta snapshot ID pada setiap dokumen. Ekspor ulang memakai manifest yang sama. Perubahan filter atau data membuat snapshot baru. Pertahankan kontrol akses untuk unduhan dan redaksi untuk distribusi.

| Dokumen | Isi minimum | Contoh jejak pada snapshot SS1 |
| --- | --- | --- |
| Plan | Tujuan, scope, risiko, jadwal, peran, strategi, kriteria masuk/keluar | B1 memasukkan REQ-F07 checkout dan REQ-N02 latensi, risiko RK1/RK2 |
| RTM | Revisi kebutuhan → kondisi → kasus → slot → hasil → defect | REQ-F07@1 → CO7 → C7@2 → S1 → A11/A12 → D9. REQ-N02@1 → CO8 → C8@1 → S2 → A21 → D10 |
| Katalog kasus | Kasus dan revisi, prasyarat, data, metode, langkah/oracle | C7@2 validasi total checkout; C8@1 uji p95 ≤ 300 ms dengan sekurangnya 5 sampel pada profil demo |
| Log run | Build, lingkungan, slot, attempt, waktu, status, bukti dan provenance | R1 pada build 42/staging. S1 manual A11 fail bukti E11, A12 pass bukti E12. S2 impor JMeter A21 fail bukti E21 |
| Daftar defect | Keparahan, pemilik, status, bukti, retest dan risiko | D9 dari A11 ditutup setelah A12. D10 dari A21 masih open |
| Penutupan | Kriteria, status, risiko sisa, waiver, keputusan dan pembelajaran | SS1 menunjukkan checkout lulus sesudah retest. Gate latensi gagal dan tanpa waiver, sehingga no-go |

Ekspor usulan adalah Markdown/PDF untuk dokumen, CSV untuk data tabel dan PNG untuk grafik dengan data tabel ekuivalen. Sajikan setiap seri dengan unit dan arti status. Netralisasi formula yang berasal dari teks pengguna saat mengekspor CSV.

## Perhitungan

Filter proyek, baseline, build, lingkungan, run, tag dan risiko menentukan himpunan slot terencana lebih dulu. Jendela waktu UTC setengah terbuka membatasi attempt yang boleh ikut dan tidak menghapus slot terencana. Filter status untuk penelusuran tabel tidak mengubah denominator kartu. Pilih attempt terminal terbaru per slot menurut ordinal; tampilkan semua retry di log. Running tidak menimpa hasil terminal sebelumnya. Latest cancelled/blocked/skipped/error tetap ditampilkan dan tidak dianggap pass/fail. Nol denominator ditampilkan sebagai N/A.

| Metrik/grafik | Rumus dan tampilan |
| --- | --- |
| Cakupan desain | Kebutuhan applicable dengan kasus baseline dalam lingkup / total kebutuhan applicable. Tampilkan N/A terpisah. |
| Kemajuan konklusif | Slot latest pass atau fail / semua slot. Batang bertumpuk menampilkan pass, fail, blocked, skipped, error, cancelled dan missing. |
| Pass rate | Slot latest pass / slot latest pass atau fail. Tampilkan numerator dan denominator serta kemajuan di sebelahnya. |
| Retry | Jumlah seluruh attempt setelah ordinal pertama dalam slot pada snapshot, sesuai filter waktu. Tampilkan jumlah attempt dan slot yang diulang terpisah. |
| Defect | Hitung ID unik pada status snapshot, kelompokkan keparahan dan status. Tren hanya membandingkan snapshot dengan konfigurasi filter sepadan. |
| Latensi p95 | Urutkan sample valid dari satu konfigurasi, pilih indeks 1-based ceil(0,95 × n). Gunakan sampel mentah dari attempt performa terpilih, termasuk respons gagal yang durasinya valid. Laporkan sample count, error count, dan data hilang. Jangan gabungkan percentile antar run dengan rata-rata. Gate unknown jika minimum atau data wajib tidak terpenuhi. |

Contoh SS1 memakai enam slot. S1 fail lalu pass, S2 fail, S3 blocked, S4 skipped, S5 missing, S6 pass. Kemajuan 3/6 atau 50%, pass rate 2/3 atau 66,7%, dan satu retry. Grafik status memuat 2 pass, 1 fail, 1 blocked, 1 skipped dan 1 missing. Grafik latensi untuk S2 memakai 100, 120, 150, 220 dan 400 ms. Indeks p95 adalah 5 dan hasil 400 ms, sehingga gate ≤ 300 ms gagal. Bila E21 hilang, status gate menjadi unknown pada snapshot baru, dengan alasan dan jumlah sampel valid. SS1 tetap memberikan angka awal selama artefak yang dirujuk tersedia sesuai retensi. Lihat [penerimaan](acceptance.md).

## Manifest fixture SS1

Fixture sintetis P1/B1/R1/build 42/staging menggunakan cutoff 10.05 UTC pada 21 Desember 2026, zona UTC, policy P-GATE@1, template T1 dan seluruh slot berikut. Window pengukuran 10.00–10.05 UTC, batas akhir eksklusif. Dataset memuat REQ-F07@1, REQ-N02@1, REQ-N03@2 (semua applicable dan terpetakan), serta REQ-N04@1 (safety N/A dengan alasan sistem katalog tanpa fungsi kendali fisik, disetujui QA lead). Denominator desain 3, numerator 3, cakupan 100%. Profil demo mensyaratkan minimum lima sampel dan missing tolerance 0. Satu sampel hilang menjadikan gate unknown jika bukti tersisa belum membuktikan fail.

| Slot | Jejak baseline, attempt dan bukti | Baris grafik |
| --- | --- | --- |
| S1 | REQ-F07@1 → CO7 → C7@2 → A11 fail/E11, A12 pass/E12 → D9 closed | Pass, satu retry |
| S2 | REQ-N02@1 → CO8 → C8@1 → A21 fail/E21 → D10 open | Fail, lima sampel 100/120/150/220/400 ms |
| S3 | REQ-F07@1 → CO7 → C9@1 → A31 blocked/E31, fixture belum siap | Blocked |
| S4 | REQ-F07@1 → CO7 → C10@1 → A41 skipped/E41, operator melewati variasi nonwajib | Skipped |
| S5 | REQ-F07@1 → CO7 → C11@1 → belum ada attempt | Missing |
| S6 | REQ-N03@2 → CO9 → C12@1 → A61 pass/E61 → G-SEC pass | Pass |

REQ-N03@2 mensyaratkan akun viewer ditolak untuk aksi perubahan konfigurasi pada sistem yang diuji. CO9 menguji batas izin satu proyek. C12@1 melakukan pemeriksaan defensif dengan akun uji viewer dan mengecek status penolakan serta konfigurasi tetap utuh. E61 menyimpan hasil dan bukti audit yang disanitasi. G-SEC wajib, nonwaivable. P-GATE@1 menetapkan A12 untuk gate checkout, A21 untuk gate latensi waivable, dan A61 untuk G-SEC. Variasi S3–S5 dilaporkan sebagai risiko cakupan yang perlu ditinjau. SS1 tanpa waiver menghasilkan no-go karena D10 dan gate latensi fail. Varian go mengganti cohort latency dengan 100/120/150/220/250 ms. Varian conditional memakai SS1 dan waiver latensi valid. Varian mandatory unknown menghapus bukti wajib E61 sebelum snapshot dibekukan dan menghasilkan no-go sekalipun waiver latensi valid.
