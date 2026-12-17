# WCAG 2.2 AA checklist (LN-16, LN-18–20)

| # | Criterion | Where | Status |
|---|---|---|---|
| 1.1.1 | Text alternatives | map has `aria-label`; legend is text; icons have labels | done |
| 1.3.1 | Info and relationships | form fields have `<label for>`; tables have headers | done |
| 1.4.1 | Use of colour | masks and stations also named in the legend; scores also shown as numbers | done |
| 1.4.3 | Contrast ≥ 4.5:1 | axe: no contrast finding on any screen; button green darkened to #1E7563 | done |
| 1.4.10 | Reflow (320 px) | no page scroll sideways at 390 and 320 px; wide data tables scroll inside their card | done |
| 2.1.1 | Keyboard | all buttons/links native; cell picked by typing its number (e.g. AK-05); Tab pass over the six analyst screens | done |
| 2.4.3 | Focus order | header nav → panel → map | done |
| 2.4.7 | Focus visible | browser default outline kept | done |
| 2.5.7 | Dragging movements | **every slider has a number box next to it**; measuring also by clicks | done |
| 2.5.8 | Target size ≥ 24 px | buttons, checkboxes and summaries ≥ 24 px; station markers on the map may overlap (position is essential) | done |
| 3.1.1 | Language of page | `<html lang="tr">` | done |
| 3.3.1 | Error identification | API errors shown as text (ErrorBox) | done |
| 3.3.2 | Labels or instructions | KVKK boxes explained next to each box | done |
| 4.1.2 | Name, role, value | native inputs; bars use `role="meter"` with aria values | done |
| — | Screen reader, by ear (NVDA) | landmarks, headings and names checked with axe only | to check |
| — | SUS ≥ 70 user test | GP2 user study | GP2 |

Last pass 17 Dec 2026 (#34): axe-core (WCAG 2.0–2.2 A/AA and best practice) on every screen and role at 1440, 390 and 320 px; the only findings left are overlapping map markers. Screenshots: `docs/img/`.
