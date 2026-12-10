# RapidMed diagram sources

The sources of the diagrams in the RapidMed milestone documents ([Milestone 1](../milestone-1/), [Milestone 2](../milestone-2/), [Milestone 3](../milestone-3/), [Milestone 4](../milestone-4/)). Each diagram is one PlantUML file. Rendered figures are not kept here; they are in the PDFs.

| File | Draws | Used in |
|---|---|---|
| `c4_level1_context.puml` | System context diagram (C4 Level 1) | Milestone 1, Section 3; updated for Milestone 2 |
| `utility_tree.puml` | Utility tree of the quality attribute scenarios | Milestone 1, Section 7 |
| `architecture_style.puml` | The chosen style: a modular monolith with ports and adapters | Milestone 2, Section 2.2, Figure 1 |
| `c4_level2_container.puml` | Container diagram (C4 Level 2) | Milestone 2, Section 3.1, Figure 2 |
| `c4_level3_component.puml` | Component diagram of the dispatch and routing engine (C4 Level 3) | Milestone 2, Section 3.2, Figure 3 |
| `dynamic_1_routing_outage.puml` | Dynamic view 1: Google Routes fails at peak load | Milestone 2, Section 3.3, Figure 4 |
| `dynamic_2_last_bed.puml` | Dynamic view 2: two crews, one bed | Milestone 2, Section 3.3, Figure 5 |
| `dynamic_3_break_glass.puml` | Dynamic view 3: break-glass access | Milestone 2, Section 3.3, Figure 6 |
| `dynamic_4_override_delivery.puml` | Dynamic view 4: override delivery | Milestone 2, Section 3.3, Figure 7 |
| `c4_deployment.puml` | Deployment diagram for the demonstration environment | Milestone 2, Section 3.4, Figure 8 |
| `data_view.puml` | Data view: the tables in each module's schema | Milestone 2, Section 3.5, Figure 9 |
| `interface_map.puml` | Interface map: I1 to I8, and which of them carry patient data | Milestone 2, Section 4, Figure 10 |
| `risk_map.puml` | Risk map: the risks of Table 16 by likelihood and impact | Milestone 2, Section 7.1, Figure 11 |
| `m3_prototype.puml` | The prototype as it runs: clients, Caddy, the engine, PostgreSQL and the stand-ins (C4 container diagram) | Milestone 3, Section 1.1, Figure 1 |
| `m3_case_vitals.puml` | One case, part 1: sign-in, vital signs with no signal, the hospital's incoming list (US-01, US-02, US-07) | Milestone 3, Section 1.2, Figure 2 |
| `m3_case_bed_summary.puml` | One case, part 2: the three best hospitals, one bed held, break-glass history (US-03, US-05, US-04) | Milestone 3, Section 1.2, Figure 3 |
| `m3_breaker.puml` | The routing adapter's circuit breaker and its fallback (state machine) | Milestone 3, Section 1.3, Figure 6 |
| `m3_qas2_outage.puml` | QAS-2 fault injection as measured: the breaker opens, rankings stay answered, live again after recovery (timing diagram) | Milestone 3, Section 2.3, Figure 7 |
| `m3_code_map.puml` | Code map: where each component of the SAD lives in the engine, and the imports between them | Milestone 3, Section 3.1, Figure 8 |
| `m4_utility_tree.puml` | Utility tree of the final architecture, ranked, coloured by the Milestone 3 evidence (mind map) | Milestone 4, Section 1.1, Figure 1 |
| `m4_risk_themes.puml` | Risk themes: decisions, sensitivity and trade-off points, themes and the ASRs they threaten | Milestone 4, Section 1.4, Figure 2 |
| `m4_evolution.puml` | Evolution scenario: the patient history service runs as its own service (C4 container diagram) | Milestone 4, Section 2.2, Figure 3 |

## Rendering

You need Java and the PlantUML jar (https://plantuml.com/download). Most diagrams also need Graphviz (`dot`); the sequence diagrams (the four dynamic views and the two Milestone 3 case diagrams), the timing diagram and the mind map do not.

```sh
java -jar plantuml.jar -tpng c4_deployment.puml   # one diagram, as a PNG next to the file
java -jar plantuml.jar -tsvg *.puml               # every diagram, as SVG
```

The C4 diagrams use the C4-PlantUML library that ships with PlantUML (`!include <C4/...>`), so nothing else needs downloading. The files were checked with PlantUML 1.2026.10, which ships C4-PlantUML 2.14.0, and Graphviz 2.43. Other versions can place the boxes a little differently.

## Notes for editing

- Every file follows the context diagram's conventions: Liberation Sans, the C4 colours, and a written-out legend in the bottom-left corner. Dark blue (`#1F4E79`) marks the element, arrows or steps that carry the point of each diagram, as in the PDF figures.
- The style, component, deployment and interface diagrams run left to right, like the context diagram (`LAYOUT_LEFT_RIGHT()`). In that layout the C4 direction macros turn a quarter turn: `Rel` and `Rel_D` point right, and `_L` and `_R` keep two elements in one column.
- C4 has no notation for tables, so the data view is a PlantUML entity diagram.
- Figures 4 and 5 of Milestone 3 are screenshots of the running apps, not diagrams, so they have no file here. `pnpm check:offline-vitals` takes them again, into `e2e/screenshots/` (which git ignores); the PDF shows cropped copies of `app-offline.png` and `portal-after-reconnect.png`.
- The risk map's cells are written out by hand. When a rating changes in the risk register (Table 16), move the risk to its new cell. A cell's colour follows the document's severity rule: high when both ratings are at least medium and one is high, low when both are at most medium and one is low, and medium otherwise.

## History

The context diagram was updated for Milestone 2 (Section 1.3, Table 3, the "Portal updates" row). Firebase Cloud Messaging now only sends wake-ups with no patient data to the paramedic app, and the portal gets live updates from RapidMed over Server-Sent Events. The Milestone 1 PDF shows the earlier version, which is in this file's history.

The figures in the Milestone 2 PDF were drawn by a script, `figs.js`, which Section 3 of that document mentions. These PlantUML files replace it. They show the same elements and relationships in the C4-PlantUML style, so their layout differs from the PDF.
