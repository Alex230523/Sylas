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


class FakeBeeper:
    """Un faux Beeper et un faux SYLAS derrière la même fonction request ; note chaque écriture."""

    def __init__(self, marks=(), sends=(), messages=(), account="a", read_only=False, statuses=()):
        self.marks, self.sends, self.messages = list(marks), list(sends), list(messages)
        self.account, self.read_only, self.statuses = account, read_only, list(statuses)
        self.writes, self.reports, self.fail = [], [], {}

    def __call__(self, host, path, token, body=None):
        if (host is None, path) in self.fail:
            raise self.fail[(host is None, path)]
        if host:
            if body is not None:
                self.reports += body["results"]
                return {"ok": True}
            if path.endswith("/lectures"):
                return {"marks": self.marks}
            taken, self.sends = self.sends, []
            return {"sends": taken}
        if body is not None:
            self.writes.append((path, body))
            return {"chatID": "!membre:x", "pendingMessageID": "m1"} if path.endswith("/messages") else {}
        if path.endswith("/messages/m1"):
            return self.statuses.pop(0) if self.statuses else {"id": "m1", "sendStatus": {"status": "PENDING"}}
        if path.endswith("/messages"):
            return {"items": self.messages, "hasMore": False}
        return {"id": "x", "accountID": self.account, "isReadOnly": self.read_only}


class TestWriting(TestCase):
    CONFIG = dict(host="sylas.example.test", sylas="s", beeper="b", selected={"a": "WhatsApp"}, write=True, send={"a": True})
    CHAT = "!fil/1:local"
    ROUTE = "/v1/chats/%21fil%2F1%3Alocal"

    def send(self, fake, config=None, text="2*3"):
        from releve import push_sends
        fake.sends = [dict(id="u1", platform="WhatsApp", chat=self.CHAT, text=text)]
        with patch("releve.request", fake):
            push_sends(config or self.CONFIG, sleep=lambda _: None)
        return fake.reports

    def test_read_stops_at_what_alex_saw(self):
        from releve import push_reads
        key = "42".zfill(40)
        fake = FakeBeeper(marks=[dict(id="7", platform="WhatsApp", chat=self.CHAT, upTo=key)],
                          messages=[dict(id="nouveau", sortKey="43"), dict(id="vu", sortKey="42"), dict(id="vieux", sortKey="9")])
        with patch("releve.request", fake):
            self.assertEqual(push_reads(self.CONFIG), 1)
        self.assertEqual(fake.writes, [(self.ROUTE + "/read", {"messageID": "vu"})])
        self.assertEqual(fake.reports, [dict(id="7", ok=True)])

    def test_read_refuses_blind_marking(self):
        # Sans borne (SYLAS plus ancien) ou sur un compte non choisi : rien n'est marqué lu.
        from releve import push_reads
        for account, mark, error in [("a", {}, "introuvable"), ("pro", {"upTo": "1".zfill(40)}, "refuse")]:
            fake = FakeBeeper(marks=[dict(id="7", platform="WhatsApp", chat=self.CHAT, **mark)], account=account,
                              messages=[dict(id="vu", sortKey="1")])
            with patch("releve.request", fake):
                push_reads(self.CONFIG)
            self.assertEqual(fake.writes, [])
            self.assertEqual(fake.reports, [dict(id="7", ok=False, error=error)])

    def test_read_waits_when_beeper_is_closed(self):
        from releve import push_reads, failure
        fake = FakeBeeper(marks=[dict(id="7", platform="WhatsApp", chat=self.CHAT, upTo="1".zfill(40))])
        for err in (failure("Beeper fermé"), failure("refusé", 403, True)):
            fake.fail = {(True, self.ROUTE): err}
            with patch("releve.request", fake):
                push_reads(self.CONFIG)
            self.assertEqual(fake.reports, [])

    def test_send_once_with_final_reference(self):
        fake = FakeBeeper(statuses=[{"id": "m1", "sendStatus": {"status": "PENDING"}},
                                    {"id": "final", "sendStatus": {"status": "SUCCESS"}, "text": "2*3"}])
        self.assertEqual(self.send(fake), [dict(id="u1", outcome="sent", nativeId="final")])
        self.assertEqual(fake.writes, [(self.ROUTE + "/messages", {"text": "2\\*3"})])

    def test_send_without_escape_support(self):
        fake = FakeBeeper(statuses=[{"id": "final"}])
        self.send(fake, dict(self.CONFIG, send={"a": False}))
        self.assertEqual(fake.writes[0][1], {"text": "2*3"})

    def test_send_outcomes(self):
        from releve import failure
        path = (True, self.ROUTE + "/messages")
        for err, outcome, error in [(failure("coupé", None, True), "uncertain", "delai"), (failure("fermé"), "failed", "indisponible"),
                                    (failure("500", 500, True), "uncertain", "delai"), (failure("403", 403, True), "failed", "refuse"),
                                    (failure("404", 404, True), "failed", "introuvable")]:
            fake = FakeBeeper()
            fake.fail = {path: err}
            self.assertEqual(self.send(fake), [dict(id="u1", outcome=outcome, error=error)])
        self.assertEqual(self.send(FakeBeeper()), [dict(id="u1", outcome="uncertain", error="delai")])
        permanent = FakeBeeper(statuses=[{"id": "m1", "sendStatus": {"status": "FAIL_PERMANENT"}}])
        self.assertEqual(self.send(permanent), [dict(id="u1", outcome="failed", error="refuse")])

    def test_send_only_on_a_tested_account(self):
        for fake in (FakeBeeper(account="pro"), FakeBeeper(read_only=True)):
            self.assertEqual(self.send(fake), [dict(id="u1", outcome="failed", error="refuse")])
            self.assertEqual(fake.writes, [])
        # Aucun essai réussi : la file n'est même pas prise.
        untouched = FakeBeeper()
        self.assertEqual(self.send(untouched, dict(self.CONFIG, send={})), [])
        self.assertEqual(len(untouched.sends), 1)

    def test_literal(self):
        from releve import literal
        self.assertEqual(literal("a_b https://ex.test/a_b?c=*1"), "a\\_b https://ex.test/a_b?c=*1")
        self.assertEqual(literal("- un\n1. deux\n1,5"), "\\- un\n1\\. deux\n1,5")
        self.assertEqual(literal("On se voit à 18 h ?"), "On se voit à 18 h ?")

    def test_sort_key_like_sylas(self):
        # Mêmes cas que tests/unit/message-sort-key.test.ts : les deux ordres doivent rester identiques.
        from releve import sort_key
        at = "2026-12-24T10:00:00Z"
        for raw, expected in [("9", "9".zfill(40)), (10, "10".zfill(40)), ("12.5", "12".zfill(20) + ".500000000"), ("abc", "kabc"),
                              (None, "t2026-12-24T10:00:00.000Z#id-1")]:
            self.assertEqual(sort_key(dict(sortKey=raw, id="id-1", timestamp=at)), expected)

    @patch("http.client.HTTPConnection")
    def test_write_stays_local_and_says_if_it_may_have_arrived(self, http):
        conn = http.return_value
        conn.getresponse.return_value.status = 200
        conn.getresponse.return_value.read.return_value = b"{}"
        request(None, "/v1/chats/x/read", "jeton", {"messageID": "1"})
        http.assert_called_with("127.0.0.1", 23373, timeout=15)
        self.assertEqual(conn.request.call_args[0][0], "POST")
        for name, reached in (("getresponse", True), ("connect", False)):
            setattr(conn, name, Mock(side_effect=TimeoutError()))
            with self.assertRaises(Failure) as caught:
                request(None, "/x", "jeton", {})
            self.assertEqual(caught.exception.reached, reached)


