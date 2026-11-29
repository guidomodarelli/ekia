"""Tests for felia/public/comun.js, run in the kit's Node: the doom_* → felia_* migration and the shared `esc`.

Run with the kit's Python: python -m unittest discover -s herramientas/tests
"""
import json
import os
import subprocess
import sys
import unittest

TOOLS_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS_DIR)

import ff  # noqa: E402

COMUN_JS = os.path.join(ff.FELIA, "public", "comun.js")

# A Storage with the browser's API, so comun.js runs exactly as it does in the page.
HARNESS = r"""
const fs = require("fs");
class MemoryStorage {
  constructor(entries) { this.map = new Map(Object.entries(entries)); }
  get length() { return this.map.size; }
  key(index) { return [...this.map.keys()][index] ?? null; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}
const input = JSON.parse(process.argv[2]);
globalThis.window = { localStorage: new MemoryStorage(input.local), sessionStorage: new MemoryStorage(input.session) };
new Function(fs.readFileSync(process.argv[1], "utf8"))();
process.stdout.write(JSON.stringify({
  local: Object.fromEntries(window.localStorage.map),
  session: Object.fromEntries(window.sessionStorage.map),
  escaped: input.escape.map(window.esc),
}));
"""


def run_comun_js(local=None, session=None, escape=()):
    payload = json.dumps({"local": local or {}, "session": session or {}, "escape": list(escape)})
    result = subprocess.run([ff.node(), "-e", HARNESS, COMUN_JS, payload], capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(result.stdout)


@unittest.skipUnless(os.path.exists(ff.node()), f"falta el Node del kit en {ff.node()}")
class ComunJsTests(unittest.TestCase):
    def test_old_doom_preferences_move_to_felia(self):
        result = run_comun_js(local={"doom_vista": "grilla", "doom_draw_color": "#e5484d", "est_motor": "x"},
                              session={"doom_recorrido": "1"})
        self.assertEqual(result["local"], {"felia_vista": "grilla", "felia_draw_color": "#e5484d", "est_motor": "x"})
        self.assertEqual(result["session"], {"felia_recorrido": "1"})

    def test_a_value_already_saved_with_the_new_name_wins(self):
        result = run_comun_js(local={"doom_name": "viejo", "felia_name": "Guido"})
        self.assertEqual(result["local"], {"felia_name": "Guido"})

    def test_esc_neutralizes_every_html_character(self):
        result = run_comun_js(escape=['<img src=x onerror="a">', "it's & more", None])
        self.assertEqual(result["escaped"], ["&lt;img src=x onerror=&quot;a&quot;&gt;", "it&#39;s &amp; more", ""])


if __name__ == "__main__":
    unittest.main()
