"""Rendered pieces are reused only when complete, and the folder does not grow forever."""
import os

import pytest

import render_cache


@pytest.fixture(autouse=True)
def folder(tmp_path, monkeypatch):
    monkeypatch.setenv(render_cache.VARIABLE, str(tmp_path / "cache"))
    return tmp_path / "cache"


def test_an_interrupted_write_leaves_no_entry(folder):
    def write(target):
        target.write_bytes(b"half")
        raise RuntimeError("cut")

    path = render_cache.path("layer", render_cache.key("a"), ".png")
    with pytest.raises(RuntimeError):
        render_cache.publish(path, write)
    assert not path.exists() and not list(folder.glob("*")), (
        "ERROR: quedó un archivo a medias. POR QUÉ: el próximo render lo usaría. CÓMO: revisá publish en render_cache.py.")
    render_cache.publish(path, lambda target: target.write_bytes(b"done"))
    assert render_cache.read(path) == b"done", (
        "ERROR: no se lee lo que se guardó. POR QUÉ: el render usaría otra cosa. "
        "CÓMO: revisá publish y read en tools/render_cache.py.")


def test_pruning_drops_the_least_recently_used(folder):
    paths = [render_cache.path("layer", str(number), ".bin") for number in range(4)]
    for age, path in enumerate(paths):
        render_cache.publish(path, lambda target: target.write_bytes(bytes(100)))
        os.utime(path, (1000 + age, 1000 + age))
    assert render_cache.read(paths[0]) and render_cache.read(paths[1] / "missing") is None, (
        "ERROR: una entrada que está no se lee, o una que falta no devuelve None. POR QUÉ: el render no sabría si tiene que dibujarla. "
        "CÓMO: revisá read en tools/render_cache.py.")
    render_cache.prune(limit=250)
    assert [path.exists() for path in paths] == [True, False, False, True], (
        "ERROR: la caché borró lo que se acaba de usar. POR QUÉ: el próximo render tardaría más. "
        "CÓMO: revisá prune en tools/render_cache.py.")
