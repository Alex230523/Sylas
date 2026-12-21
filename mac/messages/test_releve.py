from datetime import datetime, timezone, timedelta
import hashlib
import json
from unittest import TestCase
from unittest.mock import Mock, patch
from releve import Failure, poll, request, extract

START = datetime(2026, 1, 1, tzinfo=timezone.utc)
END = START + timedelta(minutes=2)
ONE = dict(accountID="a", chatID="thread", id="1", senderName="Test",
           timestamp="2026-01-01T00:01:00Z", text="Privé", type="TEXT", isSender=False)


class TestMessages(TestCase):
    def test_select(self):
        # Contrat 2 : les deux sens et les pièces jointes restent ; un autre compte, une date hors fenêtre
        # ou un message caché (réaction, système) non.
        for patch_ in [dict(accountID="b"), dict(timestamp="2025-12-30T00:00:00Z"), dict(isHidden=True),
                       dict(text="  ")]:
            self.assertIsNone(extract({**ONE, **patch_}, {"a": "WhatsApp"}, START, END))
        mine = extract({**ONE, "isSender": True}, {"a": "WhatsApp"}, START, END)
        self.assertTrue(mine["outgoing"])
        self.assertFalse(extract(ONE, {"a": "WhatsApp"}, START, END)["outgoing"])

    def test_media_without_address(self):
        row = extract({**ONE, "type": "IMAGE", "text": "", "attachments": [
            dict(type="img", fileName="photo.jpg", fileSize=1200, srcURL="file:///secret", mimeType="image/jpeg"),
            dict(type="audio", duration=12.5, isVoiceNote=True)]}, {"a": "WhatsApp"}, START, END)
        self.assertEqual(row["kind"], "media")
        self.assertEqual(row["media"][0], dict(type="image", name="photo.jpg", size=1200, mime="image/jpeg"))
        self.assertEqual(row["media"][1], dict(type="audio", duration=12.5, voice=True))
        self.assertNotIn("secret", json.dumps(row))

    def test_long_text_is_flagged(self):
        from releve import MAX_TEXT
        row = extract({**ONE, "text": "x" * (MAX_TEXT + 10)}, {"a": "WhatsApp"}, START, END)
        self.assertEqual(len(row["text"]), MAX_TEXT)
        self.assertEqual(row["length"], MAX_TEXT + 10)
        self.assertTrue(row["truncated"])
        self.assertFalse(extract(ONE, {"a": "WhatsApp"}, START, END)["truncated"])

    def test_references_and_legacy(self):
        # L'empreinte du contrat 1 est recalculée à l'identique : SYLAS rattache l'ancien message.
        row = extract({**ONE, "sortKey": 42, "linkedMessageID": "0", "editedTimestamp": "2026-01-01T00:01:30Z"},
                      {"a": "WhatsApp"}, START, END)
        v1 = hashlib.sha256(json.dumps(["a", "thread", "1"]).encode()).hexdigest()
        self.assertEqual(row["legacy"], v1)
        self.assertEqual((row["chat"], row["id"], row["sortKey"], row["replyTo"]), ("thread", "1", "42", "0"))
        self.assertEqual(row["edited"], "2026-01-01T00:01:30.000Z")

    def test_pagination(self):
        get = Mock(side_effect=[dict(items=[ONE], hasMore=True, oldestCursor="A/B"),
                                dict(items=[{**ONE, "id": "2"}], hasMore=False)])
        send = Mock(return_value=1)
        self.assertEqual(poll({"a": "Instagram"}, START, END, get, send), 2)
        url = get.call_args[0][0]
        self.assertNotIn("sender=", url)
        self.assertNotIn("chatType=", url)
        self.assertIn("cursor=A%2FB", url)
        first, second = [call[0][0] for call in send.call_args_list]
        self.assertEqual((first["version"], first["platform"], first["account"], first["backfill"]), (2, "Instagram", "a", False))
        self.assertNotEqual(first["items"][0]["id"], second["items"][0]["id"])

    def test_interruption(self):
        get = Mock(return_value=dict(items=[ONE], hasMore=False))
        send = Mock(side_effect=[Failure("Test"), 1])
        with self.assertRaises(Failure):
            poll({"a": "LinkedIn"}, START, END, get, send)
        poll({"a": "LinkedIn"}, START, END, get, send)
        self.assertEqual(*send.call_args_list)

    def test_group(self):
        get = Mock(return_value=dict(items=[ONE], chats={"thread": {"type": "group", "title": "Salle de sport"}}, hasMore=False))
        send = Mock(return_value=1)
        poll({"a": "Messenger"}, START, END, get, send)
        payload = send.call_args[0][0]
        self.assertEqual(payload["chats"], [dict(id="thread", type="group", title="Salle de sport")])

    def test_batches_are_bounded(self):
        from releve import batches, BATCH_ITEMS, BATCH_BYTES
        # 60 000 caractères de quatre octets chacun : quatre messages ne tiennent pas dans un lot.
        rows = [dict(chat="c", text="😀" * 60000) for _ in range(4)] + [dict(chat="d", text="y")] * (BATCH_ITEMS + 1)
        out = list(batches(rows, {"c": {"id": "c"}, "d": {"id": "d"}}))
        self.assertTrue(all(len(items) <= BATCH_ITEMS for items, _ in out))
        self.assertTrue(all(len(json.dumps(items, ensure_ascii=False).encode()) <= 512 * 1024 for items, _ in out))
        self.assertTrue(all(len(json.dumps(items, ensure_ascii=False).encode()) <= BATCH_BYTES or len(items) == 1 for items, _ in out))
        self.assertEqual(sum(len(items) for items, _ in out), len(rows))
        # Chaque lot ne déclare que les conversations de ses messages.
        self.assertEqual([c["id"] for c in out[-1][1]], ["d"])

    def test_backfill_pages_then_completes(self):
        from releve import backfill, ARCHIVE_PAGES
        old = {**ONE, "timestamp": "2025-06-01T10:00:00Z"}
        get = Mock(return_value=dict(items=[old], hasMore=True, oldestCursor="C"))
        get.side_effect = [dict(items=[{**old, "id": str(i)}], hasMore=True, oldestCursor=f"C{i}") for i in range(ARCHIVE_PAGES)]
        send = Mock(return_value=1)
        archive = {"before": "2026-01-01T00:00:00.000Z", "done": False}
        self.assertEqual(backfill("a", "WhatsApp", archive, get, send), ARCHIVE_PAGES)
        self.assertEqual(get.call_count, ARCHIVE_PAGES)
        self.assertTrue(all(call[0][0]["backfill"] for call in send.call_args_list))
        self.assertEqual(archive, {"before": "2025-06-01T10:00:00.000Z", "done": False})
        get.side_effect = [dict(items=[], hasMore=False)]
        send.reset_mock()
        backfill("a", "WhatsApp", archive, get, send)
        self.assertTrue(archive["done"])
        self.assertTrue(send.call_args[0][0]["archiveComplete"])

    @patch("http.client.HTTPConnection")
    def test_no_redirect(self, http):
        http.return_value.getresponse.return_value.status = 302
        with self.assertRaises(Failure):
            request(None, "/v1/accounts", "test")
        http.assert_called_once_with("127.0.0.1", 23373, timeout=15)
        self.assertEqual(http.return_value.request.call_count, 1)


