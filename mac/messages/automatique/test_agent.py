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
        self.payloads=[]
        self.received=[]
        self.routes=[]
        self.reports=[]
        def request(host,route,token,body=None):
            if host:
                if body.get("check"): return {"ok":True}
                if "status" in body:
                    self.reports.append(body["status"])
                    return {"ok":True}
                self.sent.extend(body["items"])
                self.payloads.append(body)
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
        # Contrat 2 : les deux sens et les groupes sont relevés ; un autre compte, jamais.
        self.received=[item,dict(item,chatID="group",id="2"),dict(item,isSender=True,id="3"),
                       dict(item,accountID="other",id="4"),dict(item,type="IMAGE",id="5")]
        self.sync()
        recent=[p for p in self.payloads if not p["backfill"]]
        self.assertEqual(sorted(i["id"] for p in recent for i in p["items"]),["1","2","3","5"])
        self.assertEqual({p["version"] for p in self.payloads},{2})
        self.assertIn(dict(id="group",type="group"),[c for p in recent for c in p["chats"]])
        self.assertTrue(any(i["outgoing"] for p in recent for i in p["items"]))
        # Les archives passent ensuite, sans notification, jusqu'au début de ce que Beeper restitue.
        self.assertTrue(self.payloads[-1]["archiveComplete"])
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
    def test_report(self):
        self.sync()
        self.assertEqual(len(self.reports),1)
        report=self.reports[0]
        self.assertEqual(report["version"],a.VERSION)
        self.assertEqual([(r["platform"],r["state"],r["added"]) for r in report["accounts"]],[("Messenger","ok",0)])
        self.assertNotIn("demo",json.dumps(report))
    def test_rewind(self):
        from datetime import datetime, timedelta, timezone
        now=datetime(2026,12,31,12,0,tzinfo=timezone.utc)
        cfg={"since":"2026-12-30T00:00:00.000Z"}
        state={"accounts":{"k":{"cursor":"2026-12-31T11:58:00.000Z"}}}
        # Une valeur inattendue (texte, zéro, plus de trois jours, booléen) ne touche à rien.
        for bad in (None,"24",0,-3,73,True,1.5):
            self.assertFalse(a.rewind(self.m,cfg,state,bad,now))
        self.assertEqual(state["accounts"]["k"]["cursor"],"2026-12-31T11:58:00.000Z")
        self.assertTrue(a.rewind(self.m,cfg,state,6,now))
        self.assertEqual(state["accounts"]["k"]["cursor"],"2026-12-31T06:00:00.000Z")
        # Jamais avant le début de la relève, et jamais vers l'avant.
        self.assertTrue(a.rewind(self.m,cfg,state,72,now))
        self.assertEqual(state["accounts"]["k"]["cursor"],"2026-12-30T00:00:00.000Z")
        self.assertFalse(a.rewind(self.m,cfg,state,6,now))
    def test_report_states(self):
        self.accounts.clear()
        self.sync()
        self.assertEqual(self.reports[-1]["accounts"][0]["state"],"disconnected")
        for text,state in [("Beeper · HTTP 401. Vérifie le jeton et sa portée.","beeper_error"),("SYLAS · HTTP 500.","sylas_error"),
                           ("Rattrapage en cours","catching_up"),("contenu inattendu","error")]:
            self.assertEqual(a.account_state(text),state)
    def test_report_old_server(self):
        request=self.m.request
        def old(host,route,token,body=None):
            if host and "status" in body: raise self.m.Failure("SYLAS · HTTP 400.")
            return request(host,route,token,body)
        self.m.request=old
        self.assertEqual(self.sync()["status"],"À jour")
        self.assertEqual(b.status(),"1/1 comptes à jour")
    def test_report_without_files_for_an_older_server(self):
        self.cfg.update(write=True,send={"demo":True})
        request=self.m.request
        def old(host,route,token,body=None):
            if host and "status" in body and any("files" in r for r in body["status"]["accounts"]):
                err=self.m.Failure("SYLAS · HTTP 400."); err.status=400
                raise err
            return request(host,route,token,body)
        self.m.request=old
        self.sync()
        self.assertIs(self.reports[-1]["accounts"][0]["send"],True)
        self.assertNotIn("files",self.reports[-1]["accounts"][0])
    def test_missing_repository(self):
        def gone(): raise self.m.Failure("Domaine SYLAS absent de deploy/.env.")
        self.m.domain=gone
        self.assertEqual(self.sync()["status"],"À jour")
    def test_trusted_repository_version(self):
        # Modifier releve.py demande de relire la nouvelle version et d'ajouter son empreinte à TRUSTED.
        self.assertIn(a.fingerprint(a.REPO_SOURCE.read_bytes()),a.TRUSTED)
    def test_missing_installed_copy(self):
        a.SOURCE.unlink()
        with self.assertRaisesRegex(a.Problem,"update"): a.load_source()
    def test_update_keeps_configuration(self):
        a.SOURCE.unlink()
        a.PLIST.write_bytes(b"")
        progress=self.base/"progression.json"
        progress.write_text("{}")
        calls=[]
        with patch.object(a,"launch",side_effect=lambda *cmd: calls.append(cmd) or 0),patch.object(a,"keychain") as keychain,patch.object(time,"sleep"),contextlib.redirect_stdout(io.StringIO()):
            a.update()
        keychain.assert_not_called()
        self.assertIn(a.fingerprint(a.SOURCE.read_bytes()),a.TRUSTED)
        self.assertEqual(progress.read_text(),"{}")
        self.assertTrue((self.base/"agent.py").exists())
        self.assertIn(("kickstart",a.GUI+"/"+a.LABEL),calls)
    def test_update_requires_install(self):
        with patch.object(a,"launch",return_value=1):
            with self.assertRaisesRegex(a.Problem,"install"): a.update()
    def test_replace_token_keeps_everything_else(self):
        cfg=dict(self.cfg,sylas="sylas_cap_ancien",beeper="beeper-fictif")
        store={"value":cfg}
        def keychain(action,value=None):
            if action=="save": store["value"]=value
            return store["value"]
        checked=[]
        request=self.m.request
        def check(host,route,token,body=None):
            if host: checked.append(token)
            return request(host,route,token,body)
        self.m.request=check
        with patch.object(a,"keychain",side_effect=keychain),patch.object(a,"load_source",return_value=self.m),patch.object(sys.stdin,"isatty",return_value=True),patch.object(a,"getpass",return_value="sylas_cap_nouveau"),contextlib.redirect_stdout(io.StringIO()):
            a.replace_token()
        self.assertEqual(checked,["sylas_cap_nouveau"])
        self.assertEqual(store["value"],dict(cfg,sylas="sylas_cap_nouveau"))
    def test_replace_token_refuses_same_or_foreign(self):
        cfg=dict(self.cfg,sylas="sylas_cap_ancien")
        for value in ("sylas_cap_ancien","beeper-123"):
            with patch.object(a,"keychain",return_value=cfg),patch.object(a,"load_source",return_value=self.m),patch.object(sys.stdin,"isatty",return_value=True),patch.object(a,"getpass",return_value=value),contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(a.Problem): a.replace_token()
    def test_send_declared_only_when_every_account_passed(self):
        self.cfg.update(selected={"demo":"Messenger","deux":"Messenger"},write=True,send={"demo":True})
        self.accounts.append(dict(network="messenger",accountID="deux"))
        self.sync()
        self.assertFalse(any("send" in r for r in self.reports[-1]["accounts"]))
        self.cfg["send"]["deux"]=False
        self.sync()
        self.assertTrue(all(r["send"] is True and r["files"] is True for r in self.reports[-1]["accounts"]))
        self.cfg["write"]=False
        self.sync()
        self.assertFalse(any("send" in r for r in self.reports[-1]["accounts"]))
    def test_watch(self):
        self.m.push_sends=Mock(return_value=0)
        self.m.push_reads=Mock(return_value=0)
        self.m.push_media=Mock(return_value=0)
        with patch.object(time,"sleep"),patch.object(time,"monotonic",side_effect=[0,50,95]*2):
            a.watch(self.m,self.cfg,0)
            # Sans écriture : seulement les fichiers demandés, qui se lisent.
            self.m.push_sends.assert_not_called()
            self.assertEqual(self.m.push_media.call_count,3)
            a.watch(self.m,dict(self.cfg,write=True),0)
        self.assertEqual(self.m.push_sends.call_count,3)
        self.m.push_sends.side_effect=self.m.Failure("SYLAS · HTTP 404.")
        self.m.push_media.side_effect=self.m.Failure("SYLAS · HTTP 404.")
        a.watch(self.m,dict(self.cfg,write=True),0)
    def writing(self,answers,outcome):
        store={"value":dict(self.cfg,beeper="ancien",sylas="sylas_cap_x")}
        def keychain(action,value=None):
            if action=="save": store["value"]=value
            return store["value"]
        def request(host,route,token,body=None):
            self.assertIsNone(host)
            self.assertEqual(token,"nouveau")
            if route=="/v1/accounts": return self.accounts
            return dict(items=[dict(accountID="demo",id="c1",title="Moi",type="single"),dict(accountID="demo",id="c2",title="Groupe",type="group")])
        self.m.request=request
        self.m.deliver=Mock(return_value=outcome)
        out=io.StringIO()
        with patch.object(a,"keychain",side_effect=keychain),patch.object(a,"load_source",return_value=self.m),patch.object(sys.stdin,"isatty",return_value=True),patch.object(a,"getpass",return_value="nouveau"),patch("builtins.input",side_effect=answers),contextlib.redirect_stdout(out):
            a.enable_writing()
        self.assertNotIn("nouveau",out.getvalue())
        return store["value"]
    def test_enable_writing(self):
        saved=self.writing(["moi","oui"],dict(outcome="sent",text=a.TRIAL))
        self.assertEqual((saved["beeper"],saved["write"],saved["send"],saved["sylas"]),("nouveau",True,{"demo":True},"sylas_cap_x"))
        self.m.deliver.assert_called_once_with("nouveau","c1","Essai d'envoi depuis SYLAS : 2\\*3\\*4")
    def test_enable_writing_without_proof(self):
        # Pas d'essai, « non », groupe, ou issue incertaine : les lectures seulement.
        self.assertEqual(self.writing([""],None)["send"],{})
        self.assertEqual(self.writing(["moi","non","groupe",""],None)["send"],{})
        self.m.deliver.assert_not_called()
        self.assertEqual(self.writing(["moi","oui"],dict(outcome="uncertain",error="delai"))["send"],{})
        self.assertEqual(self.writing(["moi","oui"],dict(outcome="sent",text="2\\*3"))["send"],{"demo":False})
    def test_enable_writing_wrong_account(self):
        self.accounts.clear()
        with self.assertRaisesRegex(a.Problem,"Rien n’a changé"): self.writing([],None)
    def test_disable_writing(self):
        store={}
        with patch.object(a,"keychain",side_effect=lambda action,value=None: store.update(value) if action=="save" else dict(self.cfg,write=True,send={"demo":True})),contextlib.redirect_stdout(io.StringIO()):
            a.disable_writing()
        self.assertEqual((store["write"],store["send"]),(False,{}))
    def test_refuse_parallel(self):
        with patch.object(a,"launch",return_value=0),patch.object(a.sp,"run",return_value=Mock(returncode=1)),patch.object(sys.stdin,"isatty",return_value=True):
            with self.assertRaisesRegex(a.Problem,"Swift"):
                a.install()
