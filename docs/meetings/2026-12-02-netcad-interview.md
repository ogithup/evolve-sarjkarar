# Netcad interview – 2 December 2026 (summary)

**Type:** Interview  
**Date:** Wednesday 2 December 2026  
**Format:** 45-minute online interview with a local-government projects manager at Netcad (GIS software vendor), with a walkthrough of demo v10. Reached through Netcad Akademi, which also recommended its wiki page on GIS project design and site selection.  
**Team:** Oğuz Aladağ (the recording and full transcript are kept outside the repository).

## Key feedback
1. **Foreign literature does not transfer as-is.** Assumptions from foreign studies are not automatically valid in Turkey. Get our own field input: visit charging stations (AC vs DC, kW, price per kWh) and ask EV owner communities what matters to them.
2. **Population alone is misleading.** Add socio-demographic data (income, car ownership by neighbourhood) and cost data (land or rent, electricity price). AC stations are missing from our data.
3. **The end user is the investor.** The map must be larger and readable: satellite and road base maps, OSM buildings, clustering, a separate colour per layer.
4. **Recommendations must be pinpoint and near the chosen area**, explain why, and say which charger type (AC/DC) to install. Slope ≤ 15 % as a hard rule; a one-click link to the TKGM parcel.
5. Follow-up with the whole team once the map is improved.

## What we did with it
The feedback became 22 requirements, ONB-01 … ONB-22 (groups: Turkey / field, missing data, map, recommendation), each with an owner. They drive Sprint 1 (7–18 Dec); see [docs/sprint/README.md](../sprint/README.md) and the issues labelled [ONB](https://github.com/ogithup/evolve-sarjkarar/issues?q=label%3AONB).
