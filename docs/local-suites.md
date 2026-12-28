# Contoh suite lokal

Delapan contoh ini menguji alur eksekusi dan pemetaan hasil di desktop Linux. Gunakan proyek percobaan terpisah. Hasil contoh hanya berlaku untuk fixture di dalam image.

| Profil | Tindakan | Mapping key | Gate |
|---|---|---|---|
| Playwright | Chromium mengeklik Checkout pada halaman lokal, memeriksa tombol terkunci dan konfirmasi pesanan | `chromium/cart.spec.ts/Checkout` | Mandatory |
| JMeter | Satu thread membaca berkas JSON lokal sebanyak lima kali | `Catalog` | Latency |
| Cypress | Mengeklik tombol pemesanan, lalu memeriksa konfirmasi | `cypress/cart/Checkout` | Mandatory |
| Selenium | Memeriksa konfirmasi pemesanan melalui WebDriver | `selenium/cart/Checkout` | Mandatory |
| Newman | Menjalankan koleksi dengan satu pemeriksaan respons HTTP 200 | `newman` | Mandatory |
| k6 | Mengirim lima GET ke halaman checkout lokal dengan satu pengguna virtual | `k6` | Latency |
| Lighthouse | Menilai aksesibilitas halaman checkout | `lighthouse` | Mandatory |
| axe-core | Memeriksa pelanggaran dan temuan yang perlu ditinjau manual | `axe` | Mandatory |

Hasil pengujian delapan contoh tersedia dalam [PDF](examples/Local-Execution.pdf) dan [JSON](examples/Local-Execution.json). Pengujian memakai image dengan runtime yang tersedia secara lokal. Build ulang dari seluruh Containerfile publik belum diverifikasi.

## Build

Dari root repositori, pilih perintah sesuai profil. Build perlu koneksi internet untuk mengambil image dasar dan dependensi. Periksa [sumber suite](../tools/suites/) sebelum menjalankan. Playwright, JMeter dan engine k6 memakai digest image dasar dan arsip JMeter diperiksa dengan SHA-512.

```sh
tools/suites/build.sh playwright
tools/suites/build.sh jmeter
tools/suites/build.sh cypress
tools/suites/build.sh selenium
tools/suites/build.sh newman
tools/suites/build.sh k6
tools/suites/build.sh lighthouse
tools/suites/build.sh axe
```

Setiap perintah menampilkan ID image lokal 64 digit heksadesimal. Simpan ID hasil build yang tepercaya. Build ulang menghasilkan ID yang bisa berbeda. Perintah ini tidak memberi izin menjalankan image secara otomatis.

## Pemakaian

1. Di desktop, buka folder proyek percobaan. Buat requirement dan test case dengan mapping key serta gate di tabel.
2. Di **Tools & Integrations**, pilih profil di **Local test runners** lalu pilih **Installed image** atau tempel ID hasil build pada **Local image ID**. Cocokkan ID lalu pilih **Pin image** dan konfirmasikan. Gunakan **Refresh images** jika daftar berubah. Periksa status. Untuk batasan lingkungan dan izin administrator, lihat [konfigurasi runner lokal](runner.md).
3. Konfirmasikan **Environment → Readiness** setelah memeriksa lingkungan.
4. Di **Execution**, buka halaman alat yang sesuai dan jalankan profil. Tinjau mapping dan hasil pada **Execution → Evidence**.

Image berjalan tanpa koneksi eksternal. Mengganti nama test case di aplikasi tidak mengubah suite. Untuk menguji aplikasi sendiri, sertakan fixture atau layanan loopback dalam image yang ditinjau dan perbarui mapping key serta pin. Sesuaikan pemeriksaan jumlah sampel pada `jmeter/run.sh` jika jumlah pembacaan berubah. Hanya laporan lengkap yang boleh memperoleh penanda akhir. Jangan menyertakan rahasia atau data produksi.

Image Playwright yang menyatakan label `io.probem.case-selection=v1` dapat menerima pilihan mapping key melalui variabel `PROBEM_CASE_KEYS` berupa daftar JSON. Entry point harus menjalankan kasus pilihan dan mengembalikan laporan dengan pemetaan yang sama. Contoh Playwright menambahkan trace ZIP dan screenshot PNG di laporan ketika masing-masing berukuran hingga 1 MiB. Buka hasil impor di **Evidence**, lalu pilih **Show report attachments**.

## Membaca hasil

Fixture HTTP bersama menggunakan alamat loopback dan port sementara di dalam container. Selenium dan Cypress menulis JUnit XML setelah memeriksa satu kasus. Newman mengeluarkan JSON run, k6 menggunakan JSON dari `handleSummary`, Lighthouse menghasilkan LHR JSON dan axe-core menghasilkan JSON dari `axe.run()`. Sebuah pemeriksaan aksesibilitas dapat memerlukan penilaian manual meskipun tidak ditemukan pelanggaran otomatis. Hasil k6 dan JMeter hanya mencerminkan performa fixture lokal.
