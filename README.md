<div align="center">

<a href="https://oxtara.bionicloud.net"><img src="brand/oxtara-shield-sight-icon-1024-v1.svg" alt="oxTARA" width="84" height="84"></a>

# oxTARA

### Threat analysis for vehicles, from the first asset to the signed-off report.

A desktop workbench for automotive Threat Analysis and Risk Assessment under ISO/SAE 21434.

[![CI](https://github.com/HenryCooper86/oxTARA/actions/workflows/ci.yml/badge.svg)](https://github.com/HenryCooper86/oxTARA/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/HenryCooper86/oxTARA?color=c8b560&label=release)](https://github.com/HenryCooper86/oxTARA/releases/latest)
[![ISO/SAE 21434](https://img.shields.io/badge/ISO%2FSAE-21434-2f6f4e.svg)](docs/methodology.md)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-555.svg)](#build-the-desktop-app)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db.svg)](https://v2.tauri.app)

[**Website**](https://oxtara.bionicloud.net) &middot; [**Download**](https://github.com/HenryCooper86/oxTARA/releases/latest) &middot; [**Try it**](#try-it-in-five-minutes) &middot; [**Features**](docs/features.md) &middot; [**Methodology**](docs/methodology.md) &middot; [**Architecture**](docs/architecture.md) &middot; [**Documentation**](#documentation) &middot; [**Changelog**](CHANGELOG.md)

</div>

oxTARA walks an engineer from the item definition to treatment decisions and an approved report.
Every rating carries a reference and a rationale, every control is tracked once with its test
evidence, and every report claim traces back to the records behind it. It runs on your machine,
works fully offline, and keeps the optional AI assistant's drafts out of the analysis until an
engineer accepts them.

<p align="center">
  <img src="docs/images/register.jpg" alt="oxTARA risk register: fourteen attack paths across five assets, with initial risk, residual risk, review state and a Record decision action on each row" width="900">
</p>

<p align="center"><sub>The risk register for the built-in training example with four threat-library templates added. All ratings are synthetic.</sub></p>

## What you get

| | |
|---|---|
| **Analyse** | Item definition → assets → damage scenarios → STRIDE threats → attack paths → feasibility → risk → treatment. Stable references (`AS-001`, `TS-002`, `AP-003`, `MT-004`) follow every record into the register, search, exports and reports. 14 threat-library templates, plus platform packs for Horizon Robotics and D-Robotics compute |
| **Rate** | Impact across safety, financial, operational and privacy; feasibility on the five standard metrics, combined by the Annex G attack-potential method (or average, or maximum). A 5×5 matrix gives the risk value; each project can carry its own matrix and acceptance threshold |
| **Treat** | Shared control records with status, owner and test evidence, so one measure is tracked once. Avoid, reduce, share or retain, with a rationale and residual risk. Optionally count a risk as treated only when its control is verified by passing evidence |
| **Draw** | A vehicle data-flow canvas with automotive stencils and trust zones. A versioned rule pack proposes STRIDE threats for you to review and insert, and drafts assets from what you drew |
| **Review** | A project-wide risk register with Excel/CSV export and import, sealed baselines with exact before/after diffs, a daily review draft, and review by file: a colleague's returned decisions are adopted only when you accept them |
| **Report** | Executive, engineering, assurance and supplier editions as Word, PDF or Markdown, with claim-level source tracing, a "What's left before approval" checklist, and approval by a reviewer other than the preparer. ReqIF and Jira CSV for engineering handoff |
| **Go further** | ISO 26262 HARA and ASIL, cybersecurity goals and claims with a derived GSN assurance case, standards coverage for ISO/SAE 21434, ISO 26262, UN R155 and GB 44495/44496, and a sealed BOM with live OSV.dev and NVD advisories |
| **Assist (optional)** | Drafts assets, scenarios, attack paths and mitigations with OpenAI-compatible, Anthropic, Gemini or local Ollama models, or the built-in knowledge base with no key at all. Every generation is kept in an evidence ledger for an engineer to accept or reject |

Every feature in detail: **[docs/features.md](docs/features.md)**.

<table>
  <tr>
    <td width="50%"><img src="docs/images/canvas.jpg" alt="The TARA canvas: telematics unit, central gateway and braking ECU in three trust zones, with the gateway's security profile in the inspector and two model warnings about unauthenticated cross-boundary senders"></td>
    <td width="50%"><img src="docs/images/reports.jpg" alt="Reports: the engineering TARA edition with a What's left before approval checklist showing four blocking checks, each with a Fix link, and document-control fields for preparer and reviewer"></td>
  </tr>
  <tr>
    <td><sub>The TARA canvas flags unauthenticated flows that cross a trust boundary.</sub></td>
    <td><sub>Reports list what blocks approval, each with a link to fix it.</sub></td>
  </tr>
</table>

## How it works

![How oxTARA fits together: a React workbench on a small Rust shell. Projects, keys and exports stay on your computer; the network is used only when you ask.](docs/architecture/overview.svg)

All the domain logic, from the risk engine to the report compiler, is plain TypeScript under
`src/lib`, tested without a browser. The Rust shell stays small: files, Trash, the OS keychain,
streaming model requests, advisory fetches and the updater.

![One attack path, rated: four impact ratings give the impact value, five feasibility metrics give attack feasibility by the Annex G method, the 5×5 matrix gives the risk value, and anything above the threshold needs a treatment decision.](docs/architecture/rating.svg)

The same calculation in the app: raising three metrics on the training example turns a medium
risk critical, and Reports flags it at once.

<p align="center"><img src="docs/images/rate-attack-path.gif" width="760" alt="Recording of the app: on the training example's attack path AP-001, elapsed time, specialist expertise and equipment are raised to 5, the feasibility becomes 5 and the risk badge changes from Medium to Critical"></p>

[Architecture](docs/architecture.md) has the rest, animated: how records link from the item to the
approved report, the canvas rule pack, the optional AI assistant, review and approval, and the
release pipeline, each with a sequence chart. The website shows them at
[oxtara.bionicloud.net/architecture](https://oxtara.bionicloud.net/architecture/).

## Try it in five minutes

The browser build needs only Node.js (22.20+ or 24.12+) and no Rust or API key:

```bash
npm ci
npm run dev
```

Open the printed local URL and choose **Learn with an example** for a six-step guided tour of a
fictional gateway assessment, or **Start my own assessment**. The browser build saves work in that
browser profile. For help inside an assessment, follow the
[engineer quick start](docs/product/engineer-pilot.md#first-analysis).

## Build the desktop app

Prerequisites: Node.js 22.20+ or 24.12+ with npm, [Rust](https://rustup.rs) (stable), and your
platform's build tools (Xcode Command Line Tools, MSVC Build Tools with WebView2, or WebKitGTK) as
listed in the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev       # run with hot reload
npm run tauri build     # installer for the current OS
```

Installers for macOS (Apple silicon and Intel) and Windows are on the
[releases page](https://github.com/HenryCooper86/oxTARA/releases/latest). They are not yet notarized
or code-signed, so the operating system warns on first launch: on macOS, right-click the app and
choose **Open**, or allow it in System Settings → Privacy & Security; on Windows, choose
**More info → Run anyway**. Linux builds from source. See [docs/release.md](docs/release.md).

## Tests

```bash
npm run test:run                                  # frontend unit and component tests
npm run test:coverage                             # the same, with coverage
cargo test --manifest-path src-tauri/Cargo.toml   # storage, credential and advisory tests
npm run lint:styles                               # design-token discipline
```

On every push to `main` and every pull request, CI runs `npm audit`, typecheck, ESLint, style lint,
the unit tests, browser checks (accessibility, keyboard, narrow-window reflow, performance budgets,
team review), the production build, cargo fmt/clippy/test, and a native desktop persistence smoke
test.

## Documentation

| Read | For |
|---|---|
| [Features](docs/features.md) | Everything the workbench does, workflow by workflow |
| [Methodology](docs/methodology.md) | Risk matrix, feasibility methods, the Annex G adaptation, treatment policy, ISO 26262 |
| [Model providers](docs/model-providers.md) | Setting up the optional AI assistant |
| [Architecture](docs/architecture.md) | Animated diagrams of every part, sequence charts, tech stack and source layout |
| [Engineer quick start](docs/product/engineer-pilot.md) | A first analysis, step by step |
| [Release process](docs/release.md) | Versioning, signing and the updater |
| [Changelog](CHANGELOG.md) | What changed in each version |
| [All documentation](docs/README.md) | Product reviews, validation reports and design records |

## Limits

- oxTARA supports ISO/SAE 21434 and ISO 26262 work products. It does not certify anything, and it
  does not replace engineering judgement. Coverage views show where evidence lives;
  organisation-wide compliance stays outside the workbench.
- The built-in matrix and acceptance threshold are a starting policy. Confirm them with your
  methodology owner before using them for engineering decisions.
- The assistant's output is advisory. Nothing it drafts enters the analysis or a report until an
  engineer accepts it.
- Imported registers start unassessed. Risk values and treatment decisions are never taken from a
  flat file.

## License

[MIT](LICENSE)
