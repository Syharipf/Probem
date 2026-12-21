# Alur STLC dan aturan bisnis

QA lead memakai alur ini untuk menyiapkan, memantau, dan menutup satu siklus pengujian. Aktivitas bisa berulang dan berjalan paralel. Monitoring dan control berlangsung sepanjang siklus. [ISTQB CTFL v4.0.1 §1.4.1](https://tbok.istqb.org/search?q=FL-1.4.1)

| Aktivitas | Masukan → keluaran | Kontrol |
| --- | --- | --- |
| Perencanaan | Ruang lingkup, rilis, kebutuhan → rencana, risiko, jadwal, strategi, kriteria masuk/keluar | Nilai risiko dari dampak × peluang, masing-masing 1–5. Usulan skor ≥15 termasuk tinggi. Tetapkan pemilik dan mitigasi. |
| Monitoring dan control | Status, risiko, tren, hambatan → tindakan dan perubahan rencana | Tinjau setiap hari eksekusi dan saat ambang dilanggar. Rekam alasan, pemilik tindakan, dan tenggat. Revisi baseline bila cakupan berubah. |
| Analisis | Basis tes dan risiko → kondisi tes serta keputusan applicability | Tautkan setiap kondisi ke revisi kebutuhan. Eskalasi kebutuhan ambigu atau tanpa kriteria. |
| Desain | Kondisi tes → revisi kasus, data, oracle, lingkungan | Tentukan cakupan dan metode. Setujui baseline dengan kasus dan aturan kualitas. |
| Implementasi tes | Baseline → suite, fixture, jadwal, checklist readiness | Verifikasi build, data, akses, izin target, dan profil plugin. Tahan eksekusi jika prasyarat wajib belum siap. |
| Eksekusi | Baseline dan lingkungan siap → attempt, bukti, temuan | Catat langkah aktual, hasil, asal bukti, dan alasan untuk block/skip. Triage anomali, retest perbaikan dan pilih regresi berbasis dampak. |
| Penutupan | Snapshot, temuan, risiko sisa → keputusan, arsip, pembelajaran | Cocokkan kriteria keluar, simpan bukti dan backlog risiko, pulihkan kondisi lingkungan, catat keputusan. |

## Otorisasi dan perubahan status

- Admin proyek mengelola anggota, profil, dan transfer. QA lead menyetujui baseline dan kesiapan. Tester meninggalkan draf, menulis kasus, menjalankan tes, dan mengajukan defect. Engineer mengelola konfigurasi suite serta perbaikan. Pemilik rilis menyetujui waiver dan keputusan. Auditor membaca bukti yang diizinkan. Izin melekat pada proyek. Usulan pemisahan tugas melarang pembuat baseline menyetujui sendiri.
- Baseline bergerak dari draft ke review, lalu approved atau kembali ke draft. Revisi disetujui bersifat immutable. Baseline baru dapat menggantikan baseline aktif dan histori tetap tersedia. Run menunjuk satu baseline, build, serta profil lingkungan.
- Run berstatus planned, ready, running, lalu completed atau cancelled. Planned hanya bisa menjadi ready setelah checklist wajib lulus. Attempt terminal bersifat append-only. Koreksi atau retest membuat attempt baru dengan referensi asal. Retest pada build baru memakai run baru dan tautan ke attempt asal.
- Defect bergerak dari open ke triaged, fixing, ready-for-retest, lalu closed setelah bukti konfirmasi lulus, atau reopened jika gagal. Resolusi duplicate merujuk defect kanonis. Waiver menyimpan alasan, risiko, kriteria terdampak, ruang lingkup build dan lingkungan, pemilik, approver, dan masa berlaku.
- Keputusan go wajib memenuhi semua gate. Conditional go memerlukan waiver sah untuk setiap gate yang dapat dikecualikan serta tinjauan pemilik rilis. Gate yang ditetapkan tidak dapat dikecualikan menghasilkan no-go bila gagal atau tanpa bukti. Waiver tidak mengubah hasil tes. Perubahan data setelah keputusan memerlukan snapshot dan keputusan baru.
- Catat create, approve, perubahan konfigurasi dan izin, eksekusi, impor, ekspor, serta keputusan pada audit append-only. Simpan aktor, waktu UTC, proyek, aksi, objek/revisi, request ID, dan hasil. Audit ekspor tetap tunduk pada hak akses dan retensi.

Lihat [kontrak](contracts.md) dan [dokumen keluaran](reporting.md).

## Contoh kontrol risiko dan retest

Untuk SS1, QA lead menilai RK1 checkout sebagai 4 × 4 = 16, pemilik QA lead, dan RK2 latensi 4 × 5 = 20, pemilik performance engineer. RK3 akses peran 5 × 3 = 15, pemilik pemilik layanan. Pada cutoff 10.05 UTC, p95 400 ms menyimpang dari ambang 300 ms. Catat tindakan review kapasitas dan retest, pemilik performance engineer, tenggat 12.00 UTC, serta keputusan menahan rilis.

Retest lintas build menautkan attempt baru pada run build baru ke attempt asal via retestOf. Defect merujuk kedua bukti dan tidak memindahkan hasil run awal. Keputusan rilis memakai snapshot yang benar-benar dievaluasi, termasuk build dan konfigurasi yang dinilai.
