# Berkas Requirements

Gunakan dialog desktop untuk memilih berkas CSV UTF-8 dengan pemisah koma atau XLSX dengan satu lembar standar (`sheet1.xml`). Gunakan sel teks biasa tanpa formula. Impor dibatasi 4 MiB, 1.000 baris data dan 4.096 byte per kolom. Header harus unik. Hanya `title` yang wajib diisi.

```csv
title,description,kind,priority,module,source,assignee,status,category,feature,sourceType,tags
Checkout,Show the order total,Functional,High,Cart,PRD-01,Ayu,Draft,Transaction,Order total,PRD,"[""checkout"",""smoke""]"
```

Berkas lama dengan delapan kolom tetap bisa diimpor. Kolom `sourceType` menyimpan jenis sumber, sedangkan `source` menyimpan referensinya. Isi `tags` dengan array JSON berisi teks, misalnya `["checkout","smoke"]` dalam satu sel Excel. Di CSV, gandakan tanda petik seperti pada contoh.

Impor menambahkan requirement baru. Ekspor menyertakan dua belas kolom tersebut. ID, riwayat, tautan lampiran, dependensi antar-ID proyek, dan data analisis lanjutan tetap berada di proyek. Pada CSV, nilai yang menyerupai formula mendapat awalan apostrof sehingga tetap menjadi teks. Awalan ini dipertahankan saat impor ulang.

Lampiran maksimal 10 MiB per berkas dengan nama maksimal 160 byte. Probem menyimpan salinan lokal di `.probem/attachments/` untuk proyek folder desktop atau di data aplikasi untuk proyek lama tanpa folder. Melepas referensi lampiran tidak menghapus salinan lama. Pilih nama baru saat menyimpan ekspor atau mengunduh lampiran. Probem tidak menimpa berkas yang sudah ada.
