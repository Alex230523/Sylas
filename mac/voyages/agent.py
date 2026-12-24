"""Dossier surveillé des voyages : dépose dans SYLAS les exports Pin Traveler qu'Alex a mis dans iCloud Drive.

Ce que fait un passage : il lit les fichiers .csv posés dans « iCloud Drive/SYLAS/Imports/PinTraveler/ », attend
qu'ils soient entièrement arrivés, les envoie à SYLAS en HTTPS avec un jeton de portée « Voyages » (dépôt
uniquement), puis les range dans « Traités » ou « Erreurs ». SYLAS n'importe rien seul : le dépôt attend la
validation d'Alex dans Voyages → Sources et imports.

Ce qu'il ne fait pas : il ne lit rien d'autre dans iCloud, ne supprime aucun fichier, ne contacte jamais Pin
Traveler, et n'écrit ni jeton ni contenu dans son état ou ses journaux. Le conteneur Docker n'a aucun accès à
iCloud : c'est ce service du Mac qui pousse.
"""
import ctypes as ct
from getpass import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess as sp
import sys
import time

HOME = Path.home()
FOLDER = HOME / "Library/Mobile Documents/com~apple~CloudDocs/SYLAS/Imports/PinTraveler"
DONE = "Traités"
ERRORS = "Erreurs"
BASE = HOME / "Library/Application Support/SYLAS-Voyages"
STATE = BASE / "etat.json"
LABEL = "local.sylas.voyages"
PLIST = HOME / "Library/LaunchAgents" / (LABEL + ".plist")
GUI = "gui/" + str(os.getuid())
PYTHON = "/usr/bin/python3"
KEY = b"SYLAS - Voyages"
ACCOUNT = b"voyages-v1"
VERSION = "1.0"
PATH = "/api/capture/voyages"
# Les mêmes bornes que SYLAS : au-delà, le fichier va dans « Erreurs » sans être envoyé.
MAX_FILES = 6
MAX_BYTES = 8 * 1024 * 1024
# Un fichier est « arrivé » quand sa taille et sa date n'ont pas bougé depuis ce délai (iCloud écrit par morceaux).
SETTLE = 20
# Un passage lancé par l'arrivée d'un fichier attend qu'il soit stable, au plus ce temps ; sinon le suivant le prendra.
WAIT = 90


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
    # Aucun appel à une commande qui exposerait le jeton dans la liste des processus.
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
                raise Problem("Configuration absente du Trousseau · lance agent.py install.")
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


def post(host, token, body):
    """Envoie un dépôt. Rend (code HTTP, message de SYLAS) ; 0 quand SYLAS est injoignable. Ni proxy ni redirection."""
    conn = http.client.HTTPSConnection(host, timeout=60)
    try:
        conn.request("POST", PATH, json.dumps(body, ensure_ascii=False).encode(),
                     {"Authorization": "Bearer " + token, "Content-Type": "application/json", "Accept": "application/json"})
        res = conn.getresponse()
        raw = res.read(100000)
        try:
            data = json.loads(raw)
            message = data.get("message") or (data.get("error") or {}).get("message") or ""
        except (ValueError, AttributeError):
            message = ""
        return res.status, str(message)[:200]
    except (OSError, http.client.HTTPException):
        return 0, ""
    finally:
        conn.close()


def scan(folder, now, seen):
    """Trie le dossier : (prêts, en attente, refusés, signatures). Ne lit aucun contenu, ne suit aucun lien.

    `seen` est la signature (taille, date) de chaque fichier au passage précédent : un fichier n'est prêt que s'il
    n'a pas bougé depuis, et depuis au moins SETTLE secondes.
    """
    ready, waiting, refused, marks = [], 0, [], {}
    try:
        entries = sorted(os.scandir(folder), key=lambda e: e.name)
    except FileNotFoundError:
        return ready, waiting, refused, marks
    for entry in entries:
        name = entry.name
        # « .nom.csv.icloud » : le fichier existe dans iCloud mais n'est pas encore descendu sur ce Mac.
        if name.startswith(".") and name.endswith(".csv.icloud"):
            waiting += 1
            continue
        if name.startswith(".") or not name.lower().endswith(".csv"):
            continue
        if entry.is_symlink() or not entry.is_file(follow_symlinks=False):
            continue
        info = entry.stat(follow_symlinks=False)
        if info.st_size > MAX_BYTES:
            refused.append(Path(entry.path))
            continue
        mark = [info.st_size, int(info.st_mtime)]
        marks[name] = mark
        if seen.get(name) == mark and now - info.st_mtime >= SETTLE:
            ready.append(Path(entry.path))
        else:
            waiting += 1
    return ready, waiting, refused, marks


