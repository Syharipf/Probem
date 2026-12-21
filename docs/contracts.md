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

Kunci idempotensi dicakup oleh proyek, run, dan operasi. Simpan digest input kanonis serta tanda terima dalam transaksi yang sama dengan perubahan. Replay kunci dan digest sama memberi tanda terima yang sama. Kunci sama dengan isi lain memberi 409. Untuk mencegah duplikasi dengan kunci baru, deduplikasi impor identik menurut digest artefak, adapter/profil dan mapping dalam run. Benturan ordinal atau ID sumber dengan isi berbeda menghasilkan konflik dan memerlukan pemetaan ulang atau run baru yang sah. Validasi seluruh batch sebelum commit hasil. Kegagalan parser menyimpan audit dan karantina, serta tidak meninggalkan attempt parsial.

Galat memuat code, requestId, pesan aman, field opsional, dan retryable. Gunakan 401 untuk sesi tidak sah, 403 untuk aksi yang dilarang pada proyek terlihat, 404 untuk objek di luar lingkup, 409 untuk state/epoch/idempotensi, 412 untuk ETag usang, 413 untuk ukuran, 422 untuk versi/format/mapping tidak didukung, dan 429 untuk kuota sementara. Retry jaringan memakai kunci sama. Konflik memerlukan baca ulang versi atau koreksi input sebelum mengulang.
