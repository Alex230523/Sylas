"""Lanceur local de la relève SYLAS. Aucun secret en argument ou dans les journaux.

Version 2 (intégration du 19/12/2026) : le service charge sa propre copie de releve.py, installée
avec lui, et plus celle du dépôt. Une mise à jour de SYLAS sur le Mac ne l'arrête donc plus ; il
change de version seulement par « agent.py update », qui garde le Trousseau et la progression.
Après chaque passage, il envoie à SYLAS un bilan fermé (réseau, état, heure, nombre d'ajouts).
"""
import types
import base64
import ctypes as ct
import fcntl
from getpass import getpass
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import ssl
import subprocess as sp
import sys
import time

HOME = Path.home()
ROOT = HOME / "Sylas/app"
# Le releve.py lu par domain() pour retrouver deploy/.env (même chemin qu'en version 1).
DOMAIN_SOURCE = ROOT / "mac/messages/releve.py"
BASE = HOME / "Library/Application Support/SYLAS-Relève"
LABEL = "local.sylas.releve"
PLIST = HOME / "Library/LaunchAgents" / (LABEL + ".plist")
GUI = "gui/" + str(os.getuid())
STATUS = BASE / "etat.json"
SOURCE = BASE / "releve.py"
CA = BASE / "racines.pem"
HERE = Path(__file__).resolve().parent
# La version à installer : celle du dépôt d'où l'on lance install ou update.
REPO_SOURCE = HERE.parent / "releve.py"
CHROME = HOME / "Library/Application Support/Google/Chrome/NativeMessagingHosts/local.sylas.etat.json"
PYTHON = "/usr/bin/python3"
KEY = b"SYLAS - Releve Beeper"
ACCOUNT = b"messages-v1"
VERSION = "2.0"
# Versions de releve.py relues et validées avec cet agent (empreinte → version). On n'en ajoute une
# qu'après relecture, dans une pull request : test_agent.py échoue si la version du dépôt n'y est pas.
TRUSTED = {"609c21f40c5243e689a1b5a38eab788c65e63335a4cb34658eb1bd4dc60a1793": "1.0",
           # 2.0 (21/12/2026, Communication V7) : contrat 2, deux sens, groupes, pièces jointes décrites, archives.
           "11e3fb55380853b4020c0d526d359aaf19a567b9671b3d4688d610ecbf658897": "2.0"}
REQUIRED = ("Failure", "request", "domain", "configure", "load_state", "cycle", "summary", "stamp")
FILES = ("agent.py", "badge.js", "bridge.py", "public.key", "background.js")


class Problem(Exception):
    pass