class TestResume(TestCase):
    def setUp(self):
        from releve import stamp
        self.config = dict(host="sylas.example.test", beeper="test", sylas="test",
                           selected={"account-one": "Messenger", "account-two": "Instagram"},
                           since=stamp(START), generation="first")
        self.accounts = [dict(accountID=k, network=v) for k, v in self.config["selected"].items()]

    @patch("releve.backfill", return_value=0)
    @patch("releve.request")
    @patch("releve.poll")
    def test_isolated_failure_and_restart(self, poller, req, archive):
        import tempfile
        from pathlib import Path
        from releve import cycle, load_state, stamp
        req.return_value = self.accounts
        poller.side_effect = [Failure("Hors ligne"), 2, 1, 0]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "etat.json"
            state = load_state(path, self.config)
            cycle(self.config, state, path, END + timedelta(hours=1))
            self.assertNotIn("account-one", path.read_text())
            self.assertNotIn("test", path.read_text())
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            state = load_state(path, self.config)
            first, second = state["accounts"].values()
            self.assertEqual(first["cursor"], stamp(START))
            self.assertEqual(second["added"], 2)
            cycle(self.config, state, path, END + timedelta(hours=2))
            self.assertEqual(poller.call_args_list[2][0][1], START)
            self.assertEqual(poller.call_args_list[3][0][1], END + timedelta(minutes=55))
            other = load_state(path, {**self.config, "generation": "new"})
            self.assertEqual(other["accounts"], {})

    @patch("releve.backfill", return_value=0)
    @patch("releve.request")
    @patch("releve.poll", return_value=0)
    def test_long_sleep(self, poller, req, archive):
        from releve import cycle, load_state
        req.return_value = self.accounts[:1]
        state = load_state(None, self.config)
        cycle(self.config, state, now=END + timedelta(days=2))
        poller.assert_called_once()
        self.assertEqual(poller.call_args[0][2], START + timedelta(hours=12))
        first, second = state["accounts"].values()
        self.assertIn("Rattrapage", first["status"])
        self.assertIn("déconnecté", second["status"])

    @patch("releve.request")
    @patch("releve.poll", side_effect=ValueError("Ne pas divulguer"))
    def test_redaction(self, poller, req):
        from releve import cycle, load_state
        req.return_value = self.accounts
        state = cycle(self.config, load_state(None, self.config), now=END)
        self.assertNotIn("divulguer", str(state))

    @patch("releve.backfill", return_value=3)
    @patch("releve.request")
    @patch("releve.poll", return_value=1)
    def test_archives_after_news(self, poller, req, archive):
        from releve import cycle, load_state
        req.return_value = self.accounts[:1]
        state = load_state(None, self.config)
        # Rattrapage des nouveautés pas fini : pas d'archives.
        cycle(self.config, state, now=END + timedelta(days=2))
        archive.assert_not_called()
        cycle(self.config, state, now=START + timedelta(hours=12))
        self.assertEqual(archive.call_count, 1)
        first = list(state["accounts"].values())[0]
        self.assertEqual(first["added"], 4)
        self.assertNotIn("account-one", json.dumps(state))
