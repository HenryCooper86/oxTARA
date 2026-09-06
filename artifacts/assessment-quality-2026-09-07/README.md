# Assessment quality verification — 7 September 2026

- Full suite: 82 files, 1,680 tests passed; production build, style lint and whitespace checks passed.
- Regression cases: no paths, no damage, broken damage link, invalid impact/feasibility, mixed assessed and unassessed paths, explicit residual evidence, invalid residual preview, legacy records preserved.
- Production browser at 127.0.0.1:4173: isolated multi-item fixture; dashboard shows one assessment gap; report shows it separately from numeric risk, describes incomplete posture, blocks approval and names the source threat; matrix excludes invalid paths. No browser errors or page overflow.
- `report.png`: visible report summary and incomplete-assessment decision signal.
- Calculation model v2 changes computed projections, not saved engineering ratings. It deliberately invalidates prior report fingerprints so old approval baselines need review. JSON contains nullable initial risk and omits residual results without explicit valid evidence and a complete decision.
- Native packaging and native save dialogs were not re-tested. CAL table values remain transcribed and unverified against the licensed standard text.
