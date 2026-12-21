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

## Pemeriksaan tambahan AX-07

| Skenario | Langkah dan oracle |
| --- | --- |
| AT-01 · Izin dan restart | Tester biasa dalam proyek yang sama mencoba approve baseline, approve readiness dan memberi keputusan. Semua ditolak 403 dan diaudit. Restart dengan draf A tersimpan dan job/ekspor A tercatat saat B aktif. Buka lagi, cocokkan ID proyek, attempt dan receipt, serta pastikan tidak ada perpindahan objek atau job ganda. |
| AT-02/03 · Readiness | Coba approve checklist tanpa bukti atau dengan item wajib unknown. Harapkan 422. Tester tidak bisa approve checklist valid. QA lead berizin mengubah planned ke ready dan menyimpan audit. Ganti profil, harapkan invalidasi readiness dan start 409. Setelah approval ulang, start berhasil. |
| AT-03 · Retest dan keputusan | Retest defect dari build 42 pada run build 43. Periksa retestOf dan bukti dua run serta history build 42 utuh. Evaluasi varian SS1 go, conditional dan mandatory unknown no-go. Ulangi dengan waiver kedaluwarsa, hilang dan salah build. Cocokkan evaluatedSnapshotId dan digest keputusan dengan snapshot yang dinilai. |
| AT-04 · Impor dan recovery | Jalankan PV-01–PV-04 dan negatif sesuai oracle. Ulangi dengan role yang salah, bukti proyek lain, epoch lama dan mapping duplikat. Putus proses sebelum dan sesudah commit T1/T2, termasuk sebelum receipt terkirim. Cek nol hasil parsial, satu job/receipt, satu batch terminal dan worker lease usang ditolak. |
| AT-05 · Managed | Jalankan PV-01–PV-04 dalam isolasi. Impor ulang hasil dan bandingkan status, slot, ordinal, metrik dan provenance sesuai presisi format. Pakai suite non-destruktif yang mencoba akses direktori proyek lain, host tidak diizinkan dan sumber daya melampaui kuota. Harapkan penolakan, penghentian dan audit. Uji cancel dan marker hilang. Bukti parsial dikarantina dan gate unknown bila bukti tidak cukup. |
| AT-06 · Rekonsiliasi | Buat snapshot dari manifest SS1, cocokkan 3/3 design coverage, 3/6 kemajuan, 2/3 pass rate, 1 retry, p95 400 ms dan jejak S2–A21–D10 pada RTM. Hapus sampel 400 ms pada varian dan verifikasi gate unknown. Ekspor ulang SS1 dan bandingkan data kanonis. |
| AT-07 · Restore dan fencing | Ambil backup sumber sebelum transfer R3. Aktifkan tujuan, lalu restore backup sumber pada instance lama dan baru. Uji write serta commit job lama, keduanya menerima 409 authority_stale dan tujuan tetap satu-satunya penulis. Putus akses registry dan pastikan tulis berhenti. |
| AT-08 · Beban dan rahasia R1 | Ukur profil R1 dan R2 secara terpisah sesuai QR-01. Pada R1 gunakan secret dummy melalui referensi terlingkup. Periksa nilai mentah pada log, ekspor dan isi backup yang diekstrak, termasuk metadata. Nilai dummy tidak ditemukan. |

Jalankan tambahan per tahap pada skenario induknya. Pemeriksaan fencing aktif pada R3. Fixture dan hasil eksekusi masih menunggu implementasi.
