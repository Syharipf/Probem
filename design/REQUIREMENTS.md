# AX-10 Axiom design

Open [Axiom.figcraft](Axiom.figcraft) in FigCraft 0.20.0. Presentation starts at **Desktop QA workspace** or **Self-hosted web**. Layer text and geometry are editable. PNG filenames match frame names. The 1440 × 900 workspace is shared by desktop and wide web, with 840 × 850 web layouts for overview and export. These are synthetic examples against AX-04 at base `5b8e36f2aa769d103b10ba88d079b272aa4a0ab8`.

| Frames | Requirements and acceptance | User work |
| --- | --- | --- |
| 01, 22, 23, 16, web-23 | FR-01, QR-01/03/04, AT-01/08 | Switch Catalog/Billing, resume scoped draft, monitor concurrent imports and exports, open job center |
| 02–04, corresponding web frames | FR-02/09, AT-02 | Plan scope, schedule and risk. Set applicability across all nine quality characteristics, approve N/A with reason, follow revision trace and revise approved baseline |
| 05–06, corresponding web frames | FR-03, AT-03 | Readiness gates and invalidation, manual oracle and result, evidence, retry lineage |
| 07–09, corresponding web frames | FR-04, QR-05/06, AT-04 | Planned format matrix, JMeter cohort validation, Playwright identity and retries, receipt replay and invalid mapping |
| 10, web-10, 23 | FR-05, QR-03/07, AT-05 | R2 planned runner review, limits, authorization and cancellation |
| 11–13, corresponding web frames | FR-06, AT-03 | Triage, retest by build, evidence permissions, gate review, waiver scope and release sign-off |
| 14–15, 19, corresponding wide web frames | FR-07, AT-06 | Frozen report, metric charts, six document generators, redaction and export |
| 17, 20 | FR-08, QR-02/05, AT-07 | Local backup/restore validation, planned R3 transfer, write fencing and read-only restore |
| 18, web-18, 16 | FR-03/04/06/08, QR-02/03/04, AT-03/04/07 | Incomplete evidence, permission, empty filters, offline, restore failure and authority conflicts |
| 21 | QR-04, AT-08 | Shared visual tokens, text statuses and focus treatment |

## Design handoff

- Keep the project tab, breadcrumb and origin on receipts. On project switch, restore that project's last view and drafts. On role denial show safe guidance and request ID. Outside the user's scope show a generic unavailable message.
- In planning, open a requirement or case row to edit its revision. Submit for review, then record approval from an eligible QA lead separate from the author. Resolve all mandatory checks and approve readiness before Start becomes enabled. On stale revision retain draft text and offer reload and compare.
- Reports resolve the planned slot universe before filtering attempts by UTC time. Status drilldown keeps card denominators. SS1 shows design coverage 3/3, progress 3/6, pass rate 2/3, one retry, and p95 400 ms against 300 ms. The valid 250 ms variant gives Go when all gates pass. A valid latency waiver gives Conditional go. Mandatory security Unknown gives No-go.
- An incomplete attempt uses Error with the evidence reason. Evaluate gate Unknown separately when evidence is insufficient, unless available evidence already proves failure. D10 remains an open defect for risk review. The failed unwaived latency gate drives the SS1 decision.
- Use visible focus with semantic controls and status labels, 40 px control targets and 45 px dense rows. Tab order follows project tabs, section navigation, heading actions, fields and content. Restore focus on dialog dismissal, announce job and inline error updates, associate messages with inputs, and provide chart values as text or tables. At narrow widths collapse navigation, stack cards and keep wide data tables independently scrollable with headings. Verify keyboard and screen reader operation in the application.
- R1 desktop targets import-first with candidate tuples. R2 managed runner and R3 self-hosted web are planned. Wide web uses shared desktop patterns. Prototype navigation links are illustrative. Mutations, eligibility rules, runtime accessibility, actual document export and responsive reflow require implementation verification.

## Assets

All geometry, charts and mockup copy are original project design layers. The source references the installed Noto Sans family (SIL Open Font License 1.1). No font binaries or external image assets are included.

## Verification

FigCraft reopened the native document and exported all 39 frames with no missing fonts or import notes. Inspected render sheets for every frame and the SS1 report at full size. Checked SS1 values against the reviewed fixture and verified that the branch diff contains design files only.

## AX-13 state corrections

| Frames | Changed behavior |
| --- | --- |
| 20-backup | Activation blocked pending compatibility, validation, staging and read verification |
| 23-jobs and web-23-jobs | J54 receipt persisted with result pending. J61 quarantine follows verified shutdown |
| 05-readiness and web equivalents | Linked QA lead approval, Ready with authorized Start, and profile-change invalidation to Planned |
| 09-playwright and web equivalent | Separate PW-R2 fixture PW-F01, slot PW-S1 and case PW-C1@1; SS1 keeps its manual attempt lineage |

FigCraft reopened and exported all 45 frames. The 13 affected renders were inspected. The readiness links illustrate state progression; actual fixture resolution, role enforcement and approval are implementation checks.

## AX-14 intermediate workflows

| Frames | Design and interaction coverage |
| --- | --- |
| 01, 16, 19, 22, 23, web-23 | Grouped navigation, persistent build and environment on wide screens, release filters and saved-view control, billing scope, job log and compact web drawers |
| 02, 04, 11, 12 and wide web equivalents | Selected risk, slot and defect detail, prior decision and next action |
| 06 and web-06 | Suite tree, steps and oracle, result picker, actual input, evidence upload and required reason for Blocked or Skipped |
| 07–10, 24 and wide web equivalents | Integration actions route to profile editing, JMeter validation, Playwright mapping or managed launch review. Queue links to the matching surface's job center |
| 14, 15, 19 and wide web equivalents | SS1 drilldown and preview, template and section controls, compact export drawer |
| 24 and web-24 | QR-06 adapter engineering verification: canonical results, atomic rejection, unchanged report calculator and core schema, and fixture parity. Execution remains an engineering check |

Billing lifecycle routes and web Billing switching are visibly unavailable in this prototype. The compact web report stays in the compact layout. Desktop and web route checks each reached 22 distinct frames, including the required integration paths, and found no cross-surface edge from either entry. Billing stays in P2 until selecting the Catalog tab. Search, sort, selection, input values, actual file handling, runner execution and exported document behavior remain implementation work. Prototype navigation illustrates transitions.

Reopened the native source and exported 47 preview PNGs in FigCraft 0.20.0. Inspected the full contact sheet and enlarged key renders. The AX-13 baseline screenshots for overview, manual, preview and document generation are in [evidence/ax-13](evidence/ax-13).
