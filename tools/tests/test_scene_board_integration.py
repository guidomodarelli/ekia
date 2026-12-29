"""The round trip of a video's scenes with a real Reloop: what `reloop.py` uploads, what is decided on the page and what
comes back to the draft that is exported. The server is a throwaway one, never the person's.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

import pytest

from diagnostics import diagnostic
from director.drafts import read_draft
import ff
from test_auto_edit_draft import planned  # noqa: F401
from test_director_composition import piece, scene, spoken  # noqa: F401
from test_reloop_integration import ReloopServer, TOOLS_DIR, wrangler_missing_reason
from test_scene_board import AFTER, NAMED, note

pytestmark = pytest.mark.skipif(bool(wrangler_missing_reason()), reason=wrangler_missing_reason() or "")
FIX = "Revisá tools/scene_board.py, scenes_cmd en tools/reloop.py y reloop/web/src/server/storage/scenes.ts."


@pytest.fixture(scope="module")
def server():
    workspace = tempfile.mkdtemp(prefix="reloop-integration-scenes-")
    running = ReloopServer(workspace)
    running.prepare()
    running.start()
    yield running
    running.stop()
    shutil.rmtree(workspace, ignore_errors=True)


@pytest.fixture
def kit(server, tmp_path, piece):  # noqa: F811
    """`run` calls `reloop.py` with the work folder of the draft registered, `api` calls Reloop like the page."""
    folder, project, write = piece
    home = tmp_path / "kit"
    home.mkdir()
    (home / "fonts").symlink_to(Path(TOOLS_DIR).parent / "fonts")
    (home / ".instalado").write_text(f"kit={folder}\n", encoding="utf-8")
    words = tmp_path / "said.words.json"
    words.write_text(json.dumps(spoken()), encoding="utf-8")

    def run(*arguments, fails=False):
        done = subprocess.run([sys.executable, os.path.join(TOOLS_DIR, "reloop.py"), *map(str, arguments)], capture_output=True,
                              text=True, encoding="utf-8", timeout=120,
                              env={**os.environ, "PYTHONIOENCODING": "utf-8", "EKIA_HOME": str(home),
                                   "PATH": ff.BIN + os.pathsep + os.environ["PATH"],
                                   "RELOOP_URL": f"http://127.0.0.1:{server.port}"})
        assert (done.returncode != 0) == fails, diagnostic("El comando no terminó como se esperaba.", done.stdout + done.stderr, FIX)
        return done.stdout + done.stderr if fails else json.loads(done.stdout.strip().splitlines()[-1])

    def api(method, path, body=None):
        status, answer = server.request(method, path, body)
        assert status == 200, diagnostic(f"{method} {path} respondió {status}.", answer, FIX)
        return answer

    def upload(video, draft, **options):
        return run("upload", video, "--title", "Cotizar un auto", "--transcript", words, "--scenes", draft, **options)

    return project, write, run, api, upload


def stale(board):
    return {view["link"]: view["preview"]["changed"] for view in board["views"] if view["preview"]["changed"]}


def keys(board):
    return {view["link"]: view["preview"]["key"] for view in board["views"]}


def undo(api, vid, board):
    api("POST", f"/api/history/scenes/{vid}/apply", {"request": uuid.uuid4().hex[:12], "expected": board["version"],
                                                    "source": {"revision": board["undo"]}})


def test_a_channel_changes_goes_back_and_reaches_the_draft_with_one_new_picture(server, kit):
    project, write, run, api, upload = kit
    path = write(scene(), note())
    sent = upload(project.work / "picture.mp4", path)
    vid, address = sent["vid"], f"/api/scenes/{sent['vid']}"
    assert (sent["scenes"], sent["previews"]) == (2, 2), diagnostic("No subieron las dos escenas.", sent, FIX)
    first = api("GET", address)
    original = server.fetch_bytes(f"{address}/previews/{keys(first)[NAMED]}")[2]
    assert original[:2] == b"\xff\xd8" and not stale(first), diagnostic("La vista previa no se puede ver.", stale(first), FIX)

    # another channel and back, twice: the same picture returns and nothing is drawn or copied again
    for _ in range(2):
        changed = api("PATCH", address, {"version": api("GET", address)["version"], "link": NAMED, "channel": "whatsapp"})
        assert stale(changed) == {NAMED: ["screen"]}, diagnostic("No quedó vieja solo la escena cambiada.", stale(changed), FIX)
        undo(api, vid, changed)
        back = api("GET", address)
        assert back["scenes"] == first["scenes"] and keys(back) == keys(first) and not stale(back), diagnostic(
            "Deshacer no recuperó la escena original.", back["views"], FIX)
        pulled = run("scenes", "pull", vid, path)
        assert (pulled["drawn"], pulled["before"]) == ([], None), diagnostic("Se repitió trabajo.", pulled, FIX)
    assert server.fetch_bytes(f"{address}/previews/{keys(first)[NAMED]}")[2] == original, diagnostic(
        "La imagen original no se conservó.", None, FIX)

    api("PATCH", address, {"version": api("GET", address)["version"], "link": NAMED, "channel": "whatsapp"})
    pulled = run("scenes", "pull", vid, path)
    assert pulled["drawn"] == [NAMED] and Path(pulled["before"]).is_file(), diagnostic("Se dibujó de más o de menos.", pulled, FIX)
    ready = read_draft(project.root, path).direction["scenes"]
    assert [one["screen"]["channel"] for one in ready] == ["whatsapp", "instagram"], diagnostic(
        "El borrador que se exporta no tiene lo decidido.", ready, FIX)


def test_a_new_voice_makes_old_only_what_it_moved(kit):
    project, write, run, api, upload = kit
    path = write(scene(), note())
    vid = upload(project.work / "picture.mp4", path)["vid"]
    before = api("GET", f"/api/scenes/{vid}")
    write(scene(), note(), words=spoken(gap=1))
    pulled = run("scenes", "pull", vid, path)
    after = api("GET", f"/api/scenes/{vid}")
    assert pulled["drawn"] == [AFTER], diagnostic("La voz nueva no se notó solo donde cambió.", pulled, FIX)
    assert keys(after)[NAMED] == keys(before)[NAMED] and keys(after)[AFTER] != keys(before)[AFTER], diagnostic(
        "La vista previa de la voz anterior pasa por la nueva.", keys(after), FIX)
    said_later = {view["link"]: view["otherVoice"] for view in after["views"]}
    assert said_later == {NAMED: False, AFTER: True}, diagnostic("No avisa que el video tiene otra voz.", said_later, FIX)


def test_a_proposal_waits_for_the_person(kit):
    project, write, run, api, upload = kit
    path = write(scene(), note())
    vid = upload(project.work / "picture.mp4", path)["vid"]
    before = api("GET", f"/api/scenes/{vid}")
    write(scene(component="message"), note())
    candidate = run("scenes", "propose", vid, path)["candidate"]
    assert api("GET", f"/api/scenes/{vid}") == before, diagnostic("La propuesta entró sola.", None, FIX)
    waiting = [one["id"] for one in api("GET", f"/api/history/scenes/{vid}")["candidates"]]
    assert waiting == [candidate], diagnostic("La propuesta no espera en Reloop.", waiting, FIX)


def test_a_draft_of_another_video_uploads_nothing(kit):
    project, write, _, api, upload = kit
    other = project.work / "otro.mp4"
    shutil.copyfile(project.work / "picture.mp4", other)
    with open(other, "ab") as video:
        video.write(b"\0\0\0\x08free")
    before = len(api("GET", "/api/videos"))
    said = upload(other, write(scene()), fails=True)
    assert "no salió de ese borrador" in said, diagnostic("No dijo por qué.", said, FIX)
    assert len(api("GET", "/api/videos")) == before, diagnostic("Quedó un video a medio subir.", None, FIX)
