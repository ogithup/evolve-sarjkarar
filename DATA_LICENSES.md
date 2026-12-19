# Data sources and licences

The single source of these lines is [`config/licences.yaml`](config/licences.yaml). The web map shows
them in its corner, and every export (GeoJSON, CSV, GPKG, PDF/HTML report) carries them.

| Source | Licence | Attribution shown | Link | Data date |
|---|---|---|---|---|
| OpenStreetMap | ODbL 1.0 | © OpenStreetMap katkıcıları | https://www.openstreetmap.org/copyright | 2026-11-27 |
| EPDK şarj istasyonu listesi | kamuya açık kayıt (açık lisans belirtilmemiş) | Kaynak: EPDK | https://www.epdk.gov.tr/ | 2026-12-16 |
| WorldPop 2023, 100 m (R2025A) | CC BY 4.0 | WorldPop (www.worldpop.org) | https://hub.worldpop.org/geodata/summary?id=75773 | 2023 |
| Open Charge Map | CC BY 4.0 (kullanıcı katkısı; üçüncü taraf kayıtlar kendi lisansında) | Open Charge Map katkıcıları | https://openchargemap.org/ | 2026-04-08 |
| Copernicus DEM GLO-30 | Copernicus DEM lisansı (ücretsiz, atıflı) | © DLR e.V. 2010–2014 ve © Airbus Defence and Space GmbH 2014–2018, Copernicus programı kapsamında AB ve ESA | https://dataspace.copernicus.eu/ | 2021 |
| Şeffaf Ankara mahalle sınırları | CC BY 4.0 (sitenin lisans metni, sürüm 1.0) | Ankara Büyükşehir Belediyesi, Şeffaf Ankara | https://seffaf.ankara.bel.tr/ | 2022-07-01 |
| KGM 2025 Trafik Hacim Haritaları | kamuya açık PDF | KGM 2025 Trafik Hacim Haritası; sayısallaştırma: EVolve | https://www.kgm.gov.tr/ | 2025 |
| HGM il ve ilçe alanları | kamuya açık liste | HGM | https://www.harita.gov.tr/ | 2026 |
| Saha ziyareti (EVolve) | ekip ölçümü | Saha ziyareti: EVolve | https://github.com/ogithup/evolve-sarjkarar | veri aranıyor |
| TÜİK sosyoekonomik skor (ilçe) | resmî istatistik, kaynak gösterilerek | Kaynak: TÜİK | https://veriportali.tuik.gov.tr/tr/press/57942 | 2023 |
| TÜİK otomobil ve elektrikli otomobil sayısı (il) | resmî istatistik, kaynak gösterilerek | Kaynak: TÜİK, Motorlu Kara Taşıt İstatistikleri | https://biruni.tuik.gov.tr/medas/?kn=89&locale=tr | 2026-11 |
| SEGE-2022 ilçe gelişmişlik endeksi (yedek) | kamuya açık rapor (açık lisans belirtilmemiş) | Kaynak: T.C. Sanayi ve Teknoloji Bakanlığı, SEGE-2022 | https://www.geka.gov.tr/uploads/news_v/sege-2022.pdf | 2022 |
| Belediye ihale ilanları (kira ve arsa, tahmini bedel) | kamuya açık resmî ilan | Ankara Büyükşehir Belediyesi ve Çankaya Belediyesi ihale ilanları (Resmî Gazete, ilan.gov.tr); il ölçeği: BETAM–sahibindex, TCMB | https://www.resmigazete.gov.tr/ilanlar | 2026-12-05 |
| OpenFreeMap altlık | ODbL (OSM verisi) | OpenFreeMap © OpenMapTiles © OpenStreetMap | https://openfreemap.org/ | canlı altlık |
| Esri World Imagery | Esri kullanım koşulları (eğitim, ticari olmayan) | Esri, Maxar, Earthstar Geographics | https://www.esri.com/ | canlı altlık |

## What is in this repository and what is not
- **Not in the repository:** `reference/` (demo v10 with the embedded `ANK_DATA`) and `data/`
  (database dumps, raw downloads, frozen plan grids). Both are in `.gitignore`. OSM-derived data is
  under ODbL 1.0; publishing it would require the share-alike terms to be met for the whole database.
- **Seed:** `make seed` decodes `ANK_DATA` from your local copy of the demo and loads it with
  `source_run.source = 'demo_v10_seed'`. Each row keeps the id of that run, so its licence and
  attribution can always be traced.
