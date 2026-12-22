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

- **Scope & Objectives** menyimpan ringkasan rencana dan build untuk baseline. Cakupan terpilih tidak mengubah pemeriksaan semua requirement aktif.
- **Resources & Estimation** menjumlahkan jam kerja yang diperkirakan dan dialokasikan. Hindari menghitung kapasitas orang yang sama dua kali. Selisih jam tampil setelah seluruh alokasi diisi. Biaya dan metode estimasi dicatat di catatan.
- **Schedule & Milestones** mengurutkan jadwal berdasarkan tanggal mulai. Rentang satu hari dapat digunakan untuk satu tonggak.
- **Deliverables** memerlukan referensi penerimaan untuk status Accepted.
- **Test Types** dan **Test Techniques** menerima pilihan khusus melalui pencarian dropdown.
- **Quality Characteristics** memerlukan alasan untuk setiap keputusan dan ukuran untuk Include. Not reviewed berarti belum ada tinjauan terstruktur.
- **Risk Mitigation** mengurutkan risiko aktif tanpa tindakan berdasarkan skor. Lepas tautan sebelum menghapus risiko. Status Done membutuhkan bukti dan tidak otomatis menutup risiko asal.
- **Entry & Exit Criteria** mencatat keputusan manual. Met dan Waived membutuhkan referensi bukti atau persetujuan. Waived dihitung terpisah dari Met. Kriteria ini tidak mengunci tahap lain dan tidak otomatis mengubah keputusan rilis.

Laporan HTML Test plan menyertakan data dari snapshot. Referensi bukti tidak disertakan dalam laporan. Versi tersamarkan menyembunyikan isi teks rencana.
