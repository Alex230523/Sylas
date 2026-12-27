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


class TestSendFile(TestCase):
    """18B : un fichier envoyé par Alex depuis SYLAS. Dans le moindre doute avant l'envoi, rien ne part, pas même le texte."""
    CONFIG = TestWriting.CONFIG
    FILE = dict(name="gilets été.jpg", size=6, mime="image/jpeg")

    def send(self, text="", file=None, chat=None, data=b"octets", asset="up1", post=None):
        from releve import push_sends
        fake = FakeBeeper(statuses=[{"id": "natif", "sendStatus": {"status": "SUCCESS"}}],
                          sends=[dict(id="u1", platform="WhatsApp", chat="!f:x", text=text, file=file or self.FILE)])
        if post:
            fake.fail[(True, "/v1/chats/%21f%3Ax/messages")] = post

        def request(host, path, token, body=None):
            answer = fake(host, path, token, body)
            return {**answer, **(chat or {})} if not host and body is None and path == "/v1/chats/%21f%3Ax" else answer

        effect = lambda value: Mock(side_effect=value) if isinstance(value, Exception) else Mock(return_value=value)
        with patch("releve.request", request), patch("releve.download", effect(data)) as down, patch("releve.put_asset", effect(asset)) as put:
            push_sends(self.CONFIG, sleep=lambda _: None)
        return fake, down, put

    def test_sends_one_piece_with_its_text(self):
        fake, down, put = self.send("2*3")
        down.assert_called_once_with("sylas.example.test", "/api/capture/messages/envois/u1", "s")
        put.assert_called_once_with("b", b"octets", "gilets été.jpg", "image/jpeg")
        self.assertEqual(fake.writes, [("/v1/chats/%21f%3Ax/messages", {"text": "2\\*3", "attachment": dict(
            uploadID="up1", fileName="gilets été.jpg", mimeType="image/jpeg")})])
        self.assertEqual(fake.reports, [dict(id="u1", outcome="sent", nativeId="natif")])
        # Sans texte : aucun champ vide.
        self.assertNotIn("text", self.send()[0].writes[0][1])

    def test_nothing_leaves_when_the_file_cannot(self):
        from releve import failure
        for kwargs, error in [
            (dict(data=failure("x", 404, True)), "introuvable"),
            (dict(data=failure("x")), "indisponible"),
            (dict(data=b"tronq"), "indisponible"),
            (dict(asset=failure("x", 413, True)), "trop_lourd"),
            (dict(asset=failure("x", 403, True)), "refuse"),
            (dict(asset=failure("x")), "indisponible"),
            (dict(asset=failure("x", 422, True)), "autre"),
            (dict(chat=dict(isReadOnly=True)), "refuse"),
        ]:
            fake, _, _ = self.send("Avec un texte", **kwargs)
            self.assertEqual((fake.writes, fake.reports), ([], [dict(id="u1", outcome="failed", error=error)]))

    def test_lost_answer_is_never_retried(self):
        from releve import failure
        fake, _, put = self.send(post=failure("coupé", reached=True))
        put.assert_called_once()
        self.assertEqual(fake.reports, [dict(id="u1", outcome="uncertain", error="delai")])

    def test_limits_announced_by_the_network(self):
        from releve import limits
        rule = {"mimeTypes": {"image/*": 2}, "caption": 2, "maxSize": 10, "maxCaptionLength": 5}
        def check(text="", file=None, **change):
            return limits({"capabilities": {"attachments": {"m.image": {**rule, **change}}}}, {"file": file or self.FILE}, text)
        self.assertIsNone(check("court"))
        self.assertEqual(check(maxSize=5), "trop_lourd")
        self.assertEqual(check("trop long"), "legende")
        self.assertEqual(check("a", caption=-1), "legende")
        self.assertIsNone(check(caption=-1))
        self.assertEqual(check(mimeTypes={"image/png": 2, "image/jpeg": -2}), "format")
        self.assertEqual(check(file=dict(self.FILE, mime=None)), "format")
        # Rien d'annoncé, ou une forme inconnue : c'est Beeper qui tranche, sans panne ici.
        for chat in ({}, {"capabilities": None}, {"capabilities": {"attachments": {}}}, {"capabilities": "x"}):
            self.assertIsNone(limits(chat, {"file": self.FILE}, "texte"))
        self.assertIsNone(check(maxSize="grand", maxCaptionLength=None))

    def test_beeper_upload_is_local_and_well_formed(self):
        import email
        import releve
        answer = Mock(status=200, read=Mock(return_value=b'{"uploadID":"up9"}'))
        conn = Mock(getresponse=Mock(return_value=answer))
        data = bytes(range(256))
        with patch("releve.http.client.HTTPConnection", return_value=conn) as opened:
            self.assertEqual(releve.put_asset("b", data, 'a"\r\nX-Pirate: 1.jpg', "image/jpeg"), "up9")
            opened.assert_called_once_with("127.0.0.1", 23373, timeout=60)
            _, path, body, headers = conn.request.call_args.args
            self.assertEqual(path, "/v1/assets/upload")
            form = email.message_from_bytes(b"Content-Type: " + headers["Content-Type"].encode() + b"\r\n\r\n" + body)
            parts = {p.get_param("name", header="content-disposition"): p for p in form.get_payload()}
            self.assertEqual(set(parts), {"fileName", "mimeType", "file"})
            self.assertIn(b"\r\n\r\n" + data + b"\r\n--", body)
            self.assertIsNone(parts["fileName"]["X-Pirate"])
            for bad in (b'{"error":"plein"}', b"{}", b"[]", b'{"uploadID":""}', b"pas du json"):
                answer.read.return_value = bad
                with self.assertRaises(releve.Failure):
                    releve.put_asset("b", data, "a", None)


