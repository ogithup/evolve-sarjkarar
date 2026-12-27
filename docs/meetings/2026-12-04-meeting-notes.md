# Advisor meeting – 4 December 2026

**Type:** Advisor meeting  
**Date / time:** Friday 4 December 2026, 13:00–13:30  
**Place:** room C019  
**Attendees:**  

> TODO (Ezgi): attendees (advisor + team first names)

**Notes by:**  

> TODO (Ezgi): who took the notes

**Related:** [Week 2 report](../weekly/2026-12-04_week02.md)  

## Agenda

_Planned agenda, from the 27 Nov action items_

- Interview feedback from companies
- Real data
- Target user and roles
- Links and architecture PDF for the advisor

## Progress presented

_Compiled from the weekly progress records (weekly reports, merged PRs, closed issues); the team presented this progress at the meeting._

- Architecture document (Planned Structure) added to the repository; meeting notes and project links organised under `docs/` (30 Nov).
- Six organisations identified for outreach (Astor, Netcad, Başarsoft, METU Technopolis, Cyberpark, Hacettepe Technopolis) with an interview / question guide. Astor gave the right contact's e-mail; Netcad Akademi pointed us to its GIS site-selection wiki page and to a projects manager.
- 45-minute online interview with a local-government projects manager at Netcad on 2 Dec, with a demo walkthrough ([summary](2026-12-02-netcad-interview.md)). The feedback was turned into 22 requirements, ONB-01 … ONB-22.
- Review of the Netcad wiki page and its 44 linked pages: proposed PostGIS schema (`ilce` → `mahalle` → `grid_hucre` → `aday_yer`; `istasyon` → `soket`; `plan_secim`), store in EPSG:4326, compute in EPSG:5255.
- Demo v9 added to the repository (3 Dec).
- v0 localhost application pushed on 4 Dec: FastAPI + PostGIS + React/MapLibre with docker compose; AHP, scoring, greedy plan, plan record, reason card, export, scenarios, backtest, field endpoints, parity tests against the demo.

## Discussion

> TODO (Ezgi): advisor's comments and discussion points (not in any record)

## Decisions

> TODO (Ezgi): decisions taken at the meeting (not in any record)

## Action items

_Planned next steps from the week 2 report_

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 1 | Obtain real data (EPDK AC/DC stations, OSM layers, electricity data if possible) | Team | TODO | – |
| 2 | Follow up with Netcad and Astor and approach the other four organisations | Team | TODO | – |
| 3 | Update the requirements document (users, data layers and methods, data access, electricity fallback, chosen literature approach) | Team | TODO | – |
| 4 | Set up PostGIS from the proposed schema | Team | TODO | – |

> TODO (Ezgi): due dates of the planned next steps

## Next meeting

Friday 11 December 2026, 13:00
