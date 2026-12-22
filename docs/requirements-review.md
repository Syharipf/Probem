# Pemeriksaan Requirements

Pemeriksaan ini mencakup lima submenu **Analysis → Requirements** di Probem desktop. Hasilnya menunjukkan dukungan terhadap praktik rekayasa kebutuhan. Penilaian kepatuhan formal membutuhkan pemeriksaan proses, artefak dan bukti proyek terhadap seluruh persyaratan yang berlaku. Pemeriksaan ini memakai [abstrak publik ISO/IEC/IEEE 29148:2018](https://www.iso.org/standard/72089.html), tanpa audit per klausul.

| Submenu | Dukungan yang diperiksa | Batas dan pemeriksaan manual |
| --- | --- | --- |
| Details | ID per proyek, tipe, sumber, prioritas, dependensi, status dan riwayat. | Judul saja cukup untuk menyimpan. Sebelum persetujuan, periksa bahwa isinya menyatakan satu kebutuhan yang jelas, beralasan, konsisten dan dapat diverifikasi. Status Approved tidak membuktikan kualitas isi. Lihat [NASA Appendix C](https://www.nasa.gov/reference/system-engineering-handbook-appendix/). |
| Acceptance Criteria | Aturan teks dan skenario Given/When/Then. Format skenario mewajibkan ketiga bagian. | Pastikan ada keluaran terukur, jalur sukses, kegagalan dan nilai batas yang relevan. Format skenario tidak menjalankan tes otomatis. Rujukan [ISTQB CTFL 4.0.1 §4.5.2](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf#page=46). |
| Risks | Kemungkinan, dampak, prioritas, mitigasi dan status per requirement. | Skala 1–5, hasil kali dan ambang warna adalah pilihan Probem. Kalibrasikan dengan konteks proyek. Nilai tidak menyatakan probabilitas terukur. Rujukan [ISTQB CTFL 4.0.1 §5.2](https://istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf#page=52). |
| Testability | Enam pemeriksaan, catatan, pengecualian, dan pertanyaan penghambat. | Penilaian manual. Konfirmasi hasil terhadap data dan lingkungan aktual. Tinjau ulang setelah perubahan requirement. Checklist dan status adalah aturan produk. |
| Clarifications | Pertanyaan terkait requirement, konteks, referensi, jawaban, waktu dan status. Penghambat tetap aktif sampai Resolved. | Setelah keputusan, perbarui requirement dan kriteria terkait secara manual. Status tidak membuktikan persetujuan pihak eksternal. |

## Kesenjangan lintas menu

- Traceability menampilkan sumber, dependensi, kasus uji, hasil, bukti dan defect jika tersedia. Satu kasus uji hanya dapat dikaitkan ke satu requirement.
- Riwayat merangkum sebagian perubahan koleksi. Salinan lengkap tiap revisi tidak tersedia melalui panel tersebut.
- Ekspor CSV/XLSX adalah tabel Details. Gunakan [daftar kolom](requirement-files.md) untuk memeriksa cakupan ekspor.
- Risk Register dan Open Questions merangkum data requirement aktif. Pertanyaan dan risiko lama dalam bentuk catatan tetap terpisah dari entri terstruktur.
