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


# Contrat 2 (Communication V7, MSG2) : les deux sens, les groupes, les pièces jointes décrites et des
# références stables (compte, conversation, message) pour que SYLAS range de vraies conversations.
MAX_TEXT = 64000
BATCH_ITEMS = 20
BATCH_BYTES = 380000
ARCHIVE_PAGES = 5
MEDIA = {"img": "image", "video": "video", "audio": "audio", "unknown": "file"}


def legacy_digest(account, chat, message):
    # L'empreinte du contrat 1 : SYLAS y retrouve un ancien message isolé et le rattache à sa conversation.
    return hashlib.sha256(json.dumps([account, chat, message]).encode()).hexdigest()


def attachment(raw):
    if not isinstance(raw, dict):
        return None
    out = {"type": MEDIA.get(raw.get("type"), "other")}
    if isinstance(raw.get("fileName"), str) and raw["fileName"].strip():
        out["name"] = clipped(raw["fileName"], 300)
    if isinstance(raw.get("fileSize"), (int, float)) and raw["fileSize"] >= 0:
        out["size"] = int(raw["fileSize"])
    if isinstance(raw.get("mimeType"), str) and raw["mimeType"]:
        out["mime"] = raw["mimeType"][:120]
    if isinstance(raw.get("duration"), (int, float)) and raw["duration"] >= 0:
        out["duration"] = float(raw["duration"])
    if raw.get("isVoiceNote") is True:
        out["voice"] = True
    # Jamais l'adresse du fichier : il se télécharge à la demande, depuis Beeper.
    return out


def extract(item, selected, start, end):
    account = item.get("accountID")
    if account not in selected or item.get("isHidden") is True:
        return None
    if not item.get("chatID") or not item.get("id"):
        return None
    try:
        dt = datetime.fromisoformat(item["timestamp"].replace("Z", "+00:00"))
        if not start < dt < end:
            return None
    except (KeyError, TypeError, ValueError, AttributeError):
        raise Failure("Date Beeper non reconnue.") from None
    text = item.get("text") if isinstance(item.get("text"), str) else ""
    media = [m for m in map(attachment, item.get("attachments") or [])][:20]
    media = [m for m in media if m]
    deleted = item.get("isDeleted") is True
    if not text.strip() and not media and not deleted:
        return None
    full = text.strip()
    kept = clipped(full, MAX_TEXT)
    kind = "text" if item.get("type") in (None, "TEXT", "NOTICE") and not media else ("media" if media else "other")
    row = dict(chat=item["chatID"], id=item["id"], outgoing=item.get("isSender") is True,
               timestamp=stamp(dt), text=kept, length=len(full), truncated=len(kept) < len(full),
               kind=kind, media=media, deleted=deleted,
               legacy=legacy_digest(account, item["chatID"], item["id"]))
    if isinstance(item.get("senderName"), str) and item["senderName"].strip():
        row["sender"] = clipped(item["senderName"], 200)
    if isinstance(item.get("sortKey"), (str, int)) and 0 < len(str(item["sortKey"])) <= 100:
        row["sortKey"] = str(item["sortKey"])
    if isinstance(item.get("editedTimestamp"), str):
        try:
            row["edited"] = stamp(datetime.fromisoformat(item["editedTimestamp"].replace("Z", "+00:00")))
        except ValueError:
            pass
    if isinstance(item.get("linkedMessageID"), str) and item["linkedMessageID"]:
        row["replyTo"] = item["linkedMessageID"][:500]
    return row


def chat_of(raw, chat_id):
    raw = raw if isinstance(raw, dict) else {}
    out = dict(id=chat_id, type="group" if raw.get("type") == "group" else "single")
    if isinstance(raw.get("title"), str) and raw["title"].strip():
        out["title"] = clipped(raw["title"], 300)
    return out


def batches(rows, chats):
    # Lots bornés en nombre et en taille : un long message ne fait pas refuser tout le lot.
    batch, size = [], 0
    for row in rows:
        # En octets : SYLAS refuse un lot de plus de 512 Ko, et un caractère peut en peser quatre.
        weight = len(json.dumps(row, ensure_ascii=False).encode()) + 200
        if batch and (len(batch) >= BATCH_ITEMS or size + weight > BATCH_BYTES):
            yield batch, [chats[c] for c in sorted({r["chat"] for r in batch})]
            batch, size = [], 0
        batch.append(row)
        size += weight
    if batch:
        yield batch, [chats[c] for c in sorted({r["chat"] for r in batch})]


