# Runner lokal R2

Profil Linux ini menjalankan pengujian terhadap fixture atau layanan loopback dalam image. Koneksi ke staging eksternal tidak tersedia. Persetujuan administrator mencakup seluruh image, termasuk suite, entrypoint, versi engine dan target lokal. Gunakan akun OS non-root, Podman lokal tepercaya di `/usr/bin/podman`, GNU `/usr/bin/timeout` dan cgroup v2 dengan delegasi CPU, memori dan PID. Periksa kebijakan Podman host, termasuk mount otomatis dan hooks, sebelum aktivasi. Jangan menyertakan data produksi, kredensial atau secret dalam image maupun reporter.

## Pengaturan runner di perangkat

Buka **Tools & Integrations** di sidebar dari sesi proyek pribadi atau **Installation owner**. Di **Local test runners**, pilih profil, pilih **Installed image**, lalu periksa ID lengkap sebelum mengonfirmasi **Pin image**. Lihat [contoh suite](local-suites.md). Pin tersimpan di `~/.config/probem/runners/<profil>.sha256` dan tersedia untuk sesi pribadi dan Installation owner di proyek lain pada perangkat yang sama. Pin administrator untuk proyek tetap didahulukan dan merupakan sumber pin untuk anggota tim lain.

Pin pribadi lama dengan nama `<id-proyek>-<profil>.sha256` tetap berlaku di proyek asal sampai pin perangkat untuk profil itu diatur. Untuk memakai image lama di semua proyek yang memenuhi izin, konfirmasikan image tersebut di pengaturan perangkat. **Remove pin** menonaktifkan penggunaan pin perangkat dan pin pribadi lama untuk profil itu, sambil mempertahankan image Podman.

Tombol **Run** di halaman masing-masing alat menampilkan tahapan eksekusi sampai hasil disimpan di Evidence. Log mentah container tidak disalin. **Cancel run** membatalkan proses aktif. Jika tidak ada Podman, laporan dari luar aplikasi masih dapat diimpor di desktop.

## Provisioning oleh administrator

1. Verifikasi asal dan isi image yang telah dipin. Muat image ke storage Podman lokal akun yang menjalankan Probem. Image harus mandiri, berjalan sebagai UID/GID 65534 dan memakai /tmp untuk file sementara.
2. Ambil ID penuh dengan `podman image inspect --format '{{.Id}}' IMAGE`. Cocokkan dengan ID tepercaya dari build administrator. Gunakan 64 digit heksadesimal tanpa awalan sha256. Nama tag tidak diterima.
3. Administrator menulis ID itu dalam file teks di `/etc/axiom/runners/P1-playwright.sha256` untuk mengizinkan profil playwright di P1. Ganti P1 dengan P2 atau playwright dengan jmeter untuk izin terpisah. File dan direktori induk harus milik root, tanpa symlink atau akses tulis grup/publik. Hapus file untuk mencabut izin peluncuran berikutnya. Batalkan pekerjaan aktif terpisah.
4. Gunakan fixture dan oracle [verifikasi plugin](plugins.md) untuk menguji paritas impor dan eksekusi tiap build sebelum penggunaan. Tanpa pin atau image lokal, pekerjaan gagal tanpa mengunduh image.

| Profil | Kontrak stdout UTF-8 | Adapter |
| --- | --- | --- |
| playwright | Satu laporan JSON Playwright lengkap | pw |
| jmeter | Satu JTL CSV dengan header | csv |
| cypress | JUnit XML | cypress |
| selenium | JUnit XML | selenium |
| newman | Newman run JSON | newman |
| k6 | Summary JSON | k6 |
| lighthouse | LHR JSON dengan kategori accessibility | lighthouse |
| axe | Hasil axe.run JSON | axe |

Entrypoint image harus keluar dengan kode 0 saat laporan lengkap, termasuk saat assertion gagal. Gunakan kode nonzero untuk kegagalan infrastruktur atau laporan tidak lengkap. Kirim diagnostik ke stderr yang dibuang. Hanya laporan berhasil hingga 4 MiB yang diteruskan ke adapter. Jangan mencetak secret di field identitas kasus.

## Batas operasional

Per proses aplikasi, maksimum satu run per proyek. Setiap container memiliki batas 900 detik, 2 CPU, RAM 2 GiB, 256 PID (512 untuk Cypress), root filesystem read-only, /tmp 768 MiB dan /dev/shm 128 MiB. Tidak ada bind mount dari aplikasi. Podman memakai jaringan none, tanpa pull, capability tambahan, proxy host atau log container.

Cancel menandai permintaan per proyek, menghentikan klien dan memaksa penghapusan container dengan tenggang satu detik. Hasil parsial dibuang. Jika verifikasi penghapusan gagal, periksa `podman ps -a --filter name=axiom-` menggunakan akun aplikasi dan pastikan container proyek berhenti sebelum mencoba lagi. Lakukan pemeriksaan yang sama setelah crash aplikasi. Uji integrasi dengan image yang disetujui masih diperlukan sebelum menyatakan dukungan produksi.
