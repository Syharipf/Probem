# Skenario penerimaan

QA menjalankan skenario ini pada implementasi kandidat dengan proyek A/B, dua akun berbeda per izin, fixture SS1, dan fixture tiap plugin. Simpan build, konfigurasi, hasil aktual, dan bukti per skenario. Semua status awal adalah belum dijalankan.

| ID dan jejak | Langkah uji | Hasil yang diterima |
| --- | --- | --- |
| AT-01 · FR-01 QR-03 | Buka dua proyek. Buat draf, job dan ekspor A. Beralih ke B ketika job aktif. Coba baca objek A dengan kredensial khusus B. | Semua objek selesai atau tetap berada di A. Akses lintas lingkup ditolak dan diaudit. |
| AT-02 · FR-02 FR-09 | Tandai kualitas tidak berlaku tanpa alasan, lalu dengan alasan dan persetujuan. Setujui baseline sebagai QA lead berbeda dari penulis dan coba edit manifest. | Ketidakberlakuan tanpa alasan ditolak. Manifest approved bertahan. Perubahan masuk revisi baru. |
| AT-03 · FR-03 FR-06 | Coba jalankan sebelum readiness. Setelah siap, rekam A11 fail, buat D9, lalu A12 pass dan tutup D9. Tambahkan waiver kedaluwarsa untuk D10. | Eksekusi dini ditolak. Riwayat kedua attempt dan defect terbaca. Waiver kedaluwarsa tidak membuka gate. |
| AT-04 · FR-04 QR-05 QR-06 | Impor fixture tiap tuple dua kali, termasuk permintaan paralel. Ganti isi dengan kunci sama, coba mapping lintas proyek dan format rusak. Jalankan suite kontrak ketika menambah adapter. | Satu hasil kanonis, konflik 409 untuk isi berbeda, batch statis utuh atau ditolak. Kalkulator dan skema inti tetap sama. |
| AT-05 · FR-05 QR-07 QR-03 | Uji job valid, target tidak disetujui, beban melampaui kuota, serta cancel saat antrean dan eksekusi. Cari secret dummy di artefak keluaran. | Tuple valid setara dengan fixture impor. Target tidak sah ditolak. Batas ditegakkan, proses turunan berhenti, log dan ekspor bebas nilai dummy. |
| AT-06 · FR-07 | Hasilkan semua enam dokumen dan grafik SS1, impor data berikutnya, lalu ekspor ulang SS1. Buat filter tanpa slot dan fixture latensi < 5 sampel. | Jejak dan metrik SS1 cocok dengan [contoh](reporting.md), no-go tetap terbaca, denominator nol N/A, sampel kurang memberi unknown. |
| AT-07 · FR-08 QR-02 QR-05 | Pulihkan backup valid dan rusak pada platform yang didukung. Putus proses sebelum/sesudah commit dan saat restore. Untuk R3, lakukan transfer lalu kirim write dari epoch lama dan simulasi putus setelah pencabutan. | Restore rusak mempertahankan data aktif. Artefak dan relasi valid cocok pada restore sukses. Satu otoritas tulis, operasi usang ditolak, aktivasi ditahan saat status tidak pasti. |
| AT-08 · QR-01 QR-04 | Jalankan profil benchmark SRS, catat p95, lalu selesaikan pemilihan proyek, pencatatan, dan ekspor dengan keyboard dan pembaca layar. | p95 ≤ 500 ms. Semua tindakan bisa dicapai dengan fokus terlihat dan nama terbaca. |

Gerbang R1 mencakup AT-01 sampai AT-04, AT-06 sampai AT-08 sesuai lingkup desktop dan impor. R2 menambah AT-05 serta paritas tiap tuple managed. R3 menuntaskan bagian transfer dan write usang pada AT-07. QA lead mencatat hasil, penyimpangan dan keputusan terhadap ID dan snapshot. Lihat [roadmap](prd.md) dan [SRS](srs.md).