def batches(paths):
    return [paths[i:i + MAX_FILES] for i in range(0, len(paths), MAX_FILES)]


def read_files(paths):
    """Le texte de chaque fichier. Un fichier qui n'est pas du texte UTF-8 est rendu à part : il ira dans « Erreurs »."""
    files, unreadable = [], []
    for path in paths:
        try:
            files.append((path, path.read_bytes().decode("utf-8-sig")))
        except (UnicodeDecodeError, OSError):
            unreadable.append(path)
    return files, unreadable


def verdict(status):
    """Que faire des fichiers après la réponse de SYLAS : les ranger, les écarter, ou les laisser pour réessayer."""
    if 200 <= status < 300:
        return "done"
    # 400, 413, 422 : SYLAS a lu et refuse CES fichiers ; réessayer ne changerait rien.
    if status in (400, 413, 422):
        return "error"
    # Injoignable, jeton refusé (401, 403), surveillance suspendue (409), trop d'envois (429), panne (5xx).
    return "retry"


def put_away(paths, folder, kind, now):
    """Déplace dans « Traités » ou « Erreurs », sous un dossier daté. Jamais de suppression, jamais d'écrasement."""
    stamp = time.strftime("%Y-%m-%d %H%M%S", time.localtime(now))
    target = folder / kind / stamp
    n = 1
    while target.exists():
        n += 1
        target = folder / kind / ("%s (%d)" % (stamp, n))
    target.mkdir(parents=True)
    for path in paths:
        path.rename(target / path.name)


def one_pass(folder, config, state, now, send=post):
    """Un passage. Rend le nouvel état : des comptes, une heure et un état fermé — ni nom de fichier ni contenu."""
    ready, waiting, refused, marks = scan(folder, now, state.get("seen", {}))
    result = {"version": VERSION, "at": int(now), "seen": marks, "waiting": waiting, "sent": 0, "errors": 0, "state": "ok",
              "message": ""}
    if refused:
        put_away(refused, folder, ERRORS, now)
        result["errors"] += len(refused)
    for group in batches(ready):
        files, unreadable = read_files(group)
        if unreadable:
            put_away(unreadable, folder, ERRORS, now)
            result["errors"] += len(unreadable)
        if not files:
            continue
        status, message = send(config["host"], config["token"], {"files": [{"name": p.name, "text": t} for p, t in files]})
        action = verdict(status)
        paths = [p for p, _ in files]
        if action == "done":
            put_away(paths, folder, DONE, now)
            result["sent"] += len(paths)
            for p in paths:
                marks.pop(p.name, None)
        elif action == "error":
            put_away(paths, folder, ERRORS, now)
            result["errors"] += len(paths)
            result["message"] = message
            for p in paths:
                marks.pop(p.name, None)
        else:
            result["state"] = {0: "unreachable", 401: "token", 403: "token", 409: "paused"}.get(status, "sylas_error")
            result["waiting"] += len(paths)
            break
    if result["errors"] and result["state"] == "ok":
        result["state"] = "refused"
    return result


LINES = {"ok": "à jour", "refused": "des fichiers ont été rangés dans « Erreurs »", "unreachable": "SYLAS injoignable, nouvel essai plus tard",
         "token": "jeton refusé · crée un jeton de portée Voyages puis lance agent.py token",
         "paused": "dossier surveillé suspendu dans SYLAS", "sylas_error": "SYLAS a répondu une erreur, nouvel essai plus tard"}


