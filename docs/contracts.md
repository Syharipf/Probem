# Kontrak data dan API

Gunakan kontrak usulan ini untuk menyambungkan domain, klien dan adapter. ID objek adalah string opak. Semua referensi persisten memuat project ID dan waktu disimpan sebagai UTC RFC 3339. Aktor diturunkan dari sesi atau identitas job terikat proyek.

## Data inti

| Entitas | Field inti dan integritas |
| --- | --- |
| Project dan membership | projectId, authorityId, epoch, role. Setiap koleksi dan foreign key terlingkup projectId. |
| Requirement, risk, condition, caseRevision | ID stabil, nomor revisi, tautan antar revisi, tipe FR/NFR, karakteristik, applicability, langkah, oracle, unit/ambang, risiko. |
| Baseline | ID, nomor revisi, status, manifest revisi kebutuhan/kasus/profil dan aturan keluar, approver, approvedAt. Manifest immutable setelah approve. |
| Run dan slot | runId, baselineId, buildId, environmentId, daftar slot unik (caseRevisionId dan konfigurasi). |
| Attempt dan evidence | ID, slotId, urutan, status, sumber, provenance, measurement, evidenceId, waktu, supersedes/retestOf. Bukti menyimpan digest, ukuran, klasifikasi dan lokasi internal. |
| Job | jobId, projectId, runId, epoch, configDigest, state dan cancelRequestedAt. Hasil terminal dipilih dengan compare-and-set. |
| Defect, waiver, decision | Defect merujuk attempt. Waiver merujuk gate dan build/lingkungan. Keputusan merujuk snapshot dan waiver terversi. |
| Snapshot dan audit | Manifest snapshot membekukan referensi/revisi dan rentang data. Audit merekam aksi dan hasil tanpa nilai rahasia. |

Nama field untuk tautan konfirmasi adalah `retestOf`. Pemetaan ID eksternal berlaku per adapter, profil dan baseline. ID asing atau hasil ambigu menghentikan commit batch.

## Operasi v1

Tauri memakai command ekuivalen. Web mengusulkan prefix `/v1/projects/{projectId}`. Mutasi membawa `authorityEpoch`. Perubahan draf memakai `If-Match` dengan ETag versi. Semua keberhasilan memberi requestId, projectId, dan ID atau revisi hasil.

| Operasi HTTP | Masukan → hasil |
| --- | --- |
| PATCH /drafts/{id} | Patch tervalidasi dan ETag → 200 + revisi baru |
| POST /baselines/{id}/approve | ETag + manifest yang ditinjau → 200 + revisi immutable |
| POST /runs | Baseline approved, build, lingkungan, slot → 201 + run planned |
| POST /runs/{id}/attempts | Slot, hasil manual, bukti, retestOf opsional → 201 + attempt |
| POST /runs/{id}/imports | Artefak staging, profil adapter, mapping terversi dan kunci idempotensi → 202 + job |
| POST /runs/{id}/jobs | Konfigurasi terverifikasi, profil runner, kunci idempotensi → 202 + job |
| GET /jobs/{id} dan POST /jobs/{id}/cancel | Status atau permintaan batal, 200/202. Status terminal tetap. |
| POST /defects, /waivers, /decisions | Bukti atau snapshot yang sesuai, peran yang sesuai → 201 |
| POST /snapshots dan /snapshots/{id}/exports | Lingkup, lalu format/template → 201 snapshot atau 202 job ekspor |

## Envelope hasil v1

Contoh record kanonis untuk satu batch, dengan semua ID berasal dari proyek P1.

```json
{
  "schemaVersion": 1,
  "projectId": "P1",
  "authorityEpoch": 3,
  "runId": "R1",
  "baselineId": "B1",
  "source": {
    "mode": "import",
    "engine": "playwright",
    "engineVersion": "1.51.0",
    "adapterVersion": "1.0.0",
    "profileId": "pw-json-v1",
    "artifactId": "E1",
    "mappingRevision": "M1"
  },
  "attempts": [
    {
      "externalId": "checkout:retry0",
      "slotId": "S1",
      "ordinal": 1,
      "status": "fail",
      "durationMs": 850,
      "endedAt": "2026-12-21T02:00:00Z",
      "evidenceIds": ["E1"]
    }
  ]
}
```

Versi contoh hanya ilustrasi. Status attempt adalah pass, fail, blocked, skipped, error atau cancelled. Missing diturunkan dari slot tanpa attempt. Measurement opsional menyimpan nama, unit, nilai, populasi, dan konfigurasi pengukuran. Nilai tak tersedia ditandai null dengan alasan. Durasi milidetik nonnegatif. Saat tidak ada waktu sumber yang dapat dipercaya, simpan null, alasan, dan waktu ingestion tersendiri. Mode manual mencatat aktor. Mode managed mencatat job, digest paket dan konfigurasi, runtime/platform, serta exit status. Setiap mode menautkan build, lingkungan, dan sumber bukti melalui run dan manifest.

