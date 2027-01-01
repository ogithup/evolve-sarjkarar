"""Plan exports: GeoJSON (RFC 7946), CSV, GeoPackage, PDF (Jinja2 HTML -> Chromium). Attribution in every file."""
from __future__ import annotations

import csv
import io
import sqlite3
import struct
import tempfile
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from ..settings import attribution_line, config, licences

TEMPLATES = Path(__file__).resolve().parents[1] / "templates"


def assumptions_for(plan: dict) -> list[dict]:
    f = lambda x: f"{x:.2f}".replace(".", ",")
    rows = [("d_min (en az aralık)", f"{plan['d_min']:.1f}".replace(".", ",") + " km", "proje kararı"),
            ("eğim sınırı", "%15", "literatür"), ("KDE yarıçapı", "400 m", "literatür"),
            ("kapsama yarıçapı", "600 m", "demo varsayımı"), ("5 dk erişim", "≈ 800 m", "demo varsayımı"),
            ("k (istasyon sayısı)", str(plan["k"]), "kullanıcı"), ("α (denge)", f(plan["alpha"]), "kullanıcı"),
            ("kare boyutu", f"{plan['cell_m']} m", "kullanıcı"),
            ("çalışma penceresi", "6,4 × 5,2 km", "teklif: bir çalıştırma ≤ 50 km²"),
            ("nüfus", "400 m içindeki WorldPop 2023 nüfusu", "demo varsayımı"),
            ("POI ağırlığı", "AVM 5, süpermarket 2, diğer 1", "demo varsayımı"),
            ("ana yol", "OSM trunk, primary ve otoyol bağlantısı", "demo varsayımı"),
            ("trafik ≈", "yol türü: secondary 0,55 · primary 0,78 · trunk ve otoyol 1", "demo varsayımı"),
            ("trafo ≈", "OSM'deki trafoya uzaklık", "demo varsayımı"),
            ("rakip", "halka açık DC istasyon (EPDK); 50 m içindeki kayıtlar tek yer", "ekip kuralı"),
            ("arsa ≈", "POI ve nüfus yoğunluğu, otopark / akaryakıt yakınlığı", "demo varsayımı"),
            ("mahalle sınırı", "Şeffaf Ankara (ABB, 01.07.2022 katmanı) ya da OpenStreetMap", "demo varsayımı"),
            ("talep", "0,5 · nüfus + 0,3 · market + 0,2 · trafik", "demo varsayımı"),
            ("veri güveni", "0,35 + 0,4 · min(1, POI/25) + 0,25 · e^(−d/0,6)", "sezgisel"),
            ("EPDK kayıt sırası ≈", "istasyon no ≤ 8.500 ≈ 2023 sonu ve öncesi", "listeden tahmin; EPDK tarih yayımlamaz"),
            ("çevre unsurları", "KGM sayımı, durak / metro, enerji hattı, şerit sayısı ve EPDK'da olmayan şarj noktası "
                                "Trafik, Elektrik, Ana yola erişim ve Rakip değerinin içine girer (config criteria_inner); "
                                "arazi kullanımı yalnızca gösterim", "ekip varsayımı, ağırlıklar ayarlanabilir"),
            ("hesap CRS", "EPSG:5255 (TUREF / TM33); saklama EPSG:4326", "Netcad wiki kararı"),
            ("şarj tipi kuralı (ONB-19)", "ana yola ≤ 300 m ve trafik ≥ 0,6 → DC 120 kW, yoksa AC 22 kW", "ekip kuralı")]
    return [{"key": k, "value": v, "source": s, "tr_validated": False} for k, v, s in rows]


def geojson(plan: dict, picks: list[dict], assumptions: list[dict]) -> dict:
    crit = config()["criteria"]
    return {"type": "FeatureCollection", "name": "sarjkarar_plan",
            "plan": plan["code"], "alan": plan.get("district_name"), "kaynak": attribution_line(),
            "lisanslar": {k: v["licence"] for k, v in licences().items()},
            "veri_surumu": f"snap-{plan.get('snapshot_id') or 0:04d}", "veri_tarihi": plan.get("data_date"),
            "onemler": {c: round(w, 4) for c, w in zip(crit, plan["weights"])},
            "varsayimlar": [{"ayar": a["key"], "deger": a["value"], "kaynak": a["source"]} for a in assumptions],
            "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": p["lonlat"]},
                          "properties": {"sira": p["seq"], "kare": p.get("cell_name"), "mahalle": p.get("neighbourhood"),
                                         "puan": round(p["score"]), "yil": p["year"], "sarj": p.get("charger"),
                                         "guc_kW": p.get("kw"), "egim_uygun": p.get("slope_ok")}} for p in picks]}


