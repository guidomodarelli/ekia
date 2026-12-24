"""Campaign boundaries: no network in CI, no client data in the repository."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import campaign
from campaign import zernio


class CampaignTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.folder = Path(self.temporary.name)
        self.settings = dict(profile="shop", hashtag="tienda", brief="Usá voseo.",
                             instagram="one", facebook="two")
        self.accounts = [dict(id=key, platform=network, profileId="same", status="connected",
                              isActive=True, isEnabled=True, needsReconnection=False)
                         for key, network in (("one", "instagram"), ("two", "facebook"))]

    def test_only_the_configured_pair(self):
        self.assertEqual(zernio.destinations(self.settings, self.accounts[::-1]), [
            {"platform": "instagram", "accountId": "one"},
            {"platform": "facebook", "accountId": "two", "platformOptions": {"contentType": "reel"}}])

    def test_missing_disconnected_or_mixed_pairs_block_the_run(self):
        for changes in (dict(id="other"), dict(profileId="other"), dict(status="expired"),
                        dict(isEnabled=False), dict(platform="instagram"), dict(needsReconnection=True)):
            with self.subTest(changes=changes), self.assertRaisesRegex(ValueError, "cuentas"):
                zernio.destinations(self.settings, [self.accounts[0], {**self.accounts[1], **changes}])

    def test_only_distinct_instagram_sources_with_text(self):
        post = dict(permalink="https://www.instagram.com/p/sample/", caption=" Ejemplo ")
        result = zernio.references(dict(topMedia=[post, dict(post, caption="")],
                                          recentMedia=[dict(post, permalink="https://example.org/p/other/"), post]))
        self.assertEqual(result, {post["permalink"]: "Ejemplo"})

    def test_no_invented_source(self):
        with self.assertRaisesRegex(ValueError, "referencias"):
            zernio.references(dict(topMedia=[], recentMedia=[]))

    def test_nonlocal_profile_cannot_choose_files(self):
        for field, value in (("profile", "../other"), ("hashtag", "foo/bar"), ("brief", "")):
            (self.folder / "profile.json").write_text(json.dumps({**self.settings, field: value}))
            with self.assertRaises(ValueError):
                zernio.read_profile(self.folder)

    def test_caption_and_reading_time_checked_before_render(self):
        for text, caption in [("hola", ""), ("palabra " * 55, "Texto")]:
            with self.assertRaises(ValueError):
                campaign.script(text, "Otra frase.", caption)

    def test_partial_or_wrong_validation_is_never_success(self):
        pair = [{"platform": "instagram", "accountId": "one"}, {"platform": "facebook", "accountId": "two"}]
        for targets in (pair[:1], [pair[0], dict(pair[1], accountId="other")]):
            with self.assertRaises(ValueError):
                zernio.check_validation(pair, dict(valid=True, issues=[], destinations=targets))

    def test_existing_script_keeps_its_words(self):
        self.assertEqual(campaign.script("¿Salís de viaje?", "Revisá tu póliza.", "Consultá."),
                         dict(lines=["¿Salís de viaje?", "Revisá tu póliza."], caption="Consultá."))

    def test_writer_cannot_invent_a_reference(self):
        def writer(brief, ideas):
            return dict(source="99", hook="Pregunta", line="Respuesta", caption="Consejo")

        with self.assertRaisesRegex(ValueError, "referencia"):
            campaign.compose("Tema", {"https://www.instagram.com/p/example/": "Idea"}, writer)

    def test_real_response_shapes_and_isolated_storage_request(self):
        requests = []
        post = dict(permalink="https://www.instagram.com/p/sample/", caption="Texto")
        pair = zernio.destinations(self.settings, self.accounts)
        responses = iter([dict(data=self.accounts), dict(topMedia=[post]),
                          dict(data=dict(uploadUrl="https://storage.example/video?signature=test", id="upload")),
                          {}, dict(data=dict(url="https://storage.example/result")),
                          dict(data=dict(valid=True, issues=[], destinations=pair))])

        def transport(host, method, path, headers, body, operation):
            requests.append((host, method, path, headers, body.read() if method == "PUT" else body))
            return json.dumps(next(responses)).encode()

        movie = self.folder / "movie.mp4"
        movie.write_bytes(b"video")
        client = zernio.Zernio("test-key", transport=transport)
        targets = client.targets(self.settings)
        self.assertEqual(client.search("one", "tienda"), {post["permalink"]: "Texto"})
        validated = client.validate(targets, movie, "Texto")
        self.assertEqual(validated, json.loads(requests[-1][4]))
        self.assertEqual(requests[3][:3], ("storage.example", "PUT", "/video?signature=test"))
        self.assertNotIn("Authorization", requests[3][3])
        self.assertEqual(requests[3][4], b"video")
        self.assertEqual([path for _, method, path, *_ in requests if method == "POST"],
                         ["/v2/media/uploads", "/v2/media/uploads/upload/complete", "/v2/posts/validations"])
        self.assertEqual(json.loads(requests[-1][4])["platforms"], pair)

    def test_v2_minimal_active_accounts_and_negative_health_flags(self):
        accounts = [dict(id=item["id"], profileId="pair", platform=item["platform"],
                         status="connected", platformStatus="active") for item in self.accounts]
        self.assertEqual(zernio.destinations(self.settings, accounts), zernio.destinations(self.settings, self.accounts))
        for flags in (dict(platformStatus="inactive"), dict(isActive=False), dict(needsReconnection=True)):
            with self.assertRaises(ValueError):
                zernio.destinations(self.settings, [accounts[0], dict(accounts[1], **flags)])

    def test_reviewed_script_uses_exact_link_even_if_feed_order_changes(self):
        link = "https://www.instagram.com/p/second/"
        reviewed = dict(source=link, hook="¿Salís de viaje?", line="Revisá tu póliza.", caption="Consultá.")
        posts = {"https://www.instagram.com/p/first/": "Idea", link: "Idea"}
        self.assertEqual(campaign.compose("Tema", posts, reviewed),
                         dict(source=link, lines=[reviewed["hook"], reviewed["line"]], caption=reviewed["caption"]))
        with self.assertRaisesRegex(ValueError, "referencia"):
            campaign.compose("Tema", posts, dict(reviewed, source="1"))

    def test_local_copy_requires_neither_account_nor_reference(self):
        reviewed = dict(hook="¿Salís de viaje?", line="Revisá tu póliza.", caption="Consultá.")
        self.assertEqual(campaign.compose("", {}, reviewed),
                         dict(lines=[reviewed["hook"], reviewed["line"]], caption="Consultá."))

    def test_writer_accepts_ideas_from_any_source(self):
        def writer(brief, ideas):
            self.assertEqual(brief, "Viaje")
            self.assertEqual(ideas, {"1": "Consulta frecuente"})
            return dict(source="1", hook="¿Salís de viaje?", line="Revisá tu póliza.", caption="Consultá.")

        self.assertEqual(campaign.compose("Viaje", {"nota-3": "Consulta frecuente"}, writer)["source"], "nota-3")
        with self.assertRaisesRegex(ValueError, "referencia"):
            campaign.compose("Viaje", {}, writer)
