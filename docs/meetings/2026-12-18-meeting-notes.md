# Advisor meeting – 18 December 2026

**Type:** Advisor meeting  
**Date / time:** Friday 18 December 2026, 13:00–13:30  
**Place:** room C019  
**Attendees:**  

> TODO (Ezgi): attendees (advisor + team first names)

**Notes by:**  

> TODO (Ezgi): who took the notes

**Related:** –  

## Agenda

_Planned agenda, roadmap_

- Report sections 5 and 9
- Core scenario runs end to end

## Progress presented

_Compiled from the weekly progress records (weekly reports, merged PRs, closed issues); the team presented this progress at the meeting._

- GitHub milestones and issues opened for every task, following the advisor's repository rules (12 Dec); README "Current status" section and week 3 report ([#35](https://github.com/ogithup/evolve-sarjkarar/issues/35)).
- Map-first UI ([#4](https://github.com/ogithup/evolve-sarjkarar/issues/4), [#5](https://github.com/ogithup/evolve-sarjkarar/issues/5), [#6](https://github.com/ogithup/evolve-sarjkarar/issues/6), 12 Dec): full-page map on İlçe and Veri, street / satellite / plain base maps, criteria grouped by topic with colours, measure and area drawing, DC/AC clusters, station card v2, money panel.
- Backend ([#50](https://github.com/ogithup/evolve-sarjkarar/issues/50), [#51](https://github.com/ogithup/evolve-sarjkarar/issues/51), 12 Dec): `/advise` suggestions by area and radius, ignored stations in the competition score, snap to a site polygon with hard rules, MILP compared with greedy, Pareto sweep, assumption and survey endpoints, property-based tests.
- Real data loaded ([#54](https://github.com/ogithup/evolve-sarjkarar/issues/54)–[#63](https://github.com/ogithup/evolve-sarjkarar/issues/63), [#69](https://github.com/ogithup/evolve-sarjkarar/issues/69), 17 Dec): EPDK list with AC/DC sockets, full Open Charge Map export, OSM car park / mall / fuel / vacant-land polygons, 30 m slope mask (Copernicus GLO-30), TÜİK socio-economic score per district with SEGE-2022 backup, rent and land prices from municipal tender notices, Şeffaf Ankara neighbourhoods, raw-download snapshot.
- New screen flow İlçe · Veri · Yer seç · Gerekçe kartı · Güven · Onay ([#78](https://github.com/ogithup/evolve-sarjkarar/issues/78), [#79](https://github.com/ogithup/evolve-sarjkarar/issues/79), 17 Dec): importance, suitability and plan merged into one Yer seç screen; new reason card; one Güven screen.
- UI work ([#80](https://github.com/ogithup/evolve-sarjkarar/issues/80)–[#97](https://github.com/ogithup/evolve-sarjkarar/issues/97), 17 Dec): criterion colours from the API, end-to-end browser test, three-column approval screen, accessibility and phone pass, Güven screen v3, flow bug fixes, Yer seç level sliders with live suggestions.
- Check against the Netcad feedback: 12 of the 22 ONB requirements met, 7 partly, 3 missing (about 70 %).

## Discussion

> TODO (Ezgi): advisor's comments and discussion points (not in any record)

## Decisions

> TODO (Ezgi): decisions taken at the meeting (not in any record)

## Action items

_Issues open on 18 Dec_

| # | Action | Owner | Due | Issue |
|---|---|---|---|---|
| 1 | Inspect at least 2 stations on site and collect the EV owner survey | Team | 16 Dec | [#7](https://github.com/ogithup/evolve-sarjkarar/issues/7) |
| 2 | Load station prices and observations from the field | Halilhan | 16 Dec | [#13](https://github.com/ogithup/evolve-sarjkarar/issues/13) |
| 3 | Collect meeting notes under docs/meetings | Ezgi | 16 Dec | [#27](https://github.com/ogithup/evolve-sarjkarar/issues/27) |
| 4 | Final merge, README and v0.1-rc tag | Oğuz | 18 Dec | [#30](https://github.com/ogithup/evolve-sarjkarar/issues/30) |
| 5 | Final data snapshot and clean install test | Halilhan | 18 Dec | [#32](https://github.com/ogithup/evolve-sarjkarar/issues/32) |
| 6 | Income by district (TÜİK SES 2023 + SEGE-2022), source PDF in docs | Halilhan | 18 Dec | [#65](https://github.com/ogithup/evolve-sarjkarar/issues/65) |
| 7 | Car and electric-car figures for Ankara (TÜİK) | Halilhan | 18 Dec | [#66](https://github.com/ogithup/evolve-sarjkarar/issues/66) |
| 8 | Rent per m² with Çankaya notices | Halilhan | 18 Dec | [#67](https://github.com/ogithup/evolve-sarjkarar/issues/67) |
| 9 | Freedom-of-information requests (district cars, neighbourhood income, Çankaya land values) | Halilhan | 15 Jan | [#68](https://github.com/ogithup/evolve-sarjkarar/issues/68) |

## Next meeting

Friday 25 December 2026, 13:00