class TestMedia(TestCase):
    CONFIG = dict(host="sylas.example.test", sylas="s", beeper="b", selected={"a": "WhatsApp"})
    ITEM = dict(id="f1", platform="WhatsApp", chat="!fil:x", sortKey="42".zfill(40), sentAt="2026-01-01T00:01:00.000Z", index=1)

    def run_media(self, message=None, asset=b"octets", item=None, account="a", stored=None):
        from releve import push_media
        message = {**ONE, "chatID": "!fil:x", "sortKey": "42", "attachments": [
            dict(type="img", id="mxc://x/1"), dict(type="audio", id="mxc://x/2", srcURL="file:///tmp/x")], **(message or {})}
        calls, uploads, reports = [], [], []

        def request(host, path, token, body=None):
            if host:
                if body is None:
                    return {"files": [{**self.ITEM, **(item or {})}]}
                reports.extend(body["results"])
                return {"failed": 1}
            calls.append(path)
            return {"items": [message]} if "search" in path else {"accountID": account}

        read = Mock(side_effect=asset) if isinstance(asset, Exception) else Mock(return_value=asset)
        send = Mock(side_effect=stored) if stored else Mock(side_effect=lambda host, path, token, data: uploads.append((path, data)))
        with patch("releve.request", request), patch("releve.read_asset", read), patch("releve.upload", send):
            count = push_media(self.CONFIG)
        return count, uploads, reports, read, calls

    def test_brings_the_asked_piece_only(self):
        count, uploads, reports, read, calls = self.run_media()
        self.assertEqual((count, reports), (1, []))
        self.assertEqual(uploads, [("/api/capture/messages/medias/f1", b"octets")])
        read.assert_called_once_with("b", "mxc://x/2")
        self.assertIn("chatIDs=%21fil%3Ax", calls[1])

    def test_never_reads_a_file_of_the_mac_nor_the_web(self):
        for url in ("file:///etc/passwd", "https://pirate.invalid/x", "/etc/passwd", None, 12):
            _, uploads, reports, read, _ = self.run_media(dict(attachments=[{}, dict(type="img", id=url, srcURL=url)]))
            self.assertEqual((uploads, reports), ([], [dict(id="f1", error="introuvable")]))
            read.assert_not_called()

    def test_says_why_it_cannot_come(self):
        from releve import MEDIA_MAX, failure
        for kwargs, error in [
            (dict(account="pro"), "refuse"),
            (dict(message=dict(sortKey="43")), "introuvable"),
            (dict(message=dict(chatID="!autre:x")), "introuvable"),
            (dict(message=dict(isDeleted=True)), "introuvable"),
            (dict(item=dict(index=5)), "introuvable"),
            (dict(asset=failure("x", 404, True)), "expire"),
            (dict(asset=b""), "expire"),
            (dict(asset=b"0" * (MEDIA_MAX + 1)), "trop_lourd"),
            (dict(stored=failure("x", 413, True)), "trop_lourd"),
        ]:
            count, uploads, reports, _, _ = self.run_media(**kwargs)
            self.assertEqual((count, uploads, reports), (0, [], [dict(id="f1", error=error)]))

    def test_beeper_closed_keeps_the_demand(self):
        from releve import failure
        for err in (failure("fermé"), failure("x", 500, True), failure("x", 401, True)):
            count, uploads, reports, _, _ = self.run_media(asset=err)
            self.assertEqual((count, uploads, reports), (0, [], []))
