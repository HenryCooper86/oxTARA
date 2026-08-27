# TARA Canvas Phase 2 — Evidence Manifest

Date: 2026-08-27 (Asia/Shanghai)

## Visual inputs and captures

| Artifact | Dimensions | SHA-256 | Purpose |
| --- | ---: | --- | --- |
| `docs/superpowers/specs/assets/2026-08-26-tara-canvas-analyst-command-deck.png` | 1487 x 1058 | `9e1623238983c9a233dea86d28f0394bb1e31baa7fcd47a8c2c742529fbed236` | Selected Phase 2 design reference |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/source-reference-normalized-1229x768.png` | 1229 x 768 | `779dbeddbb31fe556ac912a172c0dad979204c30c86567d92fe83f3429de8299` | Complete source proportionally fit to 1079 x 768 and centered with 75-pixel neutral side padding |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2a/native-desktop-central-gateway-selected.png` | 1319 x 768 | `e78012d2c81d4e88a489459433c94c6d526a8f4ce5c97c45142589c0c271fe39` | Accepted Phase 2A native checkpoint |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-wide-central-gateway-selected.jpeg` | 1229 x 768 | `1585db5bea2b88c3e41f3b8c8f2ee5148ab2884591b391696e97592bebddc339` | Current signed-package wide state |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-wide-central-gateway-selected.png` | 1229 x 768 | `b3c2877015a09a8c1566d26b30e832fde68b89f36345207ef4d83b55b89d4e34` | Lossless-converted wide comparison cell |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-1080-min-sidebar-expanded-saved-view.jpeg` | 922 x 768 captured / 1080 logical | `adb60e352e10bc38f3c0640c5c757325d5bc7d088e430c844f90bcfb2c110a25` | Current signed-package exact configured minimum with sidebar/Saved views/inspector expanded |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-1080-min-sidebar-expanded-saved-view.png` | 922 x 768 captured / 1080 logical | `aafc89935be5254cd1fa96d24e1934ae8868ee3db7307c635e8b03a244563fc8` | Lossless-converted minimum comparison cell |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-pointer-stencil-placed.jpeg` | 1229 x 768 | `c200b9db17565d63fe5ae15e8bcc563e8e39483c106c94e48a79633b046f59ef` | Rebuilt signed app after native Steering ECU activation and blank-canvas pointer placement: Design 5, created object selected and inspected |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/native-pointer-connect-created.jpeg` | 1229 x 768 | `7fb5a2264379d2a0b983f5eec984a1d0208665eaac67d79c48a559be2a65eece` | Rebuilt signed app after native connect-handle drag: fourth flow selected and inspected |
| `docs/superpowers/qa/2026-08-26-canvas-phase-2b/combined-reference-phase2a-phase2b-wide-1080-min.png` | 4723 x 768 | `fa4248c3f9847a04ca371abe49d19b0e1d6639c4c4f4eb842014648277ee5992` | Single full-fit side-by-side visual QA artifact |

The combined artifact order is: complete selected design reference, accepted Phase 2A native checkpoint, current Phase 2B wide capture, and current Phase 2B exact configured 1080-min capture. The 1487 x 1058 source is proportionally reduced to 1079 x 768, never cropped or stretched, then centered in its 1229 x 768 cell with 75 pixels of neutral `#f2f1ed` padding on each side. Eight-pixel gold dividers preserve the four unscaled evidence cells.

The 922-pixel capture width is the Mac display-scaled representation of the Tauri window's configured `minWidth: 1080`, not a smaller CSS viewport. The configured 1440-wide state is captured at 1229 pixels under the same scale.

## Native package

| Artifact | Size | SHA-256 |
| --- | ---: | --- |
| `src-tauri/target/release/bundle/macos/oxTARA.app/Contents/MacOS/tara-agent` | 15,109,136 bytes | `11e63882e7a530040d1e8c60360e5d42bff777d308c5e02b3cff2ddac2b9e9c0` |
| `src-tauri/target/release/bundle/dmg/oxTARA_0.1.0_aarch64.dmg` | 5,537,027 bytes | `88df204447fbe257f7705a6b794f390cbb60edf1af1161ac61648ecafeaa3551` |

Codesign verification: valid on disk; satisfies its Designated Requirement; identifier `com.oxtara.taraagent`; arm64; ad hoc hardened runtime; CDHash `14c8b1796cda6a5f25413b442e493c0e47b91a9a`.

The exact signed app passed cold-window route-owned Fit and Mod+F Search before any resize, then returned to the current `Task 8 Review` presentation and pristine four-element/three-flow model. The visible matched-state evidence did not change in this behavior-only correction, so the comparison assets and their hashes above remain authoritative and were not rebuilt.

## Records

- `automated-gates.md` — exact JS/style/build/Rust/package/signature counts and accepted build warnings.
- `manual-qa.md` — packaged-native Phase 2B checklist, Phase 2A regression, restart persistence, accessibility observations, and completed native pointer gesture evidence.
- `/design-qa.md` — final reference and native comparison judgment.
