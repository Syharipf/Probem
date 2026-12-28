# Login dan hak akses proyek

Masuk sekali ke Probem desktop atau ke satu server Host, lalu buka proyek yang diberikan ke akun Anda. Sesi desktop dan web berlaku hingga delapan jam. Tautan undangan sekali pakai dan akses tamu berlaku pada proyek asal.

Buka **Project Settings → My Access** untuk melihat peran, kanal, akhir delegasi, serta izin yang diberikan atau ditolak. Backend juga memeriksa status workflow dan versi data ketika menjalankan aksi. Saat administrator mengubah peran atau keanggotaan, anggota harus masuk kembali dan menerbitkan ulang token yang diperlukan. Jika Installation owner mengganti **Active role**, [token MCP tetap sama](mcp.md#berganti-peran-sebagai-installation-owner) dan izin mengikuti peran yang dipilih pada proyek dan kanal itu.

## Penugasan defect

Di **Defects**, buka **Log defect** atau pilih **Preview → Edit defect details**. Pilih akun proyek di **Assign to**, lalu simpan. Pilih **Unassigned** untuk menghapus penugasan. Kolom **Owner** tetap berupa teks bebas dan tidak mengirim notifikasi.

Penerima dapat membuka lonceng **Notifications** di proyek yang sama pada desktop atau Host. Pilih **Dismiss** untuk menutup pemberitahuan tanpa mengubah penugasan atau status defect. Gunakan nomor seperti `DEF-007` di **Search defects** untuk menemukan detailnya. Pilihan akun memerlukan sesi akun proyek dan tidak tersedia dalam mode sementara.

## Daftar dan masuk di desktop

Pilih **Sign up** untuk membuat akun dengan username, email, dan kata sandi. Email menjadi pengenal login lokal, dengan aturan keanggotaan proyek yang sama seperti username. Untuk membuka proyek, minta QA Lead menambahkan username baru melalui **Team access**. Akun lama tetap dapat masuk menggunakan username.

Google dan GitHub dapat dipakai untuk membuat akun atau masuk ke akun yang sudah terhubung. Untuk akun lama, masuk dahulu lalu buka **Connected accounts** dari menu akun untuk menghubungkan penyedia. Probem menyimpan pengenal akun dari penyedia yang telah diverifikasi. Profil dengan email yang sama tetap memerlukan penghubungan yang dilakukan dari akun Probem yang sedang masuk.

### Menu profil

Klik avatar untuk mengganti peran aktif atau memilih **Sign out**. Pemilik instalasi dapat memakai salah satu dari lima perannya, lalu memilih **Installation owner** untuk kembali ke akses pemilik. Pilihan berlaku selama sesi yang sama. Peran yang ditetapkan ke akun tetap tersimpan. Akun dengan satu peran melihat aksi keluar saja.

### Ingat perangkat desktop

Centang **Remember me on this device for 30 days** sebelum masuk. Probem mengembalikan proyek terakhir yang masih terbuka dan masih dapat diakses akun. Kredensial perangkat disimpan di keyring sistem operasi. Basis data instalasi menyimpan verifikator kredensial dan tanggal kedaluwarsa. Penggantian kata sandi, pencabutan keanggotaan, perubahan peran dan **Sign out** membatalkan kredensial perangkat terkait.

Jika keyring terkunci atau tidak tersedia, kegagalan menyimpan kredensial perangkat tidak membatalkan sesi yang sudah berhasil dibuat. Di Linux, penyimpanan ini memakai layanan Secret Service pada sesi desktop. Di browser, sesi Host dan passkey tamu tetap mengikuti aturan Host masing-masing.

### Konfigurasi login langsung Google dan GitHub

Probem Desktop membuka browser sistem untuk meminta otorisasi langsung dari Google atau GitHub melalui HTTPS. Browser mengembalikan kode ke alamat lokal `http://127.0.0.1:<port>/auth/callback` pada port sementara. Probem memeriksa `state`, menukar kode dengan PKCE (S256), lalu memverifikasi ID akun melalui HTTPS. Token penyedia hanya digunakan selama verifikasi dan tidak disimpan setelahnya. Probem membuat sesi lokal sendiri.

Probem mengenkripsi ID akun Google dan GitHub dengan AES-256-GCM sebelum menyimpannya. Setiap basis data akun instalasi memiliki kunci tersendiri di keyring sistem operasi. Probem memigrasikan ID lama yang masih berupa teks biasa setelah penyedia memverifikasi identitas dan keyring dapat diakses, sebelum Probem menyelesaikan pendaftaran, login, atau penautan akun. Enkripsi ini hanya mencakup ID dari penyedia. Alamat email lokal berada di luar cakupannya.

Jika keyring terkunci, buka kuncinya sebelum memakai Google atau GitHub. Jika kunci hilang, Probem tidak dapat membaca ID yang sudah dienkripsi. Memulihkan basis data saja tidak memulihkan akses melalui penyedia. Anda dapat masuk secara offline dengan username atau email dan kata sandi hanya jika akun tersebut sudah memiliki kata sandi lokal.

- **Google:** buat OAuth client bertipe **Desktop app** di Google Cloud. Tetapkan `PROBEM_GOOGLE_CLIENT_ID` dan `PROBEM_GOOGLE_CLIENT_SECRET` jika client Google memberikan nilai secret. Tambahkan akun uji ke daftar *Test users* bila layar persetujuan Google masih dalam mode Testing. [Google OAuth untuk aplikasi desktop](https://developers.google.com/identity/protocols/oauth2/native-app)
- **GitHub:** buat **OAuth App** dengan **Authorization callback URL** `http://127.0.0.1/auth/callback`. Tetapkan `PROBEM_GITHUB_CLIENT_ID` dan `PROBEM_GITHUB_CLIENT_SECRET`. Probem meminta akses identitas dasar. [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#loopback-redirect-urls)

Sediakan variabel itu di lingkungan proses yang menjalankan Probem Desktop. Jika mengisinya di `.env.local` untuk pengembangan, muat sebagai variabel lingkungan sebelum menjalankan aplikasi dari terminal. Simpan secret di konfigurasi privat instalasi. Setiap tombol aktif saat konfigurasi provider tersebut tersedia. Setelah dikonfigurasi, buka **Connected accounts** untuk menautkan akun Probem yang sudah ada.

## Pemilik instalasi dan akun tim

Operator instalasi dapat mendaftarkan satu QA Lead lama yang sudah punya username. Jalankan perintah ini menggunakan executable Probem yang baru dibangun. Gunakan ID proyek dari katalog instalasi tersebut.

```bash
probem enroll-owner --project-id <id-proyek> --username <username-qa-lead>
```

Pendaftaran mempertahankan kredensial lama. Akun pemilik memegang kelima peran di semua proyek instalasi, termasuk proyek yang dibuat kemudian. Akun tim lain memiliki satu peran lintas keanggotaan. Di **Team access**, QA Lead permanen dapat membuat akun atau menambahkan akun yang sudah ada ke proyek. Pemilik instalasi dapat mengubah peran global. Akun dengan delegasi QA Lead kembali ke peran awal saat masa delegasi berakhir.

| Peran | Aktivitas utama |
| --- | --- |
| QA Lead | Kelola keanggotaan, setujui baseline dan assurance case, terima risiko, tanda tangani keputusan rilis, pulihkan backup proyek. |
| Tester | Susun dan jalankan pengujian, kelola environment pengujian, impor hasil dan catat retest hasil perbaikan. |
| Developer | Triase defect dan lanjutkan hingga *Ready for Retest*. |
| Product Manager | Baca data proyek dan setujui dampak bisnis dari penerimaan risiko Critical. |
| Viewer | Baca data dan unduh dokumen yang tersedia pada desktop. Ekspor data QA dan bukti memiliki izin terpisah. |

Jalankan runner dan skrip dari desktop. Simpan token MCP per proyek dengan batas waktu dan cakupan baca atau tulis. Untuk CI, terbitkan token impor dari desktop dan gunakan `PROBEM_CI_TOKEN` untuk menjalankan `probem import-report`. Publikasi pada integrasi Supabase lama mengikuti hak Owner publikasi di Supabase.

## Persetujuan

QA Lead mengusulkan penerimaan risiko Critical dengan alasan dan masa berlaku. Risiko tetap dalam status *Pending approval* hingga PM dari akun lain menyetujui proposal yang sama. Perubahan materi risiko atau revisi membatalkan proposal sebelumnya. Di **Quality Gates**, proyek tim dapat mewajibkan persetujuan orang kedua untuk risiko lain dan dua tanda tangan QA Lead untuk rilis.

Pencabutan akses dicatat pada penyimpanan instalasi. Pemulihan backup workspace menyalin data QA dan menghapus kredensial portabel dari salinan pemulihan. Keanggotaan instalasi diperiksa lagi setelah pemulihan.
