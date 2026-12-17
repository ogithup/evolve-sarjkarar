import zipfile

import pytest
from pipeline import raw_snapshot as R


def test_snapshot_lists_every_file_and_is_not_overwritten(tmp_path):
    raw = tmp_path / "raw"
    (raw / "epdk").mkdir(parents=True)
    (raw / "epdk" / "a.json").write_text("[]", encoding="utf-8")
    out = tmp_path / "snapshots" / "raw_2026-12-18.zip"
    assert [r[:2] for r in R.write(raw, out)] == [("epdk/a.json", 2)]
    with zipfile.ZipFile(out) as z:
        assert z.namelist() == ["SOURCES.csv", "raw/epdk/a.json"] and b"epdk/a.json,2," in z.read("SOURCES.csv")
    with pytest.raises(SystemExit):
        R.write(raw, out)
