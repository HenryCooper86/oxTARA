# Methodology

How oxTARA turns ratings into risk values and decisions. The exported report documents the same
matrix, scales and method for each analysis.

oxTARA combines two analyses and keeps them separate:

- **ISO/SAE 21434 (cybersecurity).** The impact of a damage scenario, combined with the attack
  feasibility of a path, gives a risk value through a 5×5 matrix.
- **ISO 26262 (functional safety).** A HARA classifies hazardous events (Severity S0–S3,
  Exposure E0–E4, Controllability C0–C3) to QM or ASIL A–D. The ASIL belongs to the hazardous event
  and carries into safety goals after explicit review. It is never calculated from cybersecurity
  risk. Cybersecurity damage scenarios link to it as trace evidence through the TARA↔HARA interface.

## Impact

Each damage scenario is rated 0–4 for safety, financial, operational and privacy impact (none,
negligible, moderate, major, severe). The impact value is the highest of the four, plus one, so
it runs from 1 to 5.

## Attack feasibility

Each attack path is rated 1–5 on the five standard metrics: elapsed time, specialist expertise,
knowledge of the item, window of opportunity and equipment. 5 is easiest for the attacker. One
of three methods combines them into a single 1–5 feasibility value:

| Method | How it combines the five metrics |
|---|---|
| **Annex G attack potential** (default for new analyses) | Converts each level to effort points, adds them up, and maps the total to a rating. Details below |
| Average | The mean of the five, rounded |
| Maximum | The highest of the five, a conservative choice |

The method is stored with the analysis and travels with its exported files, so two engineers
exchanging a file always get the same numbers. Settings shows the current analysis's method
separately from the device default for new analyses. Changing that default never re-rates
existing work.

### The Annex G adaptation

ISO/SAE 21434 Annex G rates each factor on four levels and has four feasibility bands. oxTARA's
scale has five levels and five ratings, so the tables are interpolated onto 1–5 and Annex G's
"High" band is split in two. These are not the standard's exact tables. Settings ("How Annex G is
adapted") and the report's methodology section show this mapping, generated from the same
constants the calculation uses (`src/lib/feasibility-method.ts`).

Effort points per level (level 1 is hardest for the attacker, level 5 easiest):

| Factor | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Elapsed time | 19 | 17 | 4 | 1 | 0 |
| Specialist expertise | 8 | 7 | 6 | 3 | 0 |
| Knowledge of the item | 11 | 9 | 7 | 3 | 0 |
| Window of opportunity | 10 | 7 | 4 | 1 | 0 |
| Equipment | 9 | 7 | 4 | 2 | 0 |

Total effort points to feasibility rating:

| Total | Feasibility | Annex G band |
|---|---:|---|
| 0–9 | 5 | High (lower part, split by oxTARA) |
| 10–13 | 4 | High (upper part, split by oxTARA) |
| 14–19 | 3 | Medium |
| 20–24 | 2 | Low |
| 25 or more | 1 | Very Low |

### Older analyses and files

Average was the default before attack potential became the default for new analyses. So that old
numbers never change silently:

- An existing local analysis without a stored method keeps the device method it had before the
  upgrade.
- An older project package uses the `meta.feasibilityMethod` it was exported with.
- A file with neither uses the method explicitly chosen on the importing device, or average if
  none was chosen, and says so in a notice. Review that choice, because a missing historical
  method cannot be inferred.

## Risk value and acceptance

The risk value is `matrix[feasibility][impact]`, from 1 (none) to 5 (critical). The built-in
matrix, with feasibility as rows (5 at the top) and impact as columns:

| Feasibility ↓ / Impact → | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| **5** | 2 | 3 | 3 | 4 | 5 |
| **4** | 2 | 2 | 3 | 3 | 4 |
| **3** | 1 | 2 | 2 | 3 | 3 |
| **2** | 1 | 1 | 2 | 2 | 3 |
| **1** | 1 | 1 | 1 | 2 | 2 |

By default, risk values up to 2 are acceptable, and higher values need an explicit treatment
decision. Each project can carry its own matrix and acceptance threshold (Reports → Risk matrix →
Edit risk model), which travel with its exports and appear in its report. A captured model can also
become the device default for new analyses.

The built-in matrix is a starting policy. Confirm the matrix and threshold with your methodology
owner before using them for engineering decisions.

## Treatment policy

By default, any linked control that has not been rejected counts as treatment coverage. That is
coverage, not proof of effectiveness or acceptance of residual risk. A project can instead require
a verified control with passing evidence before a risk counts as treated (Reports → Risk matrix,
"Treatment counts as done when"). The policy travels with the file and enters the report
fingerprint.

## Cybersecurity assurance level

A cybersecurity goal's CAL is never written automatically. Once an engineer chooses the attack
vector, oxTARA can suggest the CAL from impact and attack vector using the example table in
ISO/SAE 21434:2021 Annex E (Table E.1). That table is informative, so applying the suggestion
remains an engineering decision.

## Further reading

- [Engineering reliability review](product/2026-10-13-engineering-reliability.md): verified fixes,
  approval-baseline changes and remaining priorities.
- [Feature audit, 2026-12-10](product/2026-12-10-feature-audit.md): what was checked against the
  numbers, including all 80 S/E/C combinations against ISO 26262-3 Table 4.

> **Disclaimer.** oxTARA supports cybersecurity and functional-safety engineering work products. It
> does not provide certification and does not replace responsible ISO 26262 or ISO/SAE 21434
> engineering judgement.
