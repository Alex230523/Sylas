import unittest, tempfile, sys, io, contextlib, json, plistlib, time
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, Mock
from pathlib import Path
import agent as a
import bridge as b

class Test(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base=Path(tmp.name)
        self.base=base
        for mod,name,value in [(a,"BASE",base),(a,"STATUS",base/"etat.json"),
                              (a,"SOURCE",base/"releve.py"),(a,"PLIST",base/"agent.plist"),
                              (b,"__file__",str(base/"bridge.py")),(a,"CHROME",base/"host.json")]:
            p=patch.object(mod,name,value)
            p.start()
            self.addCleanup(p.stop)
        a.SOURCE.write_bytes((a.HERE.parent/"releve.py").read_bytes())
        m=self.m=a.load_source()
        self.now=datetime.now(timezone.utc)
        self.cfg=dict(host="example.testnet.ts.net",selected={"demo":"Messenger"},since=m.stamp(self.now-timedelta(minutes=2)),
                      generation="id",beeper="",sylas="")
        m.domain=lambda:self.cfg["host"]
        self.accounts=[dict(network="messenger",accountID="demo")]
        self.sent=[]
        self.received=[]
        self.routes=[]
        def request(host,route,token,body=None):
            if host:
                if body.get("check"): return {"ok":True}
                self.sent.extend(body["items"])
                return {"ok":True,"added":len(body["items"])}
            if route=="/v1/accounts":return self.accounts
            self.routes.append(route)
            return dict(items=self.received,hasMore=False,chats={"group":{"type":"group"}})
        m.request=request
        self.path=base/"progression.json"
    def sync(self):
        a.synchronize(self.m,self.cfg)
        return next(iter(self.m.load_state(self.path,self.cfg)["accounts"].values()))
    def test_resume(self):
        self.cfg["since"]=self.m.stamp(self.now-timedelta(hours=17))
        row=self.sync()
        self.assertEqual(row["status"],"Rattrapage en cours")
        self.assertIn("rattrapage",b.status())
        self.assertEqual(self.sync()["status"],"À jour")
        self.assertNotEqual(self.routes[0],self.routes[1])
        self.assertEqual(b.status(),"1/1 comptes à jour")
    def test_filters(self):
        item=dict(accountID="demo",id="1",chatID="one",timestamp=self.m.stamp(self.now-timedelta(seconds=30)),text="exemple")
        self.received=[item,dict(item,chatID="group"),dict(item,isSender=True),dict(item,accountID="other"),dict(item,type="IMAGE")]
        self.assertEqual(self.sync()["added"],1)
        self.assertEqual(len(self.sent),1)
        self.assertNotIn("exemple",self.path.read_text())
        self.assertNotIn("demo",self.path.read_text())
    def test_offline(self):
        cursor=self.sync()["cursor"]
        self.accounts.clear()
        self.assertEqual(self.sync()["cursor"],cursor)
        self.assertEqual(b.status(),"0/1 comptes à jour")
    def test_hash(self):
        a.SOURCE.write_text("raise Exception()")
        with self.assertRaises(a.Problem): a.load_source()
    def test_host(self):
        self.m.domain=lambda:"other.testnet.ts.net"
        with self.assertRaises(a.Problem): self.sync()
    def test_stale(self):
        a.report("1/1 comptes à jour")
        with patch.object(time,"time",return_value=time.time()+370):
            self.assertEqual(b.status(),"État ancien")
    def test_badge_filter(self):
        a.report("contenu fictif")
        self.assertEqual(b.status(),"À vérifier")
    def test_reject(self):
        self.m.request=Mock(return_value={"ok":False})
        with self.assertRaises(a.Problem): self.sync()
        self.assertFalse(self.path.exists())
    def test_install(self):
        self.m.configure=Mock(return_value=self.cfg)
        with patch.object(a,"load_source",return_value=self.m),patch.object(a,"refresh"),patch.object(a,"launch",side_effect=lambda *cmd: int(cmd[0]=="print")),patch.object(a.sp,"run",return_value=Mock(returncode=1)),patch.object(a,"keychain",return_value=self.cfg),patch.object(sys.stdin,"isatty",return_value=True),patch("builtins.input",return_value="oui"),patch.object(time,"sleep"),contextlib.redirect_stdout(io.StringIO()):
            a.install()
            a.extension()
        job=plistlib.loads(a.PLIST.read_bytes())
        self.assertEqual(job["StartInterval"],120)
        self.assertNotIn("demo",str(job))
        self.assertEqual(json.loads((self.base/"Extension/manifest.json").read_text())["content_scripts"][0]["matches"],["https://example.testnet.ts.net/*"])
    def test_generation(self):
        self.sync()
        self.cfg["generation"]="other"
        self.assertFalse(self.m.load_state(self.path,self.cfg)["accounts"])
    def test_missing_status(self):
        self.assertEqual(b.status(),"À vérifier")
    def test_refuse_parallel(self):
        with patch.object(a,"launch",return_value=0),patch.object(a.sp,"run",return_value=Mock(returncode=1)),patch.object(sys.stdin,"isatty",return_value=True):
            with self.assertRaisesRegex(a.Problem,"Swift"):
                a.install()
