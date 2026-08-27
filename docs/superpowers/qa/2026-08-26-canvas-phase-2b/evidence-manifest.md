# TARA Canvas Phase 2 — Evidence Manifest

Date: 2026-08-27 (Asia/Shanghai)

## Visual inputs and captures

| Artifact | Dimensions | SHA-256 | Purpose |
| --- | ---: | --- | --- |
| `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png` | 1487 x 1058 | `9e1623238983c9a233dea86d28f0394bb1e31baa7fcd47a8c2c742529fbed236` | Selected Phase 2 design reference |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/source-reference-normalized-1229x768.png` | 1229 x 768 | `ca3e12dc1ca2d4ceb21f1b1e13d0529a41b0115ae0579a2383284b19203c80aa` | Normalized source comparison cell |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2a/native-desktop-central-gateway-selected.png` | 1319 x 768 | `e78012d2c81d4e88a489459433c94c6d526a8f4ce5c97c45142589c0c271fe39` | Accepted Phase 2A native checkpoint |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-wide-central-gateway-selected.jpeg` | 1229 x 768 | `1585db5bea2b88c3e41f3b8c8f2ee5148ab2884591b391696e97592bebddc339` | Current signed-package wide state |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-wide-central-gateway-selected.png` | 1229 x 768 | `b3c2877015a09a8c1566d26b30e832fde68b89f36345207ef4d83b55b89d4e34` | Lossless-converted wide comparison cell |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-1080-min-sidebar-expanded-saved-view.jpeg` | 922 x 768 captured / 1080 logical | `adb60e352e10bc38f3c0640c5c757325d5bc7d088e430c844f90bcfb2c110a25` | Current signed-package exact configured minimum with sidebar/Saved views/inspector expanded |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-1080-min-sidebar-expanded-saved-view.png` | 922 x 768 captured / 1080 logical | `aafc89935be5254cd1fa96d24e1934ae8868ee3db7307c635e8b03a244563fc8` | Lossless-converted minimum comparison cell |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/combined-reference-phase2a-phase2b-wide-1080-min.png` | 4723 x 768 | `2d3048761c17b2c45898c24d587140f149580018a05cec2bf146153652ecdd4d` | Single side-by-side visual QA artifact |

The combined artifact order is: normalized selected design reference, accepted Phase 2A native checkpoint, current Phase 2B wide capture, and current Phase 2B exact configured 1080-min capture. Eight-pixel gold dividers preserve the four unscaled evidence cells.

The 922-pixel capture width is the Mac display-scaled representation of the Tauri window's configured `minWidth: 1080`, not a smaller CSS viewport. The configured 1440-wide state is captured at 1229 pixels under the same scale.

## Native package

| Artifact | Size | SHA-256 |
| --- | ---: | --- |
| `src-tauri/target/release/bundle/macos/oxTARA.app/Contents/MacOS/tara-agent` | 15,109,136 bytes | `714677fc91452d29824da194b637ebd1e22e8679d672968927d203c7f8e7166f` |
| `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg` | 5,536,791 bytes | `ecf692b5dce024f66e8d3b2de5b16d702fc65e7ce1286027d4ad7c284ded1155` |

Codesign verification: valid on disk; satisfies its Designated Requirement; identifier `com.oxtara.taraagent`; arm64; ad hoc hardened runtime; CDHash `0780fbd1efcfc28456142d4f5dc75007f45eb3e7`.

## Records

- `automated-gates.md` — exact JS/style/build/Rust/package/signature counts and accepted build warnings.
- `manual-qa.md` — packaged-native Phase 2B checklist, Phase 2A regression, restart persistence, accessibility observations, and accepted pointer-automation limitation.
- `/design-qa.md` — final reference and native comparison judgment.
