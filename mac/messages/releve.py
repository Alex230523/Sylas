"""Relève locale facultative. Démarrage interactif, aucune écriture dans Beeper."""
from datetime import datetime, timezone, timedelta
from getpass import getpass
import hashlib
import os
import tempfile
import http.client
import json
from pathlib import Path
import re
import sys
import time
from urllib.parse import urlencode

NETWORKS = {"whatsapp": "WhatsApp", "messenger": "Messenger",
            "facebook messenger": "Messenger", "facebook": "Messenger",
            "instagram": "Instagram", "linkedin": "LinkedIn"}


class Failure(Exception):
    pass


def request(host, path, token, body=None):
    # Aucun proxy ni redirection. Le jeton Beeper ne quitte jamais le Mac.
    local = body is None
    if local:
        conn = http.client.HTTPConnection("127.0.0.1", 23373, timeout=15)
    else:
        conn = http.client.HTTPSConnection(host, timeout=25)
    headers = {"Authorization": "Bearer " + token, "Accept": "application/json"}
    if not local:
        headers["Content-Type"] = "application/json"
    source = "Beeper" if local else "SYLAS"
    try:
        conn.request("GET" if local else "POST", path,
                     None if local else json.dumps(body, ensure_ascii=False).encode(), headers)
        res = conn.getresponse()
        if not 200 <= res.status < 300:
            hint = " Vérifie le jeton et sa portée." if res.status in (401, 403) else ""
            raise Failure(f"{source} · HTTP {res.status}.{hint}")
        return json.loads(res.read(8000000))
    except (OSError, ValueError, http.client.HTTPException):
        raise Failure(source + " inaccessible ou réponse non reconnue.") from None
    finally:
        conn.close()


def stamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def clipped(text, size):
    return text.strip().encode("utf-16-le")[:size*2].decode("utf-16-le", errors="ignore")


def extract(item, selected, start, end):
    account = item.get("accountID")
    if account not in selected or item.get("isSender") is True:
        return None
    if item.get("type") not in (None, "TEXT") or not isinstance(item.get("text"), str):
        return None
    if not item["text"].strip() or not item.get("chatID") or not item.get("id"):
        return None
    try:
        dt = datetime.fromisoformat(item["timestamp"].replace("Z", "+00:00"))
        if not start < dt < end:
            return None
    except (KeyError, TypeError, ValueError, AttributeError):
        raise Failure("Date Beeper non reconnue.") from None
    platform = selected[account]
    identifier = json.dumps([account, item["chatID"], item["id"]]).encode()
    return dict(platform=platform, received=stamp(dt),
                sender=clipped(item.get("senderName") or platform, 120) or platform,
                text=clipped(item["text"], 4000),
                digest=hashlib.sha256(identifier).hexdigest())


def poll(selected, start, end, get_page, send):
    added = 0
    visited = set()
    for account in selected:
        params = dict(accountIDs=account, dateAfter=stamp(start), dateBefore=stamp(end),
                      sender="others", chatType="single", limit=20,
                      excludeLowPriority="false", includeMuted="true")
        while True:
            page = get_page("/v1/messages/search?" + urlencode(params))
            if not isinstance(page, dict) or not isinstance(page.get("items"), list) or not isinstance(page.get("hasMore"), bool):
                raise Failure("Vérifie la version de Beeper Desktop.")
            batch = []
            for item in page["items"]:
                if not isinstance(item, dict) or item.get("accountID") != account:
                    continue
                chat = (page.get("chats") or {}).get(item.get("chatID"), {})
                if chat.get("type", "single") != "single":
                    continue
                row = extract(item, selected, start, end)
                if row:
                    batch.append(row)
            if batch:
                added += send(batch)
            if not page["hasMore"]:
                break
            cursor = page.get("oldestCursor")
            if not cursor or (account, cursor) in visited:
                raise Failure("Pagination Beeper interrompue. Le lot sera repris.")
            visited.add((account, cursor))
            params.update(cursor=cursor, direction="before")
    return added


def domain():
    config = Path(__file__).resolve().parents[2] / "deploy" / ".env"
    match = re.search(r"^SYLAS_DOMAIN=([a-zA-Z0-9.-]+)$", config.read_text(), re.M)
    if not match:
        raise Failure("Domaine SYLAS absent de deploy/.env.")
    return match.group(1)


