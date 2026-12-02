# v0 Scenario – EVolve / ŞarjKarar

## 📍 Current week: 4 December

| Meeting | v0 goal | Status |
|---|---|---|
| 27 Nov | Scenario agreed, repository created | ✅ |
| 4 Dec | Tech stack chosen, project skeleton runs | 🟡 This week (no runnable code yet) |
| 11 Dec | Data / API access ready | ⬜ |
| 18 Dec | Core scenario runs end to end with sample data | ⬜ |
| 25 Dec | Core decision component integrated | ⬜ |
| 1 Jan | v0 code frozen, README complete | ⬜ |
| 8 Jan | v0 demo to advisor | ⬜ |
| 15 Jan | v0 demo at presentation, tagged `v0.1` | ⬜ |

Weekly report: [Week 2 – 4 December](weekly/2026-12-04_week02.md)

### Checklist (27 November) – closed
- [x] GitHub repository created
- [x] README added
- [ ] Advisor added to the repository → carried over
- [ ] v0 scenario agreed by the team → carried over
- [ ] Report skeleton (section owners) uploaded to Teams → carried over

### This week's checklist (4 December)
- [ ] Tech stack chosen and documented in the repo
- [ ] Project skeleton runs
- [ ] Advisor added to the repository (from 27 Nov)
- [ ] Requirements document updated (users, data layers, data access, electricity fallback)
- [ ] Real data obtained (target for the 4 Dec advisor meeting)
- [ ] GitHub and Drive links shared with the advisor
- [ ] Netcad demo scheduled

---

## Target scenario (runs at the end of v0)
1. The user selects the Çankaya district.
2. The system loads open data (EPDK charging stations, OSM roads/transformers, population).
3. Criterion weights are computed from the expert's 21 pairwise comparisons (AHP).
4. The district is divided into 100 m grid cells and each cell is scored.
5. 10 sites at least 1 km apart are recommended.
6. A "Why here?" justification card is shown for each site.

**Owners:** Data & GIS: Ezgi · Decision core: Oğuz · Application: Halilhan

**Not in v0 (moved to GP2):** l
