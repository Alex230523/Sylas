"""Agent des voyages : dossiers temporaires et réponses simulées. Ni Trousseau, ni réseau, ni iCloud."""
import os
from pathlib import Path
import tempfile
import unittest

import agent

CONFIG = {"host": "sylas.example.test", "token": "sylas_cap_exemple"}
NOW = 1_800_000_000


class Folder(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self.tmp.name)
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, name, text="Name,Latitude\nPort Fictif,1\n", age=3600):
        path = self.folder / name
        path.write_bytes(text if isinstance(text, bytes) else text.encode())
        os.utime(path, (NOW - age, NOW - age))
        return path

    def sender(self, status, message=""):
        def send(host, token, body):
            self.calls.append((host, token, body))
            return status, message
        return send

    def twice(self, status=201, message=""):
        """Deux passages : le premier relève les signatures, le second envoie ce qui n'a pas bougé."""
        first = agent.one_pass(self.folder, CONFIG, {}, NOW, self.sender(status, message))
        return first, agent.one_pass(self.folder, CONFIG, first, NOW + 30, self.sender(status, message))

    def names(self, kind):
        return sorted(p.name for p in (self.folder / kind).glob("*/*")) if (self.folder / kind).exists() else []

    def test_un_fichier_attend_d_etre_stable_puis_part_et_est_range(self):
        self.put("userPins.csv")
        first, second = self.twice()
        self.assertEqual((first["sent"], first["waiting"]), (0, 1))
        self.assertEqual((second["sent"], second["waiting"], second["state"]), (1, 0, "ok"))
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0][2], {"files": [{"name": "userPins.csv", "text": "Name,Latitude\nPort Fictif,1\n"}]})
        self.assertEqual(self.names(agent.DONE), ["userPins.csv"])
        self.assertFalse((self.folder / "userPins.csv").exists())

    def test_un_fichier_encore_en_ecriture_n_est_pas_envoye(self):
        self.put("userPins.csv")
        first = agent.one_pass(self.folder, CONFIG, {}, NOW, self.sender(201))
        self.put("userPins.csv", "Name,Latitude\nPort Fictif,1\nCap Fictif,2\n", age=-25)
        second = agent.one_pass(self.folder, CONFIG, first, NOW + 30, self.sender(201))
        self.assertEqual((second["sent"], second["waiting"]), (0, 1))
        # Stable depuis le passage précédent, mais trop récent : on attend encore.
        third = agent.one_pass(self.folder, CONFIG, second, NOW + 35, self.sender(201))
        self.assertEqual(third["sent"], 0)
        self.assertEqual(self.calls, [])

    def test_un_fichier_pas_encore_descendu_d_icloud_compte_comme_en_attente(self):
        self.put(".userTrips.csv.icloud", "x")
        _, second = self.twice()
        self.assertEqual((second["sent"], second["waiting"]), (0, 1))
        self.assertEqual(self.calls, [])

    def test_ce_qui_n_est_pas_un_csv_du_dossier_est_ignore(self):
        self.put("notes.txt")
        self.put(".DS_Store")
        (self.folder / "Sous-dossier").mkdir()
        self.put("Sous-dossier/userPins.csv")
        outside = Path(self.tmp.name + "-dehors.csv")
        outside.write_text("secret")
        self.addCleanup(outside.unlink)
        os.symlink(outside, self.folder / "lien.csv")
        _, second = self.twice()
        self.assertEqual((second["sent"], second["waiting"], second["errors"]), (0, 0, 0))
        self.assertEqual(self.calls, [])

    def test_un_refus_de_sylas_range_dans_erreurs_sans_reessai(self):
        self.put("autre.csv")
        _, second = self.twice(400, "aucun de ces fichiers n'est un export Pin Traveler")
        self.assertEqual((second["errors"], second["state"]), (1, "refused"))
        self.assertEqual(self.names(agent.ERRORS), ["autre.csv"])
        third = agent.one_pass(self.folder, CONFIG, second, NOW + 60, self.sender(400))
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(third["state"], "ok")

    def test_sylas_injoignable_suspendu_ou_jeton_refuse_laisse_les_fichiers_en_place(self):
        for status, state in ((0, "unreachable"), (401, "token"), (409, "paused"), (503, "sylas_error"), (429, "sylas_error")):
            with self.subTest(status=status):
                path = self.put("userPins.csv")
                _, second = self.twice(status)
                self.assertEqual((second["state"], second["sent"], second["waiting"]), (state, 0, 1))
                self.assertTrue(path.exists())
                # Le passage suivant réessaie, et réussit quand SYLAS répond.
                third = agent.one_pass(self.folder, CONFIG, second, NOW + 60, self.sender(200))
                self.assertEqual(third["sent"], 1)

    def test_un_fichier_trop_gros_ou_illisible_va_dans_erreurs_sans_etre_envoye(self):
        self.put("gros.csv", b"a" * (agent.MAX_BYTES + 1))
        self.put("binaire.csv", b"\xff\xfe\x00\x01")
        _, second = self.twice()
        self.assertEqual(self.calls, [])
        self.assertEqual(self.names(agent.ERRORS), ["binaire.csv", "gros.csv"])
        self.assertEqual(second["state"], "refused")

    def test_au_dela_de_six_fichiers_plusieurs_envois(self):
        for i in range(8):
            self.put("export-%d.csv" % i)
        _, second = self.twice()
        self.assertEqual([len(c[2]["files"]) for c in self.calls], [6, 2])
        self.assertEqual(second["sent"], 8)

    def test_un_fichier_avec_bom_part_sans_bom(self):
        self.put("userPins.csv", b"\xef\xbb\xbfName\nPort Fictif\n")
        self.twice()
        self.assertEqual(self.calls[0][2]["files"][0]["text"], "Name\nPort Fictif\n")

    def test_deux_rangements_la_meme_seconde_ne_s_ecrasent_pas(self):
        a = self.put("userPins.csv", "a")
        agent.put_away([a], self.folder, agent.DONE, NOW)
        b = self.put("userPins.csv", "b")
        agent.put_away([b], self.folder, agent.DONE, NOW)
        self.assertEqual(sorted(p.read_text() for p in (self.folder / agent.DONE).glob("*/userPins.csv")), ["a", "b"])

    def test_l_etat_ne_porte_ni_jeton_ni_contenu_ni_nom_apres_envoi(self):
        self.put("userPins.csv", "Name\nLieu Tres Prive\n")
        _, second = self.twice()
        text = repr(second) + agent.summary(second)
        for secret in ("sylas_cap_exemple", "Lieu Tres Prive", "userPins"):
            self.assertNotIn(secret, text)

    def test_dossier_absent_rien_a_faire(self):
        state = agent.one_pass(self.folder / "absent", CONFIG, {}, NOW, self.sender(201))
        self.assertEqual((state["state"], state["sent"], state["waiting"]), ("ok", 0, 0))

    def test_resume_lisible(self):
        self.assertIn("jamais", agent.summary({}))
        self.assertIn("suspendu", agent.summary({"at": NOW, "state": "paused", "waiting": 2}))


if __name__ == "__main__":
    unittest.main()