def configure(host):
    if not sys.stdin.isatty():
        raise Failure("Utilise un terminal interactif sur ton Mac.")
    print("Beeper → https://" + host + " · messages privés entrants uniquement.")
    beeper = getpass("Jeton local Beeper : ").strip()
    if not beeper or beeper.startswith("sylas_cap_"):
        raise Failure("Le premier jeton doit venir de Beeper.")
    def get_page(path):
        return request(None, path, beeper)
    accounts = get_page("/v1/accounts")
    options = []
    for a in accounts:
        name = NETWORKS.get(str(a.get("network", "")).lower())
        if not name or not a.get("accountID") or a.get("status", "connected") != "connected":
            continue
        options.append((a["accountID"], name))
        hint = hashlib.sha256(a["accountID"].encode()).hexdigest()[:6]
        print(f"{len(options)}. {name} · {hint}")
    if not options:
        raise Failure("Aucun compte compatible connecté dans Beeper.")
    print("Exclus les comptes professionnels, notamment WhatsApp Business.")
    choice = input("Numéros des comptes personnels à activer, séparés par des espaces : ").split()
    if not choice or any(not v.isdecimal() or not 1 <= int(v) <= len(options) for v in choice):
        raise Failure("Sélection invalide. Aucun transfert.")
    selected = dict(options[int(v)-1] for v in choice)
    sylas = getpass("Jeton SYLAS de portée Messages : ").strip()
    if not sylas.startswith("sylas_cap_"):
        raise Failure("Crée un jeton Messages dans Réglages → Raccourcis iOS.")
    check = request(host, "/api/capture/messages", sylas, {"check": True})
    if not isinstance(check, dict) or check.get("ok") is not True:
        raise Failure("Vérification du jeton SYLAS impossible.")
    return dict(host=host, beeper=beeper, sylas=sylas, selected=selected,
                since=stamp(datetime.now(timezone.utc)), generation=os.urandom(16).hex())


def save_state(path, state):
    # Le fichier de suivi ne contient ni jeton, ni texte, ni identifiant de compte.
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        json.dump(state, tmp, ensure_ascii=False)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, path)


def load_state(path, config):
    if path and path.exists():
        state = json.loads(path.read_text())
        if state["generation"] == config["generation"]:
            return state
    return {"generation": config["generation"], "accounts": {}}


def cycle(config, state, path=None, now=None):
    host, sylas = config["host"], config["sylas"]
    start = datetime.fromisoformat(config["since"].replace("Z", "+00:00"))
    end = now or datetime.now(timezone.utc)
    def get_page(route):
        return request(None, route, config["beeper"])
    def send(items):
        result = request(host, "/api/capture/messages", sylas, {"items": items})
        if not isinstance(result, dict) or result.get("ok") is not True:
            raise Failure("Réponse SYLAS inattendue.")
        return result["added"]

    accounts = get_page("/v1/accounts")
    connected = {a["accountID"]: NETWORKS.get(str(a.get("network", "")).lower())
                 for a in accounts if a.get("status", "connected") == "connected" and a.get("accountID")}
    for account, name in config["selected"].items():
        key = hashlib.sha256(account.encode()).hexdigest()[:12]
        record = state["accounts"].setdefault(key, {"name": name, "cursor": config["since"]})
        record.update(checked=stamp(end), added=0)
        try:
            if connected.get(account) != name:
                raise Failure("Compte déconnecté dans Beeper.")
            previous = datetime.fromisoformat(record["cursor"].replace("Z", "+00:00"))
            if previous > end:
                raise Failure("Vérifie la date du Mac.")
            # Fenêtres courtes après une veille. Un échec ne fait pas avancer le curseur.
            lower = max(start, previous - timedelta(minutes=5))
            upper = min(end, previous + timedelta(hours=12))
            count = poll({account: name}, lower, upper, get_page, send)
            record.update(cursor=stamp(upper), added=count,
                          status="À jour" if upper == end else "Rattrapage en cours")
        except Failure as err:
            record["status"] = str(err)
        except Exception:
            record["status"] = "Réponse inattendue. Vérifie la version de Beeper."
        if path:
            save_state(path, state)
    return state


def summary(state):
    for key, row in state["accounts"].items():
        dt = datetime.fromisoformat(row["checked"].replace("Z", "+00:00")).astimezone()
        print(f"{dt:%d/%m %H:%M} · {row['name']} {key[:6]} · {row['status']} · ajouts {row['added']}", flush=True)


def background(path):
    config = json.load(sys.stdin)
    state = load_state(path, config)
    try:
        cycle(config, state, path)
        state["service"] = "Dernier passage terminé"
    except Failure as err:
        state["service"] = str(err)
    except Exception:
        state["service"] = "Relève interrompue. Vérifie Beeper et SYLAS."
    state["checked"] = stamp(datetime.now(timezone.utc))
    save_state(path, state)


def main():
    config = configure(domain())
    state = load_state(None, config)
    print("Relève activée à partir de maintenant. Ctrl+C pour arrêter.", flush=True)
    while True:
        try:
            summary(cycle(config, state))
        except Failure as err:
            print(str(err), "Nouvel essai dans deux minutes.", flush=True)
        time.sleep(120)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nRelève arrêtée.")
    except Failure as err:
        sys.exit(str(err))
    except Exception:
        sys.exit("Relève interrompue. Vérifie la configuration et le format des réponses.")
