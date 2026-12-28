# Berkas Requirements

Gunakan dialog desktop untuk memilih berkas CSV UTF-8 dengan pemisah koma atau XLSX dengan satu lembar standar (`sheet1.xml`). Gunakan sel teks biasa tanpa formula. Impor dibatasi 4 MiB, 1.000 baris data dan 4.096 byte per kolom. Header harus unik. Hanya `title` yang wajib diisi.

```csv
id,title,description,kind,priority,module,source,assignee,status,category,feature,sourceType,tags
,Checkout,Show the order total,Functional,High,Cart,PRD-01,Ayu,Draft,Transaction,Order total,PRD,"[""checkout"",""smoke""]"
```

Berkas lama dengan delapan kolom tetap bisa diimpor. Kolom `sourceType` menyimpan jenis sumber, sedangkan `source` menyimpan referensinya. Isi `tags` dengan array JSON berisi teks, misalnya `["checkout","smoke"]` dalam satu sel Excel. Di CSV, gandakan tanda petik seperti pada contoh.

Ekspor menyertakan 13 kolom termasuk `id` (contoh `REQ-001`). Impor mencocokkan ID dengan proyek yang sedang dibuka. Pastikan file berasal dari proyek yang sama karena ID dapat berulang di proyek lain. Kosongkan ID untuk membuat requirement baru. File lama tanpa kolom ID juga membuat requirement baru. Sel kosong mempertahankan nilai lama. Gunakan `[]` untuk mengosongkan tag. Periksa **View changes** sebelum menekan **Confirm import**. ID ganda, ID yang tidak dikenal, requirement yang diarsipkan, dan baris tanpa perubahan dilewati.

Riwayat, tautan lampiran, dependensi antar-ID proyek, dan data analisis lanjutan tetap berada di proyek. Pada CSV, nilai yang menyerupai formula mendapat awalan apostrof sehingga tetap menjadi teks. Awalan ini dipertahankan saat impor ulang.

Lampiran maksimal 10 MiB per berkas dengan nama maksimal 160 byte. Probem menyimpan salinan lokal di `.probem/attachments/` untuk proyek folder desktop atau di data aplikasi untuk proyek lama tanpa folder. Melepas referensi lampiran tidak menghapus salinan lama. Pilih nama baru saat menyimpan ekspor atau mengunduh lampiran. Probem tidak menimpa berkas yang sudah ada.


Di **Details → Find unused files**, pemilik proyek pribadi atau QA Lead dapat memeriksa berkas lokal yang tidak terhubung lagi. Pemeriksaan melindungi requirement aktif dan arsip, bukti tes, defect, snapshot serta backup dalam database. Sebelum menekan **Delete permanently**, tutup editor lain dan pastikan berkas tidak dibutuhkan oleh draf yang belum tersimpan atau salinan backup eksternal. Probem memeriksa ulang referensi saat konfirmasi. Penghapusan berkas bersifat permanen.
