# Platform architecture starters — design

Date: 2026-09-25. Second increment of the Horizon Robotics / D-Robotics integration
(`2026-09-25-platform-packs-design.md`): the packs gain **architecture starters** — complete
DFD starting points for a Journey-class ADAS domain controller and an RDK robot — and the
still-unused `Architecture.template` provenance field is finally written.

**Behaviour.** `platform-catalog.ts` extends `PlatformPack` with `architectures:
ArchitectureTemplate[]`. A template names its elements by kind, description and boundary
name-tags and its flows by element **names** (no ids — they are minted on apply), so a
template is pure data. `applyArchitectureTemplate(t)` returns a fresh `Architecture`:
`uid("elm")`/`uid("flw")` ids, name references resolved, `diagramName` set from the template,
and `template: { id, name, version }` stamped as provenance — the first writer of that field.
Boundary **geometry** is deliberately not written: elements carry boundary name-tags and
`resolveRegions` synthesizes the boxes, exactly as pre-geometry projects behave. Positions are
left unset so the default grid layout applies. The Threat library's Platform packs tab lists
each pack's starters under an "Architecture starters" heading with element/flow counts and
**Apply to analysis** (disabled without an open project, like asset templates). Applying to a
diagram that already has elements asks for confirmation naming what is replaced; the TARA
records (items, assets, threats) are never touched. When the current diagram's provenance
matches a starter, the card says so.

**Honesty constraints.** Starter topology follows public platform positioning (perception
compute with camera/radar/LiDAR input, vehicle-bus output, update path for firmware and
models; RDK board with ROS 2 software, teleoperation and fleet links, exposed development
interfaces). No element ships a pre-set security profile — modeled controls are the analyst's
claims about a real product, so a starter leaves them unset. A flow is marked authenticated
only where the named protocol authenticates by construction (mTLS/HTTPS, WebRTC sessions);
raw sensor links, in-vehicle CAN and SSH-with-defaults stay unauthenticated and honestly
surface the rule pack's warnings. Tests pin both rules.

**Non-goals.** No template picker inside the canvas view (the Library stays the single home
of platform content; the canvas is untouched); no auto-positioning or boundary geometry; no
assetId linking between starter elements and pack asset templates; no merging into an
existing diagram (apply replaces, with confirmation); no BOM side effects (next increment).

**Validation.** Unit tests: two starters with pinned element/flow counts; every flow
endpoint resolves; `validateArchitecture` reports no errors on either starter; ids are
freshly minted per apply; provenance + diagramName written; no element security flags;
authenticated flows only over authenticating protocols. Gates as usual; browser run: apply
the J6 starter to a fresh analysis, confirm the canvas renders elements/flows/boundaries and
the model message panel shows the honest unauthenticated-boundary warnings, replace-guard
asks before overwriting a non-empty diagram.
