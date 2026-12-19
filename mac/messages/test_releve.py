from datetime import datetime, timezone, timedelta
from unittest import TestCase
from unittest.mock import Mock, patch
from releve import Failure, poll, request, extract

START = datetime(2026, 1, 1, tzinfo=timezone.utc)
END = START + timedelta(minutes=2)
ONE = dict(accountID="a", chatID="thread", id="1", senderName="Test",
           timestamp="2026-01-01T00:01:00Z", text="Privé", type="TEXT", isSender=False)


class TestMessages(TestCase):
    def test_select(self):
        for patch_ in [dict(isSender=True), dict(type="IMAGE"), dict(accountID="b"),
                       dict(timestamp="2025-12-30T00:00:00Z")]:
            self.assertIsNone(extract({**ONE, **patch_}, {"a": "WhatsApp"}, START, END))

    def test_pagination(self):
        get = Mock(side_effect=[dict(items=[ONE], hasMore=True, oldestCursor="A/B"),
                                dict(items=[{**ONE, "id": "2"}], hasMore=False)])
        send = Mock(return_value=1)
        self.assertEqual(poll({"a": "Instagram"}, START, END, get, send), 2)
        url = get.call_args[0][0]
        self.assertIn("sender=others", url)
        self.assertIn("chatType=single", url)
        self.assertIn("cursor=A%2FB", url)
        self.assertNotEqual(*[call[0][0][0]["digest"] for call in send.call_args_list])

    def test_interruption(self):
        get = Mock(return_value=dict(items=[ONE], hasMore=False))
        send = Mock(side_effect=[Failure("Test"), 1])
        with self.assertRaises(Failure):
            poll({"a": "LinkedIn"}, START, END, get, send)
        poll({"a": "LinkedIn"}, START, END, get, send)
        self.assertEqual(*send.call_args_list)

    def test_group(self):
        get = Mock(return_value=dict(items=[ONE], chats={"thread": {"type": "group"}}, hasMore=False))
        send = Mock()
        poll({"a": "Messenger"}, START, END, get, send)
        send.assert_not_called()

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

    @patch("releve.request")
    @patch("releve.poll")
    def test_isolated_failure_and_restart(self, poller, req):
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

    @patch("releve.request")
    @patch("releve.poll", return_value=0)
    def test_long_sleep(self, poller, req):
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