Kunci idempotensi dicakup oleh proyek, run, dan operasi. Simpan digest input kanonis dan tanda terima bersama perubahan sinkron, atau bersama job pada T1 untuk operasi asinkron. Replay kunci dan digest sama memberi tanda terima yang sama. Kunci sama dengan isi lain memberi 409. Untuk mencegah duplikasi dengan kunci baru, deduplikasi impor identik menurut digest artefak, adapter/profil dan mapping dalam run. Benturan ordinal atau ID sumber dengan isi berbeda menghasilkan konflik dan memerlukan pemetaan ulang atau run baru yang sah. Validasi seluruh batch sebelum commit hasil. Kegagalan parser menyimpan audit dan karantina, serta tidak meninggalkan attempt parsial.

Galat memuat code, requestId, pesan aman, field opsional, dan retryable. Gunakan 401 untuk sesi tidak sah, 403 untuk aksi yang dilarang pada proyek terlihat, 404 untuk objek di luar lingkup, 409 untuk state/epoch/idempotensi, 412 untuk ETag usang, 413 untuk ukuran, 422 untuk versi/format/mapping tidak didukung, dan 429 untuk kuota sementara. Retry jaringan memakai kunci sama. Konflik memerlukan baca ulang versi atau koreksi input sebelum mengulang.

## Readiness dan ingestion

Tester menyimpan PATCH /runs/{id}/readiness dengan ETag. Checklist immutable per revisi menyimpan run, baseline, build, lingkungan, profil, item wajib, status pass/fail/unknown, bukti dan validator. Item wajib mencakup build, fixture, akses, izin target, kapasitas dan dukungan profil. QA lead menjalankan POST /runs/{id}/ready. Checklist wajib seluruhnya pass. Approval menyimpan aktor, waktu, fingerprint dan revisi, atomik dengan planned → ready. Perubahan input sebelum start mengembalikan ready → planned dan mencabut approval. Input run running atau terminal tetap.

Tester atau engineer berizin memanggil /runs/{id}/start untuk ready → running dengan validasi ulang fingerprint dan izin. QA lead memanggil /complete untuk running → completed jika job terminal dan setiap slot punya hasil atau alasan missing. Tester pemilik atau QA lead memanggil /cancel pada planned, ready atau running. Untuk running, hentikan job sebelum menetapkan cancelled. Audit menyimpan transisi, approval, invalidasi, penolakan dan requestId. Gunakan 403 untuk role, 409 untuk state/epoch, 412 untuk ETag, 422 untuk checklist invalid.

Sebelum ingestion, periksa sesi, role tester/engineer, project ID, epoch, state running, readiness, baseline/build/lingkungan, versi skema/profil, izin sumber, digest/ukuran/tipe artefak, mapping, lingkup slot/bukti, enum, ordinal, unit, waktu dan aturan sampel. Validasi kembali state, epoch dan relasi pada commit. Attempt manual juga memerlukan state running dan oracle revisi yang sesuai.

## Dua transaksi ingestion asinkron

T1 menyimpan job queued, referensi staging yang tahan crash, receipt 202 dan audit secara atomik bersama kunci idempotensi. Replay setelah respons hilang mengembalikan job ID yang sama. Sebelum commit, retry dapat membuat job pertama.

T2 memeriksa lease dan fencing token worker, status job, epoch dan relasi. Commit seluruh attempt, referensi bukti, status terminal dan audit dalam satu transaksi. Untuk invalidasi/cancel, commit status terminal dan audit tanpa attempt. Crash sebelum T2 memungkinkan replay oleh lease baru. Crash setelah T2 mengembalikan hasil tersimpan tanpa duplikasi. Worker usang ditolak. Untuk managed run, verifikasi proses lama berhenti sebelum pemulihan. Jika efek pada target tidak diketahui, tandai error dan minta keputusan operator sebelum retest.

## Evaluasi gate pada snapshot

PolicyRevision immutable menyimpan gate, operator, unit, profil/populasi, minimum sampel, toleransi missing, bukti wajib dan waivable. Snapshot membekukan policyRevision, hasil setiap gate, bukti, applicability, waiverRevision dan cutoff. Bukti cukup menghasilkan pass/fail. Bukti tidak lengkap atau tidak jelas dan applicability yang belum diputuskan menghasilkan unknown, kecuali bukti valid sudah membuktikan kegagalan menurut kebijakan.

| Hasil gate | Kebijakan | Waiver | Kontribusi |
| --- | --- | --- | --- |
| Pass atau N/A disetujui | Apa pun | Apa pun | Memenuhi gate |
| Fail | Waivable | Valid dan mencakup fail | Conditional go |
| Unknown | Waivable | Valid dan secara eksplisit mencakup kekurangan bukti | Conditional go |
| Fail atau unknown | Waivable | Hilang, kedaluwarsa, di luar lingkup, belum disetujui atau tidak mencakup hasil | No-go |
| Fail atau unknown | Nonwaivable | Apa pun | No-go |

Agregasi memakai prioritas no-go, conditional go, lalu go. Waiver harus berlaku untuk gate/build/lingkungan pada cutoff dan saat persetujuan. Bila kedaluwarsa sejak cutoff, evaluasi snapshot baru. Pemilik rilis merekam evaluatedSnapshotId, digest, referensi waiver dan identitas aktor.
