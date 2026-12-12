"""config/defaults.yaml criteria_meta must describe exactly the 7 criteria, in order."""
from sarjkarar.core.params import CRITERIA
from sarjkarar.settings import config

FIELDS = {"name", "topic", "color", "description", "state", "unit", "direction", "scored", "proxy", "formula",
          "source", "literature", "status"}


def test_meta_matches_criteria():
    cfg = config()
    assert tuple(cfg["criteria"]) == CRITERIA
    assert set(cfg["criteria_meta"]) == set(CRITERIA)
    for k, m in cfg["criteria_meta"].items():
        assert FIELDS <= set(m), k
        assert m["status"] in ("onayli", "varsayim", "dogrulanmadi", "veri_yok")
        assert m["direction"] == "higher_better"
        assert m["topic"] in ("people", "access", "demand", "infra", "rivals", "money")
        assert m["color"].startswith("#") and len(m["color"]) == 7
        assert m["state"] in ("aktif", "veri aranıyor")
    assert [k for k, m in cfg["criteria_meta"].items() if m["proxy"]] == ["trafik", "elektrik", "arsa"]
    assert sorted(cfg["approx"]) == sorted(k for k, m in cfg["criteria_meta"].items() if m["proxy"])


def test_finance_defaults_invent_nothing():
    f = config()["finance"]
    assert all(v is None for k, v in f.items() if k != "years")
