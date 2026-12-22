# Spesifikasi kebutuhan perangkat lunak

Gunakan ID ini untuk menghubungkan desain, pengembangan, dan tes penerimaan. FR dan QR di bawah mengatur Probem. Proyek menyimpan kebutuhan fungsional dan kualitas sistem yang diuji sebagai entitas tersendiri.

## Kebutuhan fungsional Probem

| ID | Kebutuhan dan kriteria |
| --- | --- |
| FR-01 | Buka proyek A dan B serentak. Setelah berpindah dan membuka ulang workspace, draf A, job A, dan ekspor A tetap terkait A. Setiap akses lintas lingkup ditolak. |
| FR-02 | Simpan risiko, kebutuhan, kondisi, kasus, dan konfigurasi versi tertentu dalam baseline. Persetujuan merekam aktor dan waktu. Perubahan setelah persetujuan membuat revisi baru. |
| FR-03 | Buat run dari baseline siap pakai. Rekam status, hasil aktual, bukti, dan percobaan manual baru pada retest. |
| FR-04 | Impor hasil sesuai profil format dan pemetaan eksplisit. Pengulangan permintaan yang sama mengembalikan tanda terima awal tanpa menambah hasil. |
| FR-05 | Jalankan suite yang disetujui dengan profil sumber daya dan target terbatas. Batalkan antrean atau proses aktif dan rekam status terminal serta keluaran parsial. |
| FR-06 | Hubungkan kegagalan ke defect dan retest. Setiap waiver punya ruang lingkup, pemilik risiko, persetujuan, dan kedaluwarsa. Catat keputusan rilis terhadap snapshot. |
| FR-07 | Hasilkan plan, RTM, katalog kasus, log run, daftar defect, dan laporan penutupan beserta grafik dari satu snapshot dan filter yang terversi. |
| FR-08 | Cadangkan dan pulihkan proyek beserta bukti. Pada mode web opsional, transfer proyek menjaga satu otoritas tulis dan menolak epoch lama. |
| FR-09 | Konfigurasikan kriteria kualitas per sistem yang diuji dengan metode, unit, ambang, kondisi, dan keputusan berlaku atau tidak berlaku yang beralasan serta disetujui. |

## Kualitas Probem

Angka berikut adalah target usulan untuk penerimaan. Profil benchmark usulan mencakup 4 vCPU, RAM 8 GiB, SSD lokal, dua proyek aktif, dan 10.000 kasus per proyek.

| ID | Kriteria |
| --- | --- |
| QR-01 | Efisiensi kinerja. p95 pergantian proyek ≤ 500 ms dari 100 perpindahan sesudah pemanasan dengan beban sesuai profil tahap di bawah. |
| QR-02 | Keandalan. Putus proses pada titik commit dan restore. Saat dibuka kembali, pembacaan memberi keadaan konsisten sebelum atau sesudah transaksi. |
| QR-03 | Keamanan. Semua akses lintas proyek/role pada fixture ditolak. Rahasia dummy tidak muncul di log, ekspor, atau backup. |
| QR-04 | Kapabilitas interaksi. Dengan keyboard saja, pengguna menyelesaikan pemilihan proyek, pencatatan hasil, dan ekspor dengan fokus terlihat dan nama kontrol terbaca. |
| QR-05 | Kompatibilitas dan fleksibilitas. Semua tuple yang dinyatakan didukung lulus fixture. Backup proyek bisa dipulihkan pada setiap platform yang dinyatakan menerima bundle tersebut. |
| QR-06 | Keterpeliharaan. Tambahan adapter lulus suite kontrak yang sama tanpa mengubah kalkulator laporan atau skema inti. |
| QR-07 | Keselamatan. Eksekusi terkelola menolak target yang belum disetujui, menghentikan suite yang melewati batas, dan menghasilkan audit. |

## Kualitas sistem yang diuji

Gunakan sembilan karakteristik model kualitas produk edisi 2023 sebagai taksonomi. Setiap proyek menetapkan apakah karakteristik berlaku, alasan dan approver bila dikecualikan, serta contoh kriteria yang disesuaikan dengan risiko. Angka di tabel adalah ilustrasi. [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html)

| Karakteristik | Contoh, metode, dan kriteria | Kapan berlaku |
| --- | --- | --- |
| Functional suitability | Uji transaksi pesanan terhadap tabel keputusan. Semua hasil dan total sesuai oracle. | Fungsi dengan hasil yang dijanjikan |
| Performance efficiency | Uji beban katalog 100 pengguna selama 10 menit. p95 ≤ 300 ms, error ≤ 1%. | Ada batas waktu, kapasitas, atau sumber daya |
| Compatibility | Uji pertukaran file dengan dua versi klien yang didukung. Seluruh record fixture terbaca utuh. | Ada interoperabilitas atau koeksistensi |
| Interaction capability | Observasi alur formulir dengan keyboard dan pembaca layar. Semua kontrol alur inti dapat ditemukan dan digunakan. | Ada antarmuka manusia |
| Reliability | Simulasi putus layanan dan ukur recovery. Pulih ≤ 60 detik, tanpa kehilangan transaksi yang sudah diakui. | Kontinuitas atau pemulihan relevan |
| Security | Tinjau otorisasi melalui tes peran defensif dan periksa log. Semua operasi di luar izin ditolak dan diaudit. | Ada aset, identitas, atau batas kepercayaan |
| Maintainability | Jalankan regresi setelah mengganti adapter pajak. Semua kontrak publik tetap lulus dan perubahan terbatas pada modul adapter. | Produk dipelihara atau diperluas |
| Flexibility | Instal dan migrasikan fixture pada dua lingkungan target. Semua kasus inti lulus dan jumlah record cocok. | Ada adaptasi, instalasi, pergantian, atau skala |
| Safety | Uji interlock melalui simulator berizin. Semua skenario sensor invalid beralih ke keadaan aman ≤ 1 detik. | Kegagalan dapat membahayakan orang, aset, atau lingkungan |

Lihat [penerimaan](acceptance.md) dan [pelaporan](reporting.md).

## Profil beban QR-01

R1 mengukur 100 pergantian proyek setelah pemanasan saat satu impor fixture dan satu ekspor snapshot aktif di proyek berbeda. R2 mengulang pengukuran terpisah dengan dua managed job aktif di proyek berbeda. Catat p95, build, perangkat dan beban. Restart workspace di luar pengukuran dan cocokkan kepemilikan draf, antrean, hasil job dan ekspor.
