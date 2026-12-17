# UI designs (13 Dec 2026)

Target layouts for the analyst screens. Same shell as the District and Data screens on main (PRs #5, #6):
a full-page map with floating panels. Numbers in the images are examples only; nothing is hard-coded,
and a value without a source shows "veri aranıyor". There is no investor role: the analyst works on the
investor's behalf. No existing button or function is removed.

| Screen | Image |
|---|---|
| 3 Importance (Önemler) | [3_onem.png](3_onem.png) |
| 4 Suitability (Uygunluk) | [4_uygunluk.png](4_uygunluk.png) |
| 5 Plan, tab 1: inputs | [5a_plan_girdiler.png](5a_plan_girdiler.png) |
| 5 Plan, tab 2: recommendations and plan | [5b_plan_oneriler.png](5b_plan_oneriler.png) |
| 6 Reason card (Gerekçe kartı) | [6_gerekce.png](6_gerekce.png) |
| 7 Trust › Tests (Testler) | [7_testler.png](7_testler.png) |
| 8 Trust › Scenarios (Senaryolar) | [8_senaryolar.png](8_senaryolar.png) |
| 9 Trust › Backtest (Geçmiş testi) | [9_gecmis.png](9_gecmis.png) |
| 10 Approval (Onay) | [10_onay.png](10_onay.png) |

Base map in the images: © OpenStreetMap contributors.

## Data shown on screen (17 Dec)
How the socio-economic and land/rent data appear once loaded (ONB-05, ONB-06). Figures come from `pipeline/ses_2023.csv`,
`pipeline/load_ses.py` and `pipeline/land_prices.csv`; the electric-car figure is left empty until it is loaded.

| | Image |
|---|---|
| Socio-economic score per district (Data screen) | [veri/ses.png](veri/ses.png) |
| Ankara-wide car figures (Data screen) | [veri/arac.png](veri/arac.png) |
| Rent / land in the money panel (Reason card) | [veri/kira.png](veri/kira.png) |

## v2: six-step flow (17 Dec)
Menu: İlçe · Veri · Yer seç · Gerekçe kartı · Güven · Onay. Önemler + Uygunluk + Plan become **Yer seç**;
Testler + Senaryolar + Geçmiş testi become one **Güven** screen. Values in the images are examples. The
"operator view" texts come from public sources (cited in the image); they are not interviews.
These replace 3_onem, 4_uygunluk, 5a/5b_plan, 6_gerekce, 7_testler, 8_senaryolar and 9_gecmis above.

| Screen | Image |
|---|---|
| Yer seç | [v2/yer_sec.png](v2/yer_sec.png) |
| Gerekçe kartı | [v2/gerekce.png](v2/gerekce.png) |
| Güven | [v2/guven.png](v2/guven.png) |
