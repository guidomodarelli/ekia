"""«Claude atento» avisa en Windows con una notificación nativa (toast) cuando termina una tanda.

El borde propio del kit es `watcher.run_windows_toast`, la función que ejecuta PowerShell: los tests la reemplazan por una
que anota el XML del aviso, así nunca aparece un toast real en la pantalla. Lo demás (el armado del aviso, el orden de
los caminos y el log) corre de verdad.

Correr con el Python del kit: python -m unittest discover -s tools/tests
"""
import json
import os
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ElementTree
from unittest import mock

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import watcher  # noqa: E402

KIT_RELOOP = {"url": "http://127.0.0.1:8795", "tipo": "kit"}
ONLINE_RELOOP = {"url": "https://reloop.example", "tipo": "saas"}
TRICKY_TITLE = 'Claude atento · "Reel" de Ñandú & <Cía> 🎬'
TRICKY_TEXT = "1 video de \"Promo d'otoño\" & más <listo> para revisar ✓"
TRICKY_LINK = "http://127.0.0.1:8795/scale?p=a&b=\"c\"<d>"


def toast_parts(toast_xml):
    """What the person sees and what opens when the toast is touched, read back from the XML that goes to Windows."""
    root = ElementTree.fromstring(toast_xml)
    return {"texts": [node.text or "" for node in root.iter("text")], "launch": root.get("launch"),
            "activation": root.get("activationType"), "sound": root.find("audio").get("src")}


class WindowsNotificationTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="aviso-windows-")
        self.log_path = os.path.join(self.folder, "ayudante.log")
        self.config_path = os.path.join(self.folder, "config.json")
        self.toasts = []
        for name, value in {"LOG": self.log_path, "CONF": self.config_path, "WIN": True, "MAC": False,
                            "run_windows_toast": self.toasts.append}.items():
            patcher = mock.patch.object(watcher, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def log_text(self):
        with open(self.log_path, encoding="utf-8") as log_file:
            return log_file.read()

    def test_the_toast_carries_title_text_detail_and_opens_the_link(self):
        result = watcher.send_notification(KIT_RELOOP, "Claude atento", "1 video listo para revisar",
                                           "Tocá para revisarlo en Reloop.", "http://127.0.0.1:8795/scale?p=x", True)
        self.assertEqual(result, "windows")
        self.assertEqual(len(self.toasts), 1)
        parts = toast_parts(self.toasts[0])
        self.assertEqual(parts["texts"], ["Claude atento", "1 video listo para revisar", "Tocá para revisarlo en Reloop."])
        self.assertEqual(parts["launch"], "http://127.0.0.1:8795/scale?p=x")
        self.assertEqual(parts["activation"], "protocol")
        self.assertIn("aviso de Windows: 1 video listo para revisar", self.log_text())

    def test_quotes_ampersands_angle_brackets_accents_and_emojis_arrive_intact(self):
        detail = "Falló: 'ffmpeg' dijo \"<error>\" & salió con 1 · acción ✗ 😬"
        watcher.send_notification(KIT_RELOOP, TRICKY_TITLE, TRICKY_TEXT, detail, TRICKY_LINK, False)
        parts = toast_parts(self.toasts[0])
        self.assertEqual(parts["texts"], [TRICKY_TITLE, TRICKY_TEXT, detail])
        self.assertEqual(parts["launch"], TRICKY_LINK)

    def test_control_characters_from_a_failure_reason_do_not_break_the_toast(self):
        reason = "\x1b[31mclaude salió con 1\x1b[0m\x00 · revisá el log"
        watcher.send_notification(KIT_RELOOP, "Claude atento", "No pudo terminar lo que pediste", reason, KIT_RELOOP["url"], False)
        self.assertEqual(toast_parts(self.toasts[0])["texts"][2], "[31mclaude salió con 1[0m · revisá el log")

    def test_a_long_text_is_not_cut_by_the_notification(self):
        long_detail = "Corregí el gancho y los subtítulos " * 60
        watcher.send_notification(KIT_RELOOP, "Claude atento", "3 videos listos para revisar", long_detail, KIT_RELOOP["url"], True)
        self.assertEqual(toast_parts(self.toasts[0])["texts"][2], long_detail)

    def test_success_and_failure_sound_different(self):
        watcher.send_notification(KIT_RELOOP, "Claude atento", "listo", "", KIT_RELOOP["url"], True)
        watcher.send_notification(KIT_RELOOP, "Claude atento", "no pudo", "", KIT_RELOOP["url"], False)
        success_sound, failure_sound = (toast_parts(toast)["sound"] for toast in self.toasts)
        self.assertTrue(success_sound.startswith("ms-winsoundevent:"))
        self.assertTrue(failure_sound.startswith("ms-winsoundevent:"))
        self.assertNotEqual(success_sound, failure_sound)

    def test_a_failed_toast_is_logged_with_its_reason(self):
        def failing_toast(toast_xml):
            raise RuntimeError("Windows no guardó el aviso: las notificaciones están apagadas")
        with mock.patch.object(watcher, "run_windows_toast", failing_toast):
            result = watcher.send_notification(KIT_RELOOP, "Claude atento", "1 video listo", "", KIT_RELOOP["url"], True)
        self.assertIsNone(result)
        self.assertIn("las notificaciones están apagadas", self.log_text())

    def test_the_notify_program_goes_before_the_windows_toast(self):
        with open(self.config_path, "w", encoding="utf-8") as config_file:
            json.dump({"aviso": sys.executable}, config_file)
        result = watcher.send_notification(KIT_RELOOP, "Claude atento", "1 video listo", "", KIT_RELOOP["url"], True)
        self.assertEqual(result, "programa")
        self.assertEqual(self.toasts, [])

    def test_an_online_reloop_that_delivered_it_goes_before_the_windows_toast(self):
        with mock.patch.object(watcher, "auth_for", lambda reloop: "token"), \
             mock.patch.object(watcher, "http", lambda *args, **kwargs: (200, '{"enviados": 2}')):
            result = watcher.send_notification(ONLINE_RELOOP, "Claude atento", "1 video listo", "", ONLINE_RELOOP["url"], True)
        self.assertEqual(result, "reloop")
        self.assertEqual(self.toasts, [])

    def test_an_online_reloop_that_reached_nobody_falls_back_to_the_windows_toast(self):
        with mock.patch.object(watcher, "auth_for", lambda reloop: "token"), \
             mock.patch.object(watcher, "http", lambda *args, **kwargs: (200, '{"enviados": 0}')):
            result = watcher.send_notification(ONLINE_RELOOP, "Claude atento", "1 video listo", "", ONLINE_RELOOP["url"], True)
        self.assertEqual(result, "windows")
        self.assertEqual(len(self.toasts), 1)

    def test_notify_batch_sends_its_text_and_link_to_the_toast(self):
        batch = {"tipo": "proyecto", "tablero": "tablero-1", "nombre": "Reels de otoño", "listos": 2, "fallas": [],
                 "titulos": [], "videos": []}
        watcher.notify_batch(KIT_RELOOP, batch)
        parts = toast_parts(self.toasts[0])
        self.assertEqual(parts["texts"][1], '2 videos de "Reels de otoño" listos para revisar')
        self.assertEqual(parts["launch"], "http://127.0.0.1:8795/scale?p=tablero-1")


class WindowsToastRunnerTests(unittest.TestCase):
    """The edge itself, with a program that is not PowerShell: whatever it says when it fails reaches the exception."""

    def test_a_failing_powershell_raises_with_its_exit_code_and_output(self):
        with mock.patch.object(watcher, "WINDOWS_POWERSHELL", sys.executable):
            with self.assertRaises(RuntimeError) as raised:
                watcher.run_windows_toast("<toast/>")
        message = str(raised.exception)
        self.assertIn("salió con", message)
        self.assertIn("option", message.lower())

    def test_a_missing_powershell_raises_naming_the_path(self):
        missing = os.path.join(tempfile.mkdtemp(prefix="sin-powershell-"), "powershell.exe")
        with mock.patch.object(watcher, "WINDOWS_POWERSHELL", missing):
            with self.assertRaises(RuntimeError) as raised:
                watcher.run_windows_toast("<toast/>")
        self.assertIn(missing, str(raised.exception))


if __name__ == "__main__":
    unittest.main()
