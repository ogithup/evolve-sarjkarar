"""Field reports (#128): which field check is a report for the analyst, and its one-line Turkish sentence.
The sentence is built here only; the bell, the pop-up and the card on the Veri map show it as it comes."""
from __future__ import annotations

ANSWERS = ("site_ok", "open_24_7", "accessible_parking", "panel_near")
STATUSES = ("yeni", "goruldu", "cozuldu")
# field requests (#133): open ones wait for the field worker
REQUEST_OPEN = ("istendi", "acildi")
NEGATIVE = {"open_24_7": "7/24 açık değil", "accessible_parking": "Engelli park yeri yok",
            "panel_near": "Elektrik panosu yakın değil"}
# a chip that says the same as a "Hayır" answer is not repeated in the sentence
SAME_AS = {"pano_yok": "panel_near", "engelli_park_yok": "accessible_parking"}
SAID = {"diger": "Başka bir sorun var"}
UNSUITABLE = "Yer uygun değil"
EXCLUDED = "Bu kare artık elenen alan; plan “veri değişti” olarak işaretlendi."


def kind(answers: dict, issues: list[str], note: str | None) -> str:
    """'unsuitable' when "Yer boş ve ulaşılabilir" is Hayır, 'problem' for any other Hayır, a chip or a note, else 'ok'.
    Only 'unsuitable' and 'problem' are reports: they go to the bell and to the map."""
    if answers.get("site_ok") is False:
        return "unsuitable"
    if any(answers.get(k) is False for k in ANSWERS) or issues or (note or "").strip():
        return "problem"
    return "ok"


def _lower_first(x: str) -> str:
    return {"I": "ı", "İ": "i"}.get(x[0], x[0].lower()) + x[1:] if x else x


def sentence(answers: dict, issues: list[str], note: str | None, labels: dict[str, str]) -> str:
    """What the analyst reads, without the note: 'Elektrik panosu yakın değil.'"""
    chips = [SAID.get(k, labels.get(k, k)) for k in issues if answers.get(SAME_AS.get(k, "")) is not False]
    answered = [NEGATIVE[k] for k in ANSWERS[1:] if answers.get(k) is False]
    which = kind(answers, issues, note)
    if which == "unsuitable":
        head = UNSUITABLE + (": " + ", ".join(_lower_first(c) for c in chips) if chips else "")
        return ". ".join([head, *answered]) + ". " + EXCLUDED
    if which == "ok":
        return "Sorun yok."
    return ". ".join(answered + chips or ["Not bırakıldı"]) + "."