def search(account, params, get_page, pages=None):
    """Pages de recherche Beeper d'un compte : (lignes, conversations, encore, dernier curseur)."""
    visited = set()
    count = 0
    while True:
        page = get_page("/v1/messages/search?" + urlencode(params))
        if not isinstance(page, dict) or not isinstance(page.get("items"), list) or not isinstance(page.get("hasMore"), bool):
            raise Failure("Vérifie la version de Beeper Desktop.")
        yield page
        count += 1
        if not page["hasMore"] or (pages and count >= pages):
            return
        cursor = page.get("oldestCursor")
        if not cursor or (account, cursor) in visited:
            raise Failure("Pagination Beeper interrompue. Le lot sera repris.")
        visited.add((account, cursor))
        params = {**params, "cursor": cursor, "direction": "before"}


def send_page(page, account, selected, start, end, send, backfill):
    platform = selected[account]
    rows, chats = [], {}
    for item in page["items"]:
        if not isinstance(item, dict) or item.get("accountID") != account:
            continue
        row = extract(item, selected, start, end)
        if row:
            rows.append(row)
            chats.setdefault(row["chat"], chat_of((page.get("chats") or {}).get(row["chat"]), row["chat"]))
    added = 0
    for items, listed in batches(rows, chats):
        added += send(dict(version=2, platform=platform, account=account, backfill=backfill,
                           chats=listed, items=items))
    return added, rows


def poll(selected, start, end, get_page, send):
    """Nouveautés : tout ce qui est arrivé ou parti entre start et end, groupes compris."""
    added = 0
    for account in selected:
        params = dict(accountIDs=account, dateAfter=stamp(start), dateBefore=stamp(end), limit=20,
                      excludeLowPriority="false", includeMuted="true")
        for page in search(account, params, get_page):
            added += send_page(page, account, selected, start, end, send, False)[0]
    return added


def backfill(account, name, archive, get_page, send):
    """Rattrapage des archives, en remontant depuis archive["before"], quelques pages par passage.

    Sans notification côté SYLAS. Arrivé au début de ce que Beeper restitue, le dit une seule fois.
    """
    before = datetime.fromisoformat(archive["before"].replace("Z", "+00:00"))
    floor = datetime(2000, 1, 1, tzinfo=timezone.utc)
    params = dict(accountIDs=account, dateBefore=stamp(before), limit=20,
                  excludeLowPriority="false", includeMuted="true")
    selected = {account: name}
    added, oldest, more = 0, None, False
    for page in search(account, params, get_page, ARCHIVE_PAGES):
        count, rows = send_page(page, account, selected, floor, before + timedelta(seconds=1), send, True)
        added += count
        for row in rows:
            moment = datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00"))
            oldest = moment if oldest is None or moment < oldest else oldest
        more = page["hasMore"]
    if not more:
        send(dict(version=2, platform=name, account=account, backfill=True, archiveComplete=True, chats=[], items=[]))
        archive.update(done=True)
    else:
        # Une page entière à la même milliseconde ne doit pas faire tourner en rond.
        archive.update(before=stamp(oldest if oldest and oldest < before else before - timedelta(milliseconds=1)))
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
    print("Beeper → https://" + host + " · conversations des comptes choisis, dans les deux sens, groupes compris.")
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
    def send(payload):
        result = request(host, "/api/capture/messages", sylas, payload)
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
            # Les archives passent après les nouveautés, et seulement une fois celles-ci à jour.
            archive = record.setdefault("archive", {"before": stamp(end), "done": False})
            if upper == end and not archive.get("done"):
                record["added"] += backfill(account, name, archive, get_page, send)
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
        history = "historique complet" if row.get("archive", {}).get("done") else "historique en cours"
        print(f"{dt:%d/%m %H:%M} · {row['name']} {key[:6]} · {row['status']} · ajouts {row['added']} · {history}", flush=True)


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
