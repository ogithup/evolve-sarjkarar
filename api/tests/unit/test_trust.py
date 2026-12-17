"""#73: robustness of the Yer seç suggestions and the summary sentences."""
import numpy as np

from sarjkarar.core import trust as T


def test_jitter_weights_stays_in_span_and_sums_to_one():
    rng = np.random.default_rng(1)
    w = np.full(7, 1 / 7)
    for _ in range(50):
        j = T.jitter_weights(w, 0.4, rng)
        assert abs(j.sum() - 1) < 1e-12 and (j > 0).all()
        assert j.max() / j.min() <= 1.4 / 0.6 + 1e-9


def test_noisy_crit_is_clipped():
    rng = np.random.default_rng(2)
    c = np.array([[0.0, 0.5, 1.0]] * 7, np.float32)
    n = T.noisy_crit(c, 0.5, rng)
    assert n.dtype == np.float32 and n.min() >= 0 and n.max() <= 1 and (n[:, 0] == 0).all()


def test_kept():
    base = np.array([[0, 0], [1, 1]], float)
    assert T.kept(base, np.array([[0.1, 0]]), 0.15).tolist() == [True, False]
    assert T.kept(base, np.zeros((0, 2)), 0.15).tolist() == [False, False]
    assert T.kept(np.zeros((0, 2)), base, 0.15).tolist() == []


def test_labels_and_counts():
    assert [T.label(v, 0.85, 0.6) for v in (0.9, 0.85, 0.7, 0.59)] == ["guvenilir", "guvenilir", "orta", "tartismali"]
    r = T.robustness({"weights_40": [10, 7, 2], "data_error": [10, 7, 4], "cell_size": [0, 0, 0]},
                     {"weights_40": 10, "data_error": 10, "cell_size": 0}, 0.85, 0.6)
    assert r["tests"] == ["weights_40", "data_error"]          # a test with no runs is left out
    assert [s["rate"] for s in r["sites"]] == [1.0, 0.7, 0.3]
    assert r["counts"] == {"guvenilir": 1, "orta": 1, "tartismali": 1}
    assert r["sites"][2]["by_test"] == {"weights_40": 0.2, "data_error": 0.4}
    assert T.robustness({}, {}, 0.85, 0.6)["sites"] == []


def test_summary_only_from_numbers():
    rob = T.robustness({"weights_40": [10, 9, 2, 10]}, {"weights_40": 10}, 0.85, 0.6)
    scen = {"sites": [{"rank": 1, "a": True, "b": True}, {"rank": 2, "a": True, "b": False}]}
    bt = {"later": 48, "hits": 4, "random_mean": 6.16, "better_than_random": False}
    op = [{"rank": 1, "grid": None}, {"rank": 2, "grid": None}]
    s = T.summary(rob, scen, bt, op, [(3, 400)], 500)
    assert s[0] == "Öneri 1 ve 4 her denemede çıkıyor."
    assert s[1] == "Öneri 2 denemelerin çoğunda çıkıyor (güvenilir)."
    assert s[2].startswith("Öneri 3 tartışmalı")
    assert s[3] == "Öneri 2 iki senaryodan birinde düşüyor."
    assert s[4] == "Öneri 3: 500 m içinde rakip DC var (en yakını 400 m)."
    assert s[5] == "Hiçbir öneride trafo kapasitesi bilinmiyor."
    assert "iyi değil" in s[6]
    s = T.summary(None, {"sites": [{"rank": 1, "a": True, "b": True}]}, {**bt, "better_than_random": True},
                  [{"grid": True}])
    assert s == ["Bütün öneriler iki senaryoda da kalıyor.", "Geçmiş testinde model rastgele seçimden iyi."]
    assert "sonuç vermiyor" in T.summary(None, None, {"later": 0}, None)[0]
    assert T.summary(None, None, None, None) == []
    assert T._join([1, 2, 4]) == "Öneri 1, 2 ve 4"


def test_scenario_is_the_fourth_robustness_test():
    hits = {"weights_40": [10, 5], "data_error": [10, 5], "cell_size": [2, 1], "scenario": [11, 0]}
    runs = {"weights_40": 10, "data_error": 10, "cell_size": 2, "scenario": 11}
    r = T.robustness(hits, runs, 0.85, 0.6)
    assert r["tests"] == ["weights_40", "data_error", "cell_size", "scenario"]
    assert r["thresholds"] == {"good": 0.85, "mid": 0.6}
    assert r["sites"][1]["by_test"]["scenario"] == 0.0
    assert r["sites"][1]["by_test_label"] == {"weights_40": "tartismali", "data_error": "tartismali",
                                              "cell_size": "tartismali", "scenario": "tartismali"}
    assert r["sites"][0]["by_test_label"]["scenario"] == "guvenilir"


def test_blend_goes_from_a_to_b():
    ws = T.blend([1, 0], [0, 1], 11)
    assert len(ws) == 11 and ws[0].tolist() == [1, 0] and ws[-1].tolist() == [0, 1]
    assert ws[5].tolist() == [0.5, 0.5]


def test_short_names_are_unique():
    xy = [(0, 0), (-1, 1), (0, -1), (-2, 2), (3, 0)]
    names = ["Ayrancı Mah.", "Ayrancı Mah.", "Güvenevler Mah.", "Ayrancı Mah.", ""]
    assert T.short_names(names, xy) == ["Ayrancı", "Ayrancı (KB)", "Güvenevler", "Ayrancı (KB 2)", "Öneri 5"]
    assert T.short_names(["A", "A", "A"], [(0, 0), (1, 0), (0, -1)]) == ["A", "A (D)", "A (G)"]
