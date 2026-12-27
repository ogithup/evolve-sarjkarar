# Desk research: charging prices and EV-owner questions (issue #7)

> This is desk research from published sources (operator websites, EPDK statistics, news and third-party surveys). It is not our station visit and not our EV-owner survey; the team closed #7 with this desk research, and those were not done.

**Sources read on:** 28 December 2026. Every link below was opened on that day and the quote is copied from the page (Turkish quotes kept as written, with a short English gloss where needed).
**Prices:** TRY per kWh. "Incl." means VAT (KDV, 20 %) included. VAT-excluded = VAT-included ÷ 1.20.
**Not used:** nothing here is loaded into the app. `pipeline/load_field.py` labels every row "saha ziyareti (EVolve)", so web prices must not go into `data/raw/field/*.csv` or `pipeline/field_template.csv`, and desk answers are not written to `POST /survey` (#13 stays open).
**Limits of this document:** the price research file dated 27 Dec that the task referred to was not available when this was written, so every price below was re-read from the pages themselves. The AC price list in #120 (AC tariff 8.25 ₺/kWh without VAT, which is 9.90 ₺ with VAT) was not re-checked against that file.

---

## A. Operator AC/DC prices (Ankara, Dec 2026)

These are operator list prices, **not per station**: sources do not say that Ankara differs, and ZES says its prices may vary by location. They are not the "station + date + photo" measurement that #7 asked for.

Rule for the value in the table: the newest dated source wins; an operator's own page wins over a third-party page of the same date. Older or different values stay visible in the notes.

| Operator | AC incl. | AC excl. | DC incl. | DC excl. | VAT stated by source? | Sources |
|---|---|---|---|---|---|---|
| ZES | 10.99 | 9.16 | 12.99 (standard); 16.49 (high power, HPC) | 10.83; 13.74 | not stated, assumed incl. | [A1], [A4], [A5]; previously 9.99 / 12.99 / 16.49 in [A2], [A7] |
| Eşarj | 9.90 | 8.25 | 13.50 (standard) | 11.25 | **incl.** (official page: "Tüm fiyatlara KDV dahildir."), but its own page shows no numbers | [A3], [A4], [A12], [A5] |
| Trugo | 9.95 | 8.29 | 14.98 (some sites 12.00) | 12.48 | not stated, assumed incl. | [A4], [A5], [A7]; no official page reachable |
| Voltrun | 9.90 | 8.25 | 12.90 | 10.75 | **incl.** ([A6]: "Yukarıdaki fiyatlara KDV dahildir.") | [A6], [A4], [A5], [A7]; tariff valid from 14 Jan 2026 |
| Petrol Ofisi e-POwer | 8.99 | 7.49 | 11.99 | 9.99 | not stated, assumed incl. | [A8] (official), [A4]; previously 8.49 / 10.99 in [A7] |
| Astor Şarj | 8.99 | 7.49 | 10.90 | 9.08 | not stated, assumed incl. | [A5] (conflicts with [A4] and [A7], see below); no official page reachable |
| Ovolt | 9.99 | 8.33 | 10.49 – 14.49 (range) | 8.74 – 12.08 | not stated, assumed incl. | [A9] (official), [A5] |
| Sharz.net | no published source found | | no published source found | | | now part of Ovolt, see [A10] |

**Conflicts, kept visible**
- **ZES AC:** 10.99 in the official page, [A4] (4 Oct 2026) and [A5] (2 Dec 2026); 9.99 in [A2] (6 Jan 2026) and [A7] (17 Apr 2026). I took 10.99: newer and on the operator's own page. DC 12.99 is the same in all of them; 16.49 applies to high-power (HPC) sockets ([A2]).
- **Petrol Ofisi:** the official page says 8.99 / 11.99, as does [A4] (Oct 2026); [A7] (Apr 2026) says 8.49 / 10.99. I took the official page.
- **Astor Şarj:** 9.49 / 12.49 ([A7], Apr 2026), 9.89 / 13.99 ([A4], 4 Oct 2026), 8.99 / 10.90 ([A5], 2 Dec 2026). I took the newest dated one, but this is the least certain row (the operator site refused automated access, single dated source for the newest value).
- **Eşarj DC:** 13.50 is the standard price in [A4], [A7] and [A12]; [A5] shows a range 9.90 – 14.90 because some stations are cheaper. [A12] reports that some DC stations start at 9.90 from July 2026.
- **Voltrun:** [A11] (9 Dec 2026) gives only a range, AC 9 – 11 and DC 12 – 15, consistent with the single prices.

**Medians** (six operators with one price: ZES, Eşarj, Trugo, Voltrun, Petrol Ofisi, Astor; Ovolt is left out because its DC price is a range)
- AC: **9.90 incl. (8.25 excl.)**.
- DC: **12.95 incl. (10.79 excl.)**; the middle two are 12.90 and 12.99. With Ovolt's range midpoint (12.49) the median would be 12.90.
- The AC value matches the AC tariff 8.25 ₺/kWh (= 9.90 ÷ 1.20) used in the #120 price list.

### Sources for section A

| Id | Source | Published | Quote |
|---|---|---|---|
| A1 | [ZES pricing page](https://zes.net/tr/fiyatlandirma) | no date on page ("© ZES 2026") | "AC 10,99₺ / kWh"; "DC-1 DC-2 12,99₺ / kWh - 16,49₺ / kWh"; prices "lokasyon bazlı değişebilir" (may vary by location) |
| A2 | [DonanımHaber, ZES price rise](https://www.donanimhaber.com/zes-ten-elektrikli-arac-sarj-tarifelerine-zam--200539) | 6 Jan 2026 | "ZES AC soket: 9,99 TL/kWh"; "ZES DC soket: 12,99 TL/kWh"; "ZES HPC soket: 16,49 TL/kWh" |
| A3 | [Eşarj tariffs](https://www.esarj.com/tarifeler), [Eşarj pricing](https://www.esarj.com/fiyatlandirma) | no date on page | "Tüm fiyatlara KDV dahildir." Price fields show "-" (no number); "Güncel fiyatlara Eşarj mobil uygulaması üzerinden ulaşılabilir." |
| A4 | [Karekod, charging prices October 2026](https://www.karekod.org/blog/?p=18126) | 4 Oct 2026 | "Voltrun \| 9,90 TL/kWh \| 12,90 TL/kWh"; "Petrol Ofisi e-POwer \| 8,99 TL/kWh \| 11,99 TL/kWh"; "Astor Şarj \| 9,89 TL/kWh \| 13,99 TL/kWh"; "ZES AC şarj fiyatı 10,99 TL/kWh’dir."; "AC şarj 9,95 TL/kWh, standart DC hızlı şarj 14,98 TL/kWh" (Trugo); "standart DC hızlı şarj fiyatı ise 13,50 TL/kWh’dir" (Eşarj). No VAT statement. |
| A5 | [Araclo, 26-operator comparison](https://www.araclo.com/elektrikli-arac-sarj-tarifeleri) | updated 2 Dec 2026 | ZES "10,99TL/kWh"; Eşarj "9,90 - 14,90TL/kWh" (DC); Trugo "12,00 - 14,98TL/kWh" (DC); Astor "8,99TL/kWh" and "10,90TL/kWh"; Ovolt "9,99TL/kWh" and "10,49 - 14,49TL/kWh". No VAT statement. |
| A6 | [Araclo, Voltrun page](https://www.araclo.com/elektrikli-arac-sarj-tarifeleri/voltrun) | updated 2 Dec 2026 (tariff valid from 14 Jan 2026) | "AC \| AC Yavaş \| 9.90 TL/kWh"; "DC \| DC Hızlı \| 12.90 TL/kWh"; "Yukarıdaki fiyatlara KDV dahildir." |
| A7 | [Türkiye Gazetesi, "tek tarife dönemi"](https://www.turkiyegazetesi.com.tr/t-otomobil/sarj-istasyonlarinda-tek-tarife-donemi-iste-markalarin-sarj-fiyatlari-1784701) | 17 Apr 2026 | "AC Tip 2 Soketler 8.49 TL/KWh" (Petrol Ofisi); "AC şarjda kWh başına ücret 9,99 TL, DC hızlı şarjda ise kWh ücreti 12,99 TL" (ZES); "AC 9,49 TL/kWh" (Astor); "AC şarj fiyatı 9,90 TL, DC yani hızlı şarj fiyatı ise 13,50 TL." (Eşarj) |
| A8 | [Petrol Ofisi e-POwer](https://www.petrolofisi.com.tr/urun-ve-hizmetler/e-power) | no date on page ("© Copyright 2026") | "AC Tip 2 Soketler \| 8.99 TL/KWh"; "DC Tip CCS Soketler \| 11.99 TL/KWh". VAT not stated next to the prices. |
| A9 | [Ovolt tariffs](https://ovolt.com.tr/tarifeler) | no date on page | "(TL/kWh)9,99" under AC; "(TL/kWh)10,49 - 14,49" under DC. No VAT statement. |
| A10 | [Sharz.net home page](https://www.sharz.net/) | no date | "Sharz.net artık Ovolt çatısı altında" (Sharz.net is now under Ovolt). No tariff on the page. |
| A11 | [Para Dergisi, "Şarjcılar kampanya yarışına girdi"](https://www.paradergi.com.tr/sektorler/2026/12/09/sarjcilar-kampanya-yarisina-girdi) | 9 Dec 2026 | "AC şarj fiyatları genel olarak 9-11 TL/kWh, DC hızlı şarj fiyatları ise 12-15 TL/kWh" (Voltrun); Lumicle "AC şarj 9,99 TL/kWh, DC hızlı şarj ise 13,49 TL/kWh". No tariff for the other operators. |
| A12 | [DonanımHaber, Eşarj AC price for DC](https://www.donanimhaber.com/esarj-ac-sarj-fiyatina-dc-sarj-imkani-sunmaya-basladi--207635) | 3 Jul 2026 | "AC şarj ücretini 9,90 TL/kWh, DC hızlı şarj ücretini ise 13,50 TL/kWh" |

**Price of a station, not a list:** none of these pages is a measurement at a station. #7 asked for station name, date, AC and DC price and a photo; nothing in this section replaces that.

---

## B. The five survey questions from published sources

For every question: a short answer, the sources, and what our own survey must still measure.

### B1. Where do EV owners charge most? (home / work / public AC / public DC)

**Answer:** no published source found that splits home / work / public AC / public DC for Turkish owners. One 480-driver survey reports that the share "mainly charging at home" and the share "using fast-charging stations" are both 22.5 %; the page does not say what the other answers were. The EPDK numbers below are about the public network only, not about where owners charge.

| Source | Method, sample | Date | Quote |
|---|---|---|---|
| [Yeni Bakış, İSTAR Araştırma](https://www.yenibakishaber.com/elektrikli-arac-kullanicilarinin-yuzde-811i-memnun) | structured questionnaire, 480 EV drivers; the page warns the sample is concentrated in big cities and certain models | 26 Aug 2026 | "Elektrikli aracını ağırlıklı olarak evde şarj edenlerin oranı yüzde 22,5 olurken, hızlı şarj istasyonlarını kullananların oranı da yüzde 22,5" |
| [EPDK monthly statistics, Oct 2026](https://www.epdk.gov.tr/Detay/DownloadDocument?id=NlO0s9IUgwE=) (PDF, listed on the [EPDK statistics page](https://www.epdk.gov.tr/Detay/Icerik/3-0-222/enerji-donusumusarj-hizmeti-piyasasi--istatistik)) | administrative data from operators, commercial public sockets only | publication date not shown; October 2026 data | share of electricity: AC 18.99 %, DC 81.01 % (table "Ekim 2026 Şarj Hizmeti Verileri", "Pay Oranı") |

**What our own survey must still measure:** share of charging at home / work / public AC / public DC per owner, and whether the owner has a private socket.

### B2. How important are price, speed, closeness to a main road, a nearby market or mall, a free socket (1–5)?

**Answer:** no published source found with a 1–5 rating of these station criteria for Turkish EV owners. Nothing here may be read as such a rating. Related, but different:
- In the İSTAR survey the improvement drivers want most is "şarj istasyonu sayısı ve yaygınlığı" (22 %); that is about the number of stations, not about choosing between stations.
- The arabam.com survey is about buying an EV (see B4), not about station criteria.

| Source | Method, sample | Date | Quote |
|---|---|---|---|
| [Yeni Bakış, İSTAR Araştırma](https://www.yenibakishaber.com/elektrikli-arac-kullanicilarinin-yuzde-811i-memnun) | as in B1 | 26 Aug 2026 | "yüzde 22 ile şarj istasyonu sayısı ve yaygınlığı" (most wanted improvement) |
| [Netcad interview, 2 Dec 2026](../meetings/2026-12-02-netcad-interview.md) | our own interview note (not published research) | 2 Dec 2026 | AC stations and price per kWh are missing from our data; recommendations must say which charger type to install |

**What our own survey must still measure:** the 1–5 importance of price, speed, closeness to a main road, nearby market / mall, and a free socket.

### B3. How long do you wait or stay while charging?

**Answer:** EPDK gives the **charging duration per session**, not waiting time. In May 2026 an AC session lasted 178.95 minutes on average and a DC session 37.5 minutes. In October 2026 the EPDK table gives 2.78 h per AC session and 0.60 h per DC session (about 167 and 36 minutes). Queue time is not published.

| Source | Method, sample | Date | Quote |
|---|---|---|---|
| [DonanımHaber on EPDK May 2026 statistics](https://www.donanimhaber.com/epdk-acikladi-dc-sarj-37-dakika-ac-sarj-yaklasik-3-saat-suruyor--207040) | EPDK operator data, May 2026 | 19 Jun 2026 | "AC şarjda bir seans ortalama 178,95 dakika (yaklaşık 3 saat) sürerken"; "DC hızlı şarjda bu süre ortalama 37,5 dakika" |
| [EPDK monthly statistics, Oct 2026](https://www.epdk.gov.tr/Detay/DownloadDocument?id=NlO0s9IUgwE=) | EPDK operator data, October 2026 | publication date not shown | "Şarj Başına Süre (saat/şarj adet)": 2,78 (AC), 0,60 (DC) |
| [DonanımHaber on EPDK Sep 2026](https://www.donanimhaber.com/elektrikli-arac-sayisi-491-bini-asti-tuketimde-trugo-lider--211766) | EPDK data, September 2026 | 17 Oct 2026 | average session time "1.13 h" (all sessions, AC and DC together) |

Other EPDK figures from the October 2026 PDF, for context (the PDF's text layer drops Turkish letters; labels restored here): per session 20.40 kWh (AC) and 29.33 kWh (DC); sessions AC 787,144 and DC 2,335,173; sockets AC 28,075 and DC 21,628 (total 49,703). Dividing sessions by sockets and 31 days gives about **0.90 sessions per AC socket per day and 3.5 per DC socket per day**. That division is my own calculation from EPDK numbers, using the end-of-month socket count; I checked the table reading by recomputing kWh per session (MWh ÷ sessions gives 20.40 and 29.33, equal to the printed values).

**What our own survey must still measure:** how long drivers actually wait or stay, and whether they queue.

### B4. What is the most common problem?

**Answer:** in the İSTAR survey (480 drivers) the most named problem is "no problem" (24.8 %), then long charging time (22.1 %), too few stations (18.8 %), range anxiety (16.5 %) and battery life (14.2 %). The US study below counts broken equipment but is not about Turkey.

| Source | Method, sample | Date | Quote |
|---|---|---|---|
| [Yeni Bakış, İSTAR Araştırma](https://www.yenibakishaber.com/elektrikli-arac-kullanicilarinin-yuzde-811i-memnun) | as in B1 | 26 Aug 2026 | "uzun şarj süresi" 22,1 %; "Şarj istasyonu yetersizliğini sorun olarak görenlerin oranı yüzde 18,8"; "menzil kaygısı yaşayanların oranı yüzde 16,5"; "herhangi bir sorun yaşamadığını söyledi" 24,8 % |
| [Memurlar.net on an arabam.com survey](https://www.memurlar.net/haber/1165351/tuketici-elektrikli-araclara-mesafeli-iste-elektrikli-araca-gecisteki-engeller.html) | arabam.com, 2,344 respondents; the question is "Şu an araç alacak olsanız…", so these are prospective buyers, **not EV owners** | 22 Apr 2026 | battery life and charging infrastructure "her iki gerekçe de yaklaşık yüzde 27 seviyesinde" |
| [Ipsos #NEV2025](https://www.ipsos.com/tr-tr/nev2025-elektrikli-araclar-tuketicinin-nabzi) | social listening of 735 thousand digital posts in 2025; not a survey | 5 Jun 2026 | "şarj istasyonlarının coğrafi dağılımı" is named as a barrier; the page gives no share for it |
| [DonanımHaber on ChargerHelp / The Verge](https://www.donanimhaber.com/sarj-istasyonlari-isletmecilerin-belirttiginden-daha-sorunlu--180425) | **US data, 2024**: about 20,000 chargers over 4 years | 7 Aug 2024 | real working rate "%73,7"; failures: "kırık kablolar ve konektörler, bozuk ekranlar, çalışmayan ödeme sistemleri" |

**What our own survey must still measure:** the problems drivers met at the stations they use in Ankara (broken socket, queue, payment or app, price).

### B5. Where in Ankara are stations most missing?

**Answer:** no published source found that asks Ankara EV users where stations are missing. Statistics (not user opinion): a DonanımHaber table based on EPDK and TÜİK lists Ankara with 2,172 stations, 70,738 EVs and 3.07 stations per 100 EVs; Ankara is in its list of the ten lowest ratios. The page notes the ratio counts stations, not sockets. It has no district-level data.

| Source | Method, sample | Date | Quote |
|---|---|---|---|
| [DonanımHaber, stations by city](https://www.donanimhaber.com/sehirlere-gore-elektrikli-arac-sarj-istasyonu-sayisi--196743) | EPDK station counts with TÜİK car counts | 1 Dec 2026 | "Ankara: 2.172 istasyon"; "Ankara: 3,07" in the "en kötü 10 il" list; "istasyonlar baz alınmıştır, istasyonlardaki soket sayısı değil" |

A district-by-district count from our own EPDK station list is not included in this document; it would be our own count, not user opinion.

**What our own survey must still measure:** which districts or places Ankara drivers find missing a station.

---

## C. Coverage of issue #7

| Issue #7 item | Covered by this desk research? | Not done (#7 closed by team decision) |
|---|---|---|
| Inspect ≥2 fast-charging stations on site (AC/DC, kW, socket, TRY/kWh, photo, date) | Partly: operator list prices only, not per station, no photo | On-site visit of 2 stations |
| Results in one table in Halilhan's format (`pipeline/field_template.csv`) | No: desk prices must not go into the field table | Fill after the visit |
| Count EV owner survey answers | No: published third-party surveys only, our survey has 0 counted answers here | Share and count our own survey |
| Reach at least one more expert | No: the Netcad interview (2 Dec) was before this issue (12 Dec), which asks for one *more* | One more expert (e.g. Astor contact); ask 22 kW AC installation cost, panel + cable cost, yearly maintenance |
| Acceptance: measurements + photos in team Drive; Halilhan loads via #13 | No | After the visit |

---

## D. Sources searched but not used

| Source | Why not used |
|---|---|
| [NTV, "Elektrikli araç AC ve DC şarj fiyatları"](https://www.ntv.com.tr/yazarlar/murat-sahin/elektrikli-arac-ac-ve-dc-sarj-fiyatlari-hangi-istasyon-ne-kadar-ucret-aliyor,Q4Cq6hM1vkaHrzHQlY4aiw), 23 May 2025 | prices from 2025 (for example ZES AC 8.99, Petrol Ofisi AC 7.5), too old |
| Trugo official tariff page | `trugo.com.tr/tarifeler` answered 404 and the site answered 429 (too many requests); no official Trugo price read |
| Voltrun official site | tariff page 404, home page 429 / 403; only third-party pages read |
| Astor Şarj official site | timeouts and 403; only third-party pages read |
| Eşarj official pages | open, but the price fields show "-" (loaded by the app), so no number read there |
| Para Dergisi, 3 Jun 2026 | not found in search; only the 9 Dec 2026 article was read |
| Sharz.net price | a search-result summary quoted a Sharz.net price, but the page opened under that address shows no Sharz.net tariff and the site now redirects to Ovolt, so the figure is not used |
| TEHAD, arabam.com home page | TEHAD domain did not resolve; arabam.com home page has no survey |
| DergiPark articles on charging-station site selection | search results (not opened) are location-choice studies with multi-criteria methods, not EV-owner questionnaires |
| [Hürriyet Daily News, 31 Aug 2026](https://www.hurriyetdailynews.com/electric-vehicle-growth-outpaces-charging-infrastructure-in-turkiye-226254) and EPDK-based news pieces of Jan, Mar, Aug 2026 | opened; national totals only, no survey, no station-choice criteria |

**Searched, not found:** a Turkish EV-owner survey with the home / work / public split; a 1–5 rating of station criteria; an Ankara-specific answer to where stations are missing; a published installation or grid-connection cost for a 22 kW AC site (asked of the extra expert in section C).