class TestUnread(TestCase):
    def test_only_changes_are_sent(self):
        from releve import sync_unread
        chat = dict(accountID="a", id="one", type="single", unreadCount=2, lastActivity="2026-01-01T00:01:00Z", title="Privé")
        late = dict(chat, id="two", lastActivity="2026-01-01T00:03:00Z")
        get, send, record = Mock(return_value=dict(items=[chat, late, dict(chat, id="x", accountID="b")])), Mock(return_value=0), {}
        sync_unread("a", "WhatsApp", record, END, get, send)
        self.assertEqual(send.call_args[0][0]["chats"], [dict(id="one", type="single", unread=2)])
        self.assertNotIn("one", json.dumps(record))
        sync_unread("a", "WhatsApp", record, END, get, send)
        self.assertEqual(send.call_count, 1)
        # Un lu, un arrivé : même compte, mais plus les mêmes messages.
        get.return_value = dict(items=[dict(chat, lastActivity="2026-01-01T00:01:30Z")])
        sync_unread("a", "WhatsApp", record, END, get, send)
        self.assertEqual(send.call_count, 2)
        # Lue sur le téléphone, puis SYLAS injoignable : repris au passage suivant.
        get.return_value = dict(items=[dict(chat, unreadCount=0)])
        send.side_effect = [Failure("SYLAS"), 0]
        with self.assertRaises(Failure):
            sync_unread("a", "WhatsApp", record, END, get, send)
        sync_unread("a", "WhatsApp", record, END, get, send)
        self.assertEqual(send.call_args[0][0]["chats"][0]["unread"], 0)
