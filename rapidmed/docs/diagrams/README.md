# RapidMed diagram sources

The sources of the diagrams in the RapidMed milestone documents ([Milestone 1](../milestone-1/), [Milestone 2](../milestone-2/)).

| File | Draws | Used in |
|---|---|---|
| `c4_level1_context.puml` | System context diagram (C4 Level 1) | Milestone 1, Section 3, updated for Milestone 2 |
| `utility_tree.puml` | Utility tree of the quality attribute scenarios | Milestone 1, Section 7 |
| `figs.js` | Figures 1 to 11 of the Milestone 2 Software Architecture Document | Milestone 2, Sections 2, 3, 4 and 7 |

Rendered figures are not kept here. They are in the PDFs.

## PlantUML diagrams

Render either file with PlantUML, for example `java -jar plantuml.jar -tpng c4_level1_context.puml`. The context diagram uses the C4-PlantUML library that ships with PlantUML (`!include <C4/C4_Context>`).

The context diagram was updated for Milestone 2 (Section 1.3, Table 3, the "Portal updates" row). Firebase Cloud Messaging now only sends wake-ups with no patient data to the paramedic app, and the portal gets live updates from RapidMed over Server-Sent Events. The Milestone 1 PDF shows the earlier version, which is in this file's history.

## Milestone 2 figures

`figs.js` draws the eleven figures of the Milestone 2 document (`../milestone-2/RapidMed_RapidMed.pdf`) as SVG and renders each one to PNG with Playwright. It needs Node.js 18 or later and Playwright with Chromium:

```sh
npm install playwright
npx playwright install chromium
node figs.js             # all eleven figures
node figs.js container   # one figure, by its name below
```

Each figure is written to `figs/<name>.svg` and `figs/<name>.png`. The PNG is rendered at twice the SVG's size.

| Figure | Name | Shows |
|---|---|---|
| 1 | `style` | The chosen style: a modular monolith with ports and adapters (Section 2.2) |
| 2 | `container` | Container view (Section 3.1) |
| 3 | `component` | Component view of the engine (Section 3.2) |
| 4 | `d1_routing` | Dynamic view 1: Google Routes fails at peak load (Section 3.3) |
| 5 | `d2_bed` | Dynamic view 2: two crews, one bed (Section 3.3) |
| 6 | `d3_breakglass` | Dynamic view 3: break-glass access (Section 3.3) |
| 7 | `d4_override` | Dynamic view 4: override delivery (Section 3.3) |
| 8 | `deployment` | Deployment view (Section 3.4) |
| 9 | `data` | Data view (Section 3.5) |
| 10 | `interfaces` | Interface map: the interfaces I1 to I8 and which of them carry patient data (Section 4) |
| 11 | `risks` | Risk map: the twelve risks of Table 16 placed by likelihood and impact (Section 7.1) |

The risk map's data, the ID, short label and two ratings of each risk, sits at the top of the `risks()` function. When a rating changes in the risk register (Table 16), change it there too. `sev()` applies the document's severity rule: a risk is high when both ratings are at least medium and one is high, low when both are at most medium and one is low, and medium otherwise.
