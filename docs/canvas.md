# The TARA canvas

Draw the vehicle's architecture, and the canvas turns it into threats you can review and add to the
analysis. It lives under **Advanced → TARA Canvas** and works on the same project as every other
workspace: nothing is copied, and every threat it adds keeps a link back to the part of the diagram
it came from.

![Recording: a Keyless Entry Module is placed from the stencils, an Unlock request flow over UHF radio is drawn into the central gateway and marked as crossing a trust boundary, and Analyze grows from 10 to 15 generated threats, the first being spoofed keyless messages to the gateway](images/canvas-build.gif)

<sub>Recorded on the built-in training example. Its ratings and evidence are synthetic.</sub>

![Inside the TARA canvas: you draw stencils, flows, trust zones and security profiles into one canvas model; a model check reports ISO/SAE 21434 completeness messages; the model gives STRIDE threats, risk and coverage overlays, attack-route tracing, asset drafts, SVG and PNG export, and threats into the TARA. Lenses: System today; Assets & Harm, Threats, Attack Paths and Risk Treatment planned.](architecture/canvas-model.svg)

- [Draw the system](#draw-the-system)
- [Check the model](#check-the-model)
- [Generate threats](#generate-threats)
- [See risk on the diagram](#see-risk-on-the-diagram)
- [Draft assets](#draft-assets)
- [Find your way around](#find-your-way-around)
- [Edit with confidence](#edit-with-confidence)
- [Keyboard](#keyboard)
- [Export](#export)
- [Lenses](#lenses)

## Draw the system

The **Add** panel holds the building blocks:

- **26 automotive stencils**: 15 ECUs (central gateway, telematics unit, infotainment, ADAS and
  sensor fusion, braking, steering, camera, radar, LiDAR, battery management, keyless entry,
  V2X, OBD-II port, actuators, HMI and cluster), 3 data stores (firmware, map, telemetry and
  logs) and 8 external actors (driver, passenger, environment, OTA server, cloud backend, mobile
  app, EV charging station, other vehicles). Drag one in, click it, or press Enter on it to place
  it at the centre of the view.
- **Custom objects** for anything the stencils do not cover.
- **Trust zones**, such as a connectivity domain or a safety domain, drawn around the elements
  they contain.
- **Data flows** between two elements, each with a name, a protocol, whether it crosses a
  trust-zone boundary, and seven **modeled controls** the threat rules read: source
  authenticated, destination authenticated, confidentiality, integrity and replay protection,
  rate limiting and audit logging.

![The Add data flow form: Unlock request from the Keyless Entry Module to the central gateway over UHF radio, crossing a trust-zone boundary, with the seven modeled controls switched off](images/canvas-flow.jpg)

Select an element to see its **inspector**: its trust zones and its security profile
(authenticated, authorization, secure boot, audit logging). A selected flow shows its control
coverage, such as *0/7*, and lists the controls it is missing.

## Check the model

The canvas checks the diagram as you draw and lists **model messages** for ISO/SAE 21434
completeness, for example *Cross-boundary sender is not authenticated: Diagnostic request can
generate spoofing threats*. The **Validation** count in the command bar shows how many are open.

## Generate threats

Switch from **Design** to **Analyze** and the versioned, deterministic rule pack
**tara-automotive-dfd 1.1.0** proposes STRIDE threats for every element and flow. The same
diagram always gives the same threats.

![The Analyze view: the generated threat Spoofed Keyless Entry Module messages to Central gateway, with the interaction it threatens highlighted on the diagram, why it was generated, a credible attack method, a recommended treatment and its rule-pack provenance](images/canvas-threat.jpg)

Each generated threat shows:

- the interaction it threatens, highlighted on the diagram;
- **why it was generated**, a **credible attack method** and a **recommended treatment**;
- its STRIDE category, a priority and its rule-pack provenance.

You choose which item and asset a threat goes into, then **Add to TARA analysis** one at a time or
**Add all new**. Reading progress (read, unread, *Mark read and next*) is kept on your device; it
does not count as assessment or approval. When a newer rule pack would phrase a threat
differently, the canvas offers **Update to v…**, and duplicate imports can be consolidated
without losing your decisions.

## See risk on the diagram

![Recording: the Risk overlay tints elements and flows by threat severity, the Coverage overlay shows that every element carries at least one threat, and an attack route is traced from the telematics unit through the central gateway to the braking ECU](images/canvas-overlays.gif)

- **Overlays** (in **Layers**): *Risk* tints elements and flows by the severity of their threats,
  filtered by STRIDE category or narrowed to unacceptable or unmitigated threats; *Coverage*
  shows which elements carry no threat yet.
- **Attack-route tracing**: select a target, such as the braking ECU, and choose *Trace attack
  route here*. The canvas numbers each hop from the entry point along the modelled flows. It is
  derived from the diagram and is clearly marked as not an authored attack path.

![A traced attack route: 1 Telematics unit, entry point; 2 Central gateway, via Diagnostic request; 3 Braking ECU, via Forwarded diagnostic request; 2 hops from the telematics unit](images/canvas-route.jpg)

## Draft assets

**Draft assets…** opens a checklist with one row per element that has no asset yet, and names
where each draft comes from: a platform pack, the built-in threat library, or a generic template.
Nothing is added until you confirm your selection.

## Find your way around

- **Search or jump** (⌘F) to any element, flow or zone.
- **Outline** lists every element, flow and group.
- **Layers** shows or hides elements, flows, trust boundaries, groups, labels and warnings, and
  holds the overlays and the minimap.
- **Saved views** keep the framing, layers, overlay and its filters, collapsed groups and the
  selection, for a review or a report.
- **Back and forward** step through where you have been on the canvas.
- **Focus mode** hides the app chrome and gives the canvas the whole window.

## Edit with confidence

- **Undo and redo** for every change on the canvas.
- **Multiple selection**, including marquee selection, then **align** and **distribute**.
- **Groups** for related elements, and **position locks** so a tidy layout stays tidy.
- **Copy, duplicate and paste**, with a preview of what a paste will add.
- **Removal impact**: before you remove something, the canvas shows what depends on it.
- **Arrange automatically** lays the diagram out for you.

## Keyboard

The canvas works without a pointer. Tab into it, then the arrow keys move between elements and
flows, Enter selects, and Alt+arrow moves the focused element (hold Shift for a larger step). Tab
to a stencil in the Add panel and press Enter to place it at the centre of the view. To connect
two elements, press Shift+F10 on one and choose **Connect to**, or use **Data flow**.

## Export

**Export SVG** and **Export PNG** save the diagram as you see it, for a report or a review.

## Lenses

The canvas is built as one model with five lenses: **System**, **Assets & Harm**, **Threats**,
**Attack Paths** and **Risk Treatment**. **System**, described on this page, is the lens available
today. The other four are shown in the lens bar but are not available yet; until they are, assets,
damage scenarios, attack paths and treatment are worked on in **Analysis**, where the threats the
canvas adds appear straight away.

See [Architecture](architecture.md#from-a-diagram-to-threats) for how the rule pack fits in, and
the design record in [`docs/superpowers/specs`](superpowers/specs/2026-08-26-unified-tara-canvas-design.md)
for the full plan.
