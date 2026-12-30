"""#128 field reports: what counts as a report and the one-line sentence the analyst reads."""
from sarjkarar.services.fieldreports import kind, sentence

LABELS = {"dolu": "Yer dolu / inşaat", "girilemiyor": "Girilemiyor", "pano_yok": "Pano yok",
          "engelli_park_yok": "Engelli park yok", "diger": "Diğer"}
YES = {"site_ok": True, "open_24_7": True, "accessible_parking": True, "panel_near": True}


def test_all_yes_without_note_is_not_a_report():
    assert kind(YES, [], None) == "ok" and kind(YES, [], "  ") == "ok"
    assert sentence(YES, [], None, LABELS) == "Sorun yok."


def test_bilmiyorum_alone_is_not_a_report():
    assert kind({**YES, "accessible_parking": None}, [], None) == "ok"


def test_any_no_a_chip_or_a_note_is_a_report():
    assert kind({**YES, "panel_near": False}, [], None) == "problem"
    assert kind(YES, ["girilemiyor"], None) == "problem"
    assert kind(YES, [], "kapı kilitli") == "problem"
    assert kind({**YES, "site_ok": False}, [], None) == "unsuitable"


def test_sentence_of_the_issue_example():
    a = {**YES, "accessible_parking": None, "panel_near": False}
    assert sentence(a, ["pano_yok"], "Otoparkta pano yok; en yakın trafo karşı caddede.", LABELS) == "Elektrik panosu yakın değil."


def test_chips_are_named_once_and_in_order():
    assert sentence(YES, ["girilemiyor", "pano_yok"], None, LABELS) == "Girilemiyor. Pano yok."
    assert sentence({**YES, "accessible_parking": False}, ["engelli_park_yok", "diger"], None, LABELS) == "Engelli park yeri yok. Başka bir sorun var."
    assert sentence({**YES, "open_24_7": False}, [], None, LABELS) == "7/24 açık değil."


def test_note_only():
    assert sentence(YES, [], "girişte bariyer var", LABELS) == "Not bırakıldı."


def test_unsuitable_names_the_reason_and_the_excluded_cell():
    out = sentence({**YES, "site_ok": False}, ["dolu"], None, LABELS)
    assert out == "Yer uygun değil: yer dolu / inşaat. Bu kare artık elenen alan; plan “veri değişti” olarak işaretlendi."
    assert sentence({**YES, "site_ok": False, "panel_near": False}, [], None, LABELS).startswith("Yer uygun değil. Elektrik panosu yakın değil. Bu kare")
