"""A batch gives each script its own review, and writes back only what was saved."""
import json

import pytest

from diagnostics import diagnostic
from script_batch import check_batch, save_batch

OWN = diagnostic("Una pieza quedó aprobada por otra.", "Un guion sin leer se grabaría.", "Revisá tools/script_batch.py.")


def is_id(value):
    return value.startswith("2026")


def write(tmp_path, pieces):
    path = tmp_path / "lote.json"
    path.write_text(json.dumps(pieces), encoding="utf-8")
    return str(path)


@pytest.mark.parametrize("pieces, reason", [
    ([], "lista"), ({"script": "a.json"}, "lista"), (["a.json"], "Pieza 1"), ([{"review": "a.json"}], "Pieza 1"),
    ([{"script": "a.json", "aprobado": "sí"}], "Pieza 1"), ([{"script": "a.json", "id": "otro"}], "id"),
    ([{"script": "a.json", "review": "r.json"}, {"script": "b.json", "review": "./r.json"}], "repiten «review»"),
    ([{"script": "a.json"}, {"script": "./a.json"}], "repiten «script»"),
    ([{"script": "a.json", "id": "20261"}, {"script": "b.json", "id": "20261"}], "repiten «id»"),
])
def test_a_wrong_batch_saves_nothing(tmp_path, pieces, reason):
    saved = []
    with pytest.raises(ValueError, match=reason):
        save_batch(write(tmp_path, pieces), lambda *sent, **options: saved.append(sent), is_id)
    assert saved == [], OWN


def test_a_piece_that_fails_does_not_stop_the_others_and_keeps_no_id(tmp_path, capsys):
    decisions = {"a.json": "candidate", "c.json": "blocked", "d.json": None}

    def save(path, script_id, review_path, check_only, on_id, reserved_ids):
        name = path.rsplit("/", 1)[-1]
        if name == "b.json":
            raise SystemExit("Falta el cierre")
        on_id(script_id or f"2026-{name[0]}")
        return {"id": script_id or f"2026-{name[0]}", "decision": decisions[name]}

    path = write(tmp_path, [{"script": f"{name}.json"} for name in "abcd"])
    assert save_batch(path, save, is_id) is False, OWN
    with open(path, encoding="utf-8") as batch:
        assert [piece.get("id") for piece in json.load(batch)] == ["2026-a", None, "2026-c", "2026-d"], OWN
    summary = capsys.readouterr().out.split("Aprobados para grabar")[1]
    approved, rest = summary.split("Guardados como borrador")
    assert "a.json" in approved and "(1)" in approved, OWN
    drafts, out = rest.split("Sin guardar")
    assert "(2)" in drafts and "c.json" in drafts and "d.json" in drafts, OWN
    assert "b.json · Falta el cierre" in out, OWN


def test_a_batch_cut_after_the_script_was_sent_repeats_on_the_same_id(tmp_path):
    received = []

    def save(path, script_id, review_path, check_only, on_id, reserved_ids):
        on_id(script_id or f"2026-{len(received)}")
        received.append(script_id or f"2026-{len(received)}")
        if len(received) == 2:
            raise KeyboardInterrupt
        return {"id": received[-1], "decision": "candidate"}

    path = write(tmp_path, [{"script": "a.json"}, {"script": "b.json"}])
    with pytest.raises(KeyboardInterrupt):
        save_batch(path, save, is_id)
    assert save_batch(path, save, is_id) is True, OWN
    assert received == ["2026-0", "2026-1", "2026-0", "2026-1"], diagnostic(
        f"Se guardaron {received}.", "Repetir un lote cortado dejaría guiones duplicados.", "Revisá keep_id en tools/script_batch.py.")


def test_a_check_reports_each_piece_and_writes_nothing(tmp_path):
    def save(path, script_id, review_path, check_only):
        assert check_only, OWN
        if path.endswith("b.json"):
            raise ValueError("No es un JSON")
        return {"errors": [], "fingerprint": path[-6:]}

    path = write(tmp_path, [{"script": "a.json"}, {"script": "b.json"}])
    before = open(path, encoding="utf-8").read()
    report = check_batch(path, save, is_id)
    assert report["observed"] == ["b.json"] and report["pieces"][1]["errors"] == ["No es un JSON"], OWN
    assert open(path, encoding="utf-8").read() == before, OWN