def summary(state):
    when = time.strftime("%d/%m/%Y %H:%M", time.localtime(state.get("at", 0))) if state.get("at") else "jamais"
    line = "Dernier passage : %s · %s · %d envoyé(s), %d en attente, %d en erreur" % (
        when, LINES.get(state.get("state"), "inconnu"), state.get("sent", 0), state.get("waiting", 0), state.get("errors", 0))
    return line + (" · " + state["message"] if state.get("message") else "")


def load_state():
    try:
        data = json.loads(STATE.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def run():
    config = keychain("read")
    state = load_state()
    started = time.time()
    while True:
        state = one_pass(FOLDER, config, state, time.time())
        write(STATE, json.dumps(state, ensure_ascii=False).encode())
        # Un fichier vient d'arriver : on attend qu'il soit stable plutôt que le prochain réveil.
        if not state["waiting"] or state["state"] not in ("ok", "refused") or time.time() - started > WAIT:
            break
        time.sleep(SETTLE / 2)
    print(summary(state))


def domain():
    env = HOME / "Sylas/app/deploy/.env"
    try:
        match = re.search(r"^SYLAS_DOMAIN=([a-zA-Z0-9.-]+)$", env.read_text(), re.M)
    except OSError:
        match = None
    if match:
        return match.group(1)
    host = input("Adresse de SYLAS (sans https://) : ").strip()
    if not re.fullmatch(r"[a-zA-Z0-9.-]+", host):
        raise Problem("Adresse non reconnue.")
    return host


def ask_token():
    if not sys.stdin.isatty():
        raise Problem("Utilise un terminal interactif sur ton Mac.")
    token = getpass("Jeton SYLAS de portée « Voyages » (Réglages → Raccourcis) : ").strip()
    if not token.startswith("sylas_cap_"):
        raise Problem("Ce n'est pas un jeton SYLAS (sylas_cap_…).")
    return token


def launch(*args):
    return sp.run(["/bin/launchctl", *args], capture_output=True, text=True)


def install():
    host = domain()
    keychain("save", {"host": host, "token": ask_token()})
    for name in (DONE, ERRORS):
        (FOLDER / name).mkdir(parents=True, exist_ok=True)
    write(BASE / "agent.py", Path(__file__).read_bytes(), 0o700)
    # Réveil à chaque changement du dossier, et tous les quarts d'heure pour les réessais.
    plist = {"Label": LABEL, "ProgramArguments": [PYTHON, "-I", str(BASE / "agent.py"), "run"], "WatchPaths": [str(FOLDER)],
             "StartInterval": 900, "ThrottleInterval": 30, "RunAtLoad": True, "ProcessType": "Background",
             "StandardOutPath": str(BASE / "journal.txt"), "StandardErrorPath": str(BASE / "journal.txt")}
    launch("bootout", GUI + "/" + LABEL)
    write(PLIST, plistlib.dumps(plist), 0o644)
    done = launch("bootstrap", GUI, str(PLIST))
    if done.returncode:
        raise Problem("Le service n'a pas démarré (launchctl %d)." % done.returncode)
    print("Service installé. Dossier surveillé : " + str(FOLDER))
    print("Dépose-y tes exports Pin Traveler ; ils attendront ta validation dans SYLAS → Voyages → Sources et imports.")


def uninstall():
    launch("bootout", GUI + "/" + LABEL)
    PLIST.unlink(missing_ok=True)
    keychain("delete")
    print("Service retiré, jeton effacé du Trousseau. Le dossier iCloud et ses fichiers sont gardés.")


def main(action):
    if action == "run":
        run()
    elif action == "install":
        install()
    elif action == "uninstall":
        uninstall()
    elif action == "token":
        config = keychain("read")
        keychain("save", {"host": config["host"], "token": ask_token()})
        print("Jeton remplacé.")
    elif action == "status":
        print(summary(load_state()))
    elif action == "version":
        print("agent des voyages " + VERSION)
    else:
        raise Problem("Commandes : install, status, run, token, uninstall, version.")


if __name__ == "__main__":
    try:
        main(sys.argv[1] if len(sys.argv) == 2 else "")
    except Problem as problem:
        print(str(problem), file=sys.stderr)
        sys.exit(1)