def csv_text(plan: dict, picks: list[dict]) -> str:
    buf = io.StringIO()
    buf.write(f"# ŞarjKarar plan {plan['code']} · {attribution_line()}\n")
    w = csv.writer(buf)
    w.writerow(["sira", "lon", "lat", "mahalle", "puan", "yil", "sarj", "guc_kW", "egim_uygun"])
    for p in picks:
        w.writerow([p["seq"], p["lonlat"][0], p["lonlat"][1], p.get("neighbourhood", ""), round(p["score"]), p["year"],
                    p.get("charger", ""), p.get("kw", ""), p.get("slope_ok")])
    return buf.getvalue()


def _gpkg_point(lon: float, lat: float) -> bytes:
    hdr = b"GP" + bytes([0, 0b00000001]) + struct.pack("<i", 4326)   # little endian, no envelope
    return hdr + struct.pack("<BIdd", 1, 1, lon, lat)


def gpkg_bytes(plan: dict, picks: list[dict]) -> bytes:
    """Minimal OGC GeoPackage with one point layer (opens in QGIS / NetCAD)."""
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "plan.gpkg"
        c = sqlite3.connect(path)
        c.executescript("""
        PRAGMA application_id = 1196444487; PRAGMA user_version = 10300;
        CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
          organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
        CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '',
          last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE,
          srs_id INTEGER);
        CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
          srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name));
        CREATE TABLE plan_picks (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POINT, sira INTEGER, mahalle TEXT, puan REAL, yil INTEGER,
          sarj TEXT, guc_kw INTEGER, egim_uygun INTEGER, kaynak TEXT);
        """)
        c.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('WGS 84', 4326, 'EPSG', 4326, "
                  "'GEOGCS[\"WGS 84\",DATUM[\"WGS_1984\",SPHEROID[\"WGS 84\",6378137,298.257223563]],PRIMEM[\"Greenwich\",0],UNIT[\"degree\",0.0174532925199433]]', NULL)")
        c.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined cartesian', -1, 'NONE', -1, 'undefined', NULL)")
        c.execute("INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined geographic', 0, 'NONE', 0, 'undefined', NULL)")
        lons = [p["lonlat"][0] for p in picks] or [0]
        lats = [p["lonlat"][1] for p in picks] or [0]
        c.execute("INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id) "
                  "VALUES ('plan_picks','features','plan_picks',?,?,?,?,?,4326)",
                  (f"ŞarjKarar {plan['code']} · {attribution_line()}", min(lons), min(lats), max(lons), max(lats)))
        c.execute("INSERT INTO gpkg_geometry_columns VALUES ('plan_picks','geom','POINT',4326,0,0)")
        for p in picks:
            c.execute("INSERT INTO plan_picks (geom, sira, mahalle, puan, yil, sarj, guc_kw, egim_uygun, kaynak) VALUES (?,?,?,?,?,?,?,?,?)",
                      (_gpkg_point(*p["lonlat"]), p["seq"], p.get("neighbourhood"), p["score"], p["year"], p.get("charger"),
                       p.get("kw"), int(bool(p.get("slope_ok"))), attribution_line()))
        c.commit()
        c.close()
        return path.read_bytes()


def report_html(plan: dict, picks: list[dict], assumptions: list[dict], approvals: list[dict]) -> str:
    env = Environment(loader=FileSystemLoader(TEMPLATES), autoescape=select_autoescape())
    crit_names = ["Trafik ≈", "Nüfus", "Market / AVM", "Ana yola erişim", "Elektrik (trafo) ≈", "Rakip DC istasyon", "Arsa / otopark ≈"]
    return env.get_template("report.html").render(plan=plan, picks=picks, assumptions=assumptions, approvals=approvals,
                                                  weights=list(zip(crit_names, plan["weights"])),
                                                  licences=licences(), attribution=attribution_line())


def pdf_bytes(html: str) -> bytes | None:
    """HTML -> PDF. WeasyPrint first (in the API image); Chromium via Playwright if it is installed; else None."""
    try:
        from weasyprint import HTML
        return HTML(string=html).write_pdf()
    except Exception:   # noqa: BLE001  (not installed, or Pango missing)
        pass
    try:
        from playwright.sync_api import sync_playwright
    except Exception:   # noqa: BLE001
        return None
    import os
    exe = os.environ.get("CHROMIUM_PATH")
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=exe) if exe else pw.chromium.launch()
        pg = b.new_page()
        pg.set_content(html, wait_until="load")
        out = pg.pdf(format="A4", margin={"top": "18mm", "bottom": "18mm", "left": "16mm", "right": "16mm"}, print_background=True)
        b.close()
        return out