- **Test fixtures** (`api/tests/fixtures/*.json`) are small derived grids (criterion values per
  100 m / 250 m cell for one window) exported from the demo for parity tests. They are a produced work
  of the sources above and keep the same attribution: © OpenStreetMap contributors (ODbL 1.0), WorldPop
  (CC BY 4.0), EPDK, Open Charge Map contributors (CC BY 4.0), Copernicus DEM, KGM, Şeffaf Ankara.
- **Demo v9** (`demo/sarjkarar-canli-demo-ankara-v9.html`, committed earlier) embeds the same kind of
  data; it carries the attributions on its own map. Consider moving it out of the public repository.

## Notes per source
- **EPDK:** public register; no open licence is stated. Quota is about one call per day. Loaded by `pipeline.fetch_epdk`
  from the raw answer of the date in the table: 2,192 Ankara records, 1,849 sites after the 50 m rule, every socket with AC/DC,
  plug type and kW.
- **Open Charge Map:** user contributions CC BY 4.0; some records come from third-party providers with
  their own licence, so `DataProviderID` is stored per record. Loaded by `pipeline.fetch_ocm` from the full Türkiye export
  (2,098 POIs); 200 of them lie in Ankara. The date in the table is the newest Ankara record.
- **OpenStreetMap:** besides the seed layers, `pipeline.fetch_osm` loads car park, fuel, mall, vacant land and shop building
  outlines into `parking_site` from a regional extract. ODbL 1.0 applies to them as well.
- **Field visits:** prices and notes written down by the team at the station. No plates, faces or names are stored.
- **Municipal tender notices:** `pipeline/land_prices.csv` holds area and estimated price of each property with the link of the
  official notice. These are estimates before the tender, without VAT, not market prices. Notices of Ankara Büyükşehir Belediyesi
  and Çankaya Belediyesi, 24 Nov 2025 to 5 Dec 2026; of every notice used, all properties with a stated area are listed. Expired
  notices leave ilan.gov.tr, so some links lead to the newspaper that printed the official text (with its ILN number).
  Small kiosks cost far more per m² than large sites. Listing sites are not used.
- **Province scale for prices:** average asking rent of flats (BETAM–sahibindex report) and the housing price index of the central
  bank, TCMB (Ankara, November 2026: 269.6, 2023 = 100). Neither is the price of a place.
- **Land tax value (rayiç):** no open list exists; shown as "veri aranıyor" until Çankaya Belediyesi answers.
- **Şeffaf Ankara:** the licence text of the site (version 1.0) puts its data under CC BY 4.0, personal data excepted. The file is
  saved by hand with the site's download buttons. The site dates the layer 01.07.2022 and does not state the year of the
  population figures.
- **TÜİK:** official statistics, used with the source named. The socio-economic score (2023) exists for districts, the number of cars
  only for the province; neither is spread to neighbourhoods. The Excel table was saved by hand on 16 Dec 2026 and is kept with
  the raw files (`data/raw/tuik/`, not committed).
- **TÜİK cars:** `pipeline/cars_ankara.csv`, Ankara, November 2026, read on 17 Dec 2026. Cars by fuel type come from MEDAS, because
  the table of the data portal (`DF_MOTORLU_KARA_TASIT_YAKIT_CINSI_V4`) covers Türkiye only; the number of cars comes from the
  table by province (`DF_MOTORLU_KARA_TASIT_ILLER_V3`). Cars per 1,000 people (2025): https://cip.tuik.gov.tr/.
- **SEGE-2022:** development index of the 973 districts, published by the ministry in 2022. The 25 Ankara rows in
  `pipeline/sege_2022.csv` come from the annex of the report (copy of the development agency GEKA) and are a backup for the
  TÜİK score: level "ilçe", shown only.
- **Source scan of 10 Dec 2026:** which source was chosen for income, cars, rent and land, and which were left out:
  [`docs/data-sources/EVolve_Ankara_Sosyoekonomik_Arsa_Kaynaklari.pdf`](docs/data-sources/EVolve_Ankara_Sosyoekonomik_Arsa_Kaynaklari.pdf).
- **KGM and HGM:** public files without a stated licence; used with attribution.
- **Esri World Imagery** (satellite base map): Esri terms of use; for education, not for commercial use.
- **Copernicus DEM:** twelve GLO-30 tiles, read by `pipeline.build_slope`. © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH
  2014–2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
