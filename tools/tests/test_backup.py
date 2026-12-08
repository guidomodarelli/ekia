"""Tests of tools/backup.py that need no Reloop running. Creating and restoring a backup on a real store is in
test_reloop_integration.py.

Run with the kit's Python, from tools/: ../python/Scripts/python.exe -m pytest tests/test_backup.py
"""
import os
import sys
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import backup  # noqa: E402


class StoreIndexTests(unittest.TestCase):
    def test_the_index_name_is_the_one_reloops_store_derives_from_the_bucket(self):
        # the name workerd gave the index of the videos bucket in a real Reloop store (reloop/data/v3/r2/miniflare-R2BucketObject)
        self.assertEqual(backup.bucket_index_name("videos"), "427b084c8339ea3021ff7b2211eb81c2025518cd081854fad747ec9b25846539.sqlite",
                         "ERROR: backup no encuentra el índice del almacén de Reloop. POR QUÉ: sin él no hay copias de "
                         "seguridad. CÓMO: revisá bucket_index_name en tools/backup.py contra el nombre que deja workerd.")


class MediaKeysTests(unittest.TestCase):
    def test_the_videos_of_the_stories_stay_out_of_a_backup_and_the_rest_of_them_go_in(self):
        why = ("ERROR: la copia de seguridad {action} «{key}». POR QUÉ: los videos de las historias pesan hasta 100 MB "
               "cada uno y se pueden volver a subir, como los de la Biblioteca; lo demás de las historias no se puede "
               "rehacer. CÓMO: revisá MEDIA_PREFIXES en tools/backup.py.")
        for key in ("v/abc1234567", "c/abc1234567", "a/abc1234567", "t/abc1234567", "stories/videos/aaaaaaaaaaaa/" + "b" * 32):
            self.assertTrue(backup.is_media(key), why.format(action="incluye", key=key))
        for key in ("m/abc1234567.json", "series/items/aaaaaaaaaaaa.json", "stories/items/aaaaaaaaaaaa.json",
                    "stories/files/aaaaaaaaaaaa/" + "b" * 32, "stories/trash/aaaaaaaaaaaa.json"):
            self.assertFalse(backup.is_media(key), why.format(action="deja afuera", key=key))


if __name__ == "__main__":
    unittest.main()