def write(path, data, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp-" + str(os.getpid()))
    with tmp.open("xb") as f:
        f.write(data)
    tmp.chmod(mode)
    tmp.replace(path)


def keychain(action, value=None):
    # Aucun appel à une commande qui exposerait les jetons dans la liste des processus.
    sec = ct.CDLL("/System/Library/Frameworks/Security.framework/Security")
    cf = ct.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
    item, ptr, size = ct.c_void_p(), ct.c_void_p(), ct.c_uint32()
    args = (None, len(KEY), KEY, len(ACCOUNT), ACCOUNT)
    rc = sec.SecKeychainFindGenericPassword(*args, ct.byref(size), ct.byref(ptr), ct.byref(item))
    try:
        if rc == -25300 and action == "delete":
            return
        if rc not in (0, -25300):
            raise Problem("Accès au Trousseau refusé (%d)." % rc)
        if action == "read":
            if rc:
                raise Problem("Configuration absente du Trousseau.")
            return json.loads(ct.string_at(ptr, size.value))
        if action == "delete":
            rc = sec.SecKeychainItemDelete(item)
        elif action == "save":
            raw = json.dumps(value).encode()
            if rc == -25300:
                rc = sec.SecKeychainAddGenericPassword(*args, len(raw), raw, None)
            else:
                rc = sec.SecKeychainItemModifyAttributesAndData(item, None, len(raw), raw)
        if rc:
            raise Problem("Erreur du Trousseau (%d)." % rc)
    finally:
        if ptr:
            sec.SecKeychainItemFreeContent(None, ptr)
        if item:
            cf.CFRelease(item)


def refresh():
    data = sp.check_output(["/usr/bin/security", "find-certificate", "-a", "-p",
                            "/System/Library/Keychains/SystemRootCertificates.keychain"])
    ssl.create_default_context(cadata=data.decode("ascii"))
    write(CA, data)
    os.environ["SSL_CERT_FILE"] = str(CA)


def fingerprint(data):
    return hashlib.sha256(data.replace(b"\r\n",b"\n").rstrip()).hexdigest()


def load_source(path=None):
    path = path or SOURCE
    try:
        data = path.read_bytes().replace(b"\r\n",b"\n").rstrip()
    except FileNotFoundError:
        raise Problem("releve.py absent · lance agent.py update depuis le dépôt") from None
    # Le code n'est exécuté qu'après la vérification : une copie modifiée ne tourne jamais.
    if fingerprint(data) not in TRUSTED:
        raise Problem("Version de releve.py non validée pour cet agent · vérifier avant activation")
    module = types.ModuleType("sylas_releve")
    # domain() lit deploy/.env à côté du dépôt, comme en version 1.
    module.__file__ = str(DOMAIN_SOURCE)
    exec(compile(data, str(path), "exec"), module.__dict__)
    if any(not hasattr(module, name) for name in REQUIRED):
        raise Problem("releve.py incomplet pour cet agent")
    return module


def report(message):
    write(STATUS, json.dumps(dict(message=message, time=int(time.time()))).encode())


def read_status():
    try:
        state = json.loads(STATUS.read_text())
        age = int(time.time()) - state["time"]
        if age > 360 or age < 0:
            return "État ancien · vérifier la relève"
        return state["message"]
    except Exception:
        return "Aucun état récent"


def account_state(text):
    # Une liste fermée : aucun texte venu de Beeper ou d'un message n'est transmis à SYLAS.
    if text == "À jour":
        return "ok"
    if text == "Rattrapage en cours":
        return "catching_up"
    if text.startswith("Compte déconnecté"):
        return "disconnected"
    if text.startswith("Beeper"):
        return "beeper_error"
    if text.startswith("SYLAS") or text.startswith("Réponse SYLAS"):
        return "sylas_error"
    return "error"


def send_report(module, config, rows):
    status = dict(version=VERSION, accounts=[dict(platform=row["name"], state=account_state(row.get("status", "")),
                                                  checked=row["checked"], added=int(row.get("added", 0))) for row in rows])
    try:
        module.request(config["host"], "/api/capture/messages", config["sylas"], {"status": status})
    except module.Failure:
        # Un SYLAS plus ancien ne connaît pas le bilan : la relève, elle, a déjà eu lieu.
        pass


def synchronize(module, config):
    try:
        host = module.domain()
    except (module.Failure, OSError):
        # Dépôt déplacé ou deploy/.env absent : le domaine du Trousseau, vérifié à l'installation, fait foi.
        host = None
    if host is not None and host != config["host"]:
        raise Problem("Domaine modifié · vérifier la configuration")
    try:
        result = module.request(config["host"], "/api/capture/messages", config["sylas"], {"check":True})
        if not isinstance(result,dict) or result.get("ok") is not True:
            raise Problem("Vérification SYLAS refusée")
        path = BASE / "progression.json"
        state = module.load_state(path, config)
        module.cycle(config, state, path)
    except module.Failure as error:
        raise Problem(str(error)) from None
    rows = list(state["accounts"].values())
    if not rows or len(rows) != len(config["selected"]):
        raise Problem("État des comptes incomplet")
    send_report(module, config, rows)
    done = sum(row["status"] == "À jour" for row in rows)
    msg = "%d/%d comptes à jour" % (done, len(rows))
    if any(row["status"] == "Rattrapage en cours" for row in rows):
        msg += " · rattrapage"
    report(msg)


def worker():
    refresh()
    module = load_source()
    config = keychain("read")
    synchronize(module, config)


def launch(*args):
    return sp.run(["/bin/launchctl", *args], stdout=sp.DEVNULL, stderr=sp.DEVNULL).returncode


def stop():
    if launch("print", GUI + "/" + LABEL) == 0:
        if launch("bootout", GUI + "/" + LABEL):
            raise Problem("Impossible d’arrêter le service existant.")
    if PLIST.exists():
        PLIST.unlink()


def install():
    if not sys.stdin.isatty():
        raise Problem("Ouvre un Terminal interactif.")
    if sp.run(["/usr/bin/pgrep", "-f", r"(^|[ /])releve[.]py( |$)"], stdout=sp.DEVNULL).returncode == 0:
        raise Problem("Arrête la relève manuelle avec Ctrl+C puis recommence.")
    if launch("print", GUI + "/be.sylas.messages.releve") == 0:
        raise Problem("Suspends d’abord la relève Swift avec service.sh pause.")
    module = load_source(REPO_SOURCE)
    refresh()
    host = module.domain()
    if not re.fullmatch(r"[a-z0-9-]+[.][a-z0-9-]+[.]ts[.]net", host):
        raise Problem("Domaine Tailscale attendu.")
    print("Destination HTTPS :", host)
    if input("Vérifie ton domaine SYLAS. Continuer (oui) ? ").strip() != "oui":
        raise Problem("Annulé.")
    try:
        captured = module.configure(host)
    except module.Failure as exc:
        raise Problem(str(exc)) from None
    copy_files()
    stop()
    keychain("save", captured)
    if keychain("read") != captured:
        raise Problem("Vérification du Trousseau impossible.")
    job = dict(Label=LABEL, ProgramArguments=[PYTHON, "-I", str(BASE/"agent.py"), "run"],
               RunAtLoad=True, StartInterval=120, ThrottleInterval=30, Umask=0o077,
               StandardOutPath="/dev/null", StandardErrorPath="/dev/null")
    write(PLIST, plistlib.dumps(job))
    report("Démarrage demandé")
    if launch("bootstrap", GUI, str(PLIST)):
        raise Problem("Démarrage refusé par macOS. Vérifie les éléments en arrière-plan.")
    print("Agent chargé. Garde Beeper, Docker et Tailscale actifs.")
    print("Vérification de la première relève…")
    for _ in range(25):
        time.sleep(1)
        if read_status() not in ("Démarrage demandé", "Connexion en cours"):
            break
    print(read_status())


def copy_files():
    write(SOURCE, REPO_SOURCE.read_bytes())
    for name in FILES:
        write(BASE / name, (HERE / ("public.b64" if name == "public.key" else name)).read_bytes(), 0o700 if name == "bridge.py" else 0o600)


def update():
    """Passe le service installé à la version du dépôt sans toucher au Trousseau ni à la progression."""
    if not PLIST.exists() or launch("print", GUI + "/" + LABEL):
        raise Problem("Agent non installé · utilise install.")
    load_source(REPO_SOURCE)
    with (BASE/"verrou").open("a") as lock:
        # Attend la fin d'un passage en cours : jamais deux versions en même temps.
        fcntl.flock(lock, fcntl.LOCK_EX)
        copy_files()
        report("Mise à jour installée")
    launch("kickstart", GUI + "/" + LABEL)
    print("Agent", VERSION, "installé. Vérification du passage…")
    for _ in range(25):
        time.sleep(1)
        if read_status() != "Mise à jour installée":
            break
    print(read_status())


def replace_token():
    """Remplace le seul jeton SYLAS (après une fuite) : comptes, Beeper, date de départ et progression restent."""
    if not sys.stdin.isatty():
        raise Problem("Ouvre un Terminal interactif.")
    config = keychain("read")
    module = load_source()
    print("Crée d'abord un nouveau jeton « Messages » dans SYLAS (Réglages → Raccourcis iOS). La frappe est invisible.")
    token = getpass("Nouveau jeton SYLAS de portée Messages : ").strip()
    if not token.startswith("sylas_cap_") or token == config["sylas"]:
        raise Problem("Jeton refusé : il doit venir de SYLAS et être différent de l’actuel.")
    try:
        check = module.request(config["host"], "/api/capture/messages", token, {"check": True})
    except module.Failure as exc:
        raise Problem(str(exc)) from None
    if not isinstance(check, dict) or check.get("ok") is not True:
        raise Problem("Vérification du nouveau jeton impossible.")
    with (BASE/"verrou").open("a") as lock:
        # Pas de passage pendant l'échange : il partirait avec l'ancien jeton.
        fcntl.flock(lock, fcntl.LOCK_EX)
        keychain("save", dict(config, sylas=token))
        if keychain("read").get("sylas") != token:
            raise Problem("Vérification du Trousseau impossible.")
    print("Nouveau jeton enregistré dans le Trousseau. Révoque maintenant l’ancien dans SYLAS (Réglages → Raccourcis iOS).")


def extension():
    cfg = keychain("read")
    origin = "https://" + cfg["host"] + "/*"
    key = (BASE/"public.key").read_text().strip()
    digest = hashlib.sha256(base64.b64decode(key)).hexdigest()[:32]
    ident = "".join(chr(97+int(v,16)) for v in digest)
    folder = BASE/"Extension"
    manifest = dict(manifest_version=3, name="SYLAS · relève locale", version="1.0", key=key,
                    permissions=["nativeMessaging"], background={"service_worker":"background.js"},
                    content_scripts=[dict(matches=[origin], js=["badge.js"])])
    native = dict(name="local.sylas.etat", description="État de la relève SYLAS", type="stdio",
                  path=str(BASE/"bridge.py"), allowed_origins=["chrome-extension://"+ident+"/"])
    for name in ("badge.js", "background.js"):
        write(folder/name, (BASE/name).read_bytes())
    write(folder/"manifest.json", json.dumps(manifest).encode())
    write(CHROME, json.dumps(native).encode())
    sp.run(["/usr/bin/open", "-R", str(folder)])
    print("Dans chrome://extensions, charge le dossier Extension sélectionné dans le Finder.")


def main(action):
    if action == "version":
        try:
            print("Agent", VERSION, "· releve.py", TRUSTED[fingerprint(SOURCE.read_bytes())])
        except (OSError, KeyError):
            print("Agent", VERSION, "· releve.py à installer")
        return
    if action == "status":
        print(read_status() if sys.platform != "darwin" or launch("print", GUI + "/" + LABEL) == 0 else "Agent non chargé")
        try:
            state = json.loads((BASE/"progression.json").read_text())
            load_source().summary(state)
        except Exception:
            pass
        return
    if sys.platform != "darwin" or os.getuid() == 0:
        raise Problem("Utilise ta session macOS habituelle, sans sudo.")
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.umask(0o077)
    if action == "run":
        lock = (BASE/"verrou").open("a")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            worker()
        except Problem as exc:
            report(str(exc))
        except ssl.SSLError:
            report("Certificat à vérifier")
        except (Exception, SystemExit):
            report("Relève interrompue · nouvelle tentative")

    elif action == "install":
        install()
    elif action == "update":
        update()
    elif action == "token":
        refresh()
        replace_token()
    elif action == "badge":
        extension()
    elif action == "remove":
        stop()
        keychain("delete")
        if CHROME.exists():
            CHROME.unlink()
        for name in ("agent.py","releve.py","bridge.py","public.key","badge.js","background.js","verrou","progression.json","racines.pem","etat.json",
                     "Extension/manifest.json","Extension/badge.js","Extension/background.js"):
            path = BASE/name
            if path.exists():
                path.unlink()
        print("Agent et entrée du Trousseau supprimés. Retire aussi l’extension de Chrome si installée.")
    else:
        raise Problem("Commande attendue : install, update, token, status, version, badge ou remove.")


if __name__ == "__main__":
    try:
        main(sys.argv[1] if len(sys.argv)==2 else "status")
    except Problem as exc:
        sys.exit(str(exc))
    except KeyboardInterrupt:
        sys.exit("Annulé.")
    except Exception as exc:
        sys.exit("Échec : " + type(exc).__name__ + ". Aucun détail sensible affiché.")
