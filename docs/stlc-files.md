# Data proyek dan dokumen STLC

Klik ikon unduh di samping nama tahap di sidebar atau **Overview → Download report** untuk membuka dialog. Pilih satu tahap atau **All stages**, **Inputs** atau **Outputs**, lalu **PDF** (A4, baca dan cetak) atau **JSON** (olah data). Tekan **Download**. Pilih nama baru jika berkas sudah ada. Opsi **Redact text** menyamarkan teks bebas secara default. Periksa isi sebelum berbagi. Lampiran fisik dan nilai variabel lingkungan tidak disertakan.

Setiap dokumen membaca data tersimpan proyek saat diunduh. Draf tidak ikut. Tidak perlu mengimpor ulang dokumen dari tahap sebelumnya. Berkas yang sudah diunduh tetap berisi data saat ekspor. Semua menu bisa digunakan dalam urutan apa pun.

| Tahap | Masukan | Keluaran dan pemeriksaan |
| --- | --- | --- |
| Analysis | Sumber requirement dan kriteria penerimaan yang dimasukkan pengguna | Requirement, risiko, pertanyaan, testability, matriks keterlacakan (RTM), bahan penilaian kelayakan otomasi |
| Planning | Hasil Analysis termasuk RTM | Lingkup, strategi, estimasi, jadwal, mitigasi, kriteria masuk dan keluar |
| Development | Hasil Analysis dan Planning | Skenario, kasus, suite, data uji, referensi skrip dan RTM |
| Environment | Lingkup, jadwal, jenis tes, kriteria, kasus, data dan skrip. Tinjau desain sistem dan rencana penyiapan secara manual | Konfigurasi, dependensi, perangkat, alat, kesiapan dan pemeriksaan smoke test |
| Execution | Rencana, kasus dan RTM, data uji, skrip dan lingkungan | Percobaan, bukti teks, defect dan metrik |
| Closure | Lingkup, target kualitas, RTM, kasus, kesiapan, hasil, bukti dan defect | Metrik, risiko, defect, kriteria, quality gates, pengecualian, keputusan rilis, pembelajaran dan daftar snapshot |

Entry criteria adalah syarat mulai. Exit criteria adalah syarat selesai. Deliverables adalah hasil kerja. **Manual review required** menandai hal yang perlu diverifikasi sendiri, termasuk persetujuan RTM, rencana, skrip, laporan penutupan dan keberhasilan smoke test pada build tujuan. Jumlah item dan keberadaan dokumen tidak membuktikan persetujuan.

## Penyimpanan desktop

Saat proyek folder pertama kali diakses, Probem menyiapkan `.probem/` di folder yang dipilih. Data lama yang terkait disalin dari penyimpanan aplikasi dan sumber lama dipertahankan. Proyek tanpa folder tetap di data aplikasi. Pratinjau browser hanya berlaku selama sesi.

- `project.json` menyimpan identitas proyek. `workspace.sqlite` menyimpan data seluruh menu termasuk bukti teks.
- `attachments/` menyimpan lampiran. `evidence/` disediakan untuk berkas bukti. `reports/` menjadi lokasi awal dialog unduhan.
- Backup proyek folder membuat salinan database, lampiran dan direktori bukti dalam `backups/<id>/.probem/`. Laporan dan direktori backup lama tidak ikut disalin. Untuk memeriksa salinan, salin folder berisi `.probem/` tersebut ke lokasi terpisah lalu pilih **Open folder** pada folder induknya.

Tutup aplikasi sebelum menyalin proyek secara manual. Sertakan folder tersembunyi `.probem/`. Simpan backup di perangkat lain. Berkas tidak dienkripsi oleh Probem. Aturan Git di dalam folder tidak mencegah aplikasi sinkronisasi menyalin data.

## Penyajian laporan

PDF memuat nama proyek, build bila tersedia, revisi, waktu UTC, jenis dokumen, penanda penyamaran teks dan nomor halaman. Ringkasan enam tahap menghitung bagian yang memiliki baris data. Angka ini tidak mengukur kelulusan. Label **No records** berarti tidak ada catatan tersimpan. Bagian yang sama dirujuk ke bab sebelumnya di PDF gabungan. JSON mempertahankan data tiap tahap secara lengkap sesuai pilihan penyamaran.

Susunan dokumen mengacu pada ruang lingkup [ISO/IEC/IEEE 29119-3:2021](https://www.iso.org/standard/79429.html) dan pembahasan pelaporan pengujian dalam [ISTQB CTFL 4.0.1, bagian 5.3.2](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf). Ukuran halaman, tipografi dan susunan bab merupakan pilihan desain Probem. Laporan ini merupakan ringkasan operasional. Penilaian kesesuaian formal memerlukan pemeriksaan templat, penyimpangan terhadap rencana, risiko tersisa dan persetujuan sesuai prosedur proyek.
