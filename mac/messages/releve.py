"""Relève locale facultative. Lecture seule, sauf si Alex a activé l'écriture (agent.py ecriture) :
marquer lu ce qu'il a lu dans SYLAS, envoyer ce qu'il y a envoyé. Jamais rien d'autre dans Beeper.
Un fichier ne quitte le Mac que si Alex l'a demandé dans SYLAS, un à la fois ; il n'y entre que s'il l'envoie de là."""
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
from urllib.parse import quote, urlencode

NETWORKS = {"whatsapp": "WhatsApp", "messenger": "Messenger",
            "facebook messenger": "Messenger", "facebook": "Messenger",
            "instagram": "Instagram", "linkedin": "LinkedIn"}


class Failure(Exception):
    # status : code HTTP reçu ; reached : la demande a pu arriver (une écriture a donc pu être faite).
    status = None
    reached = False


def failure(text, status=None, reached=False):
    err = Failure(text)
    err.status, err.reached = status, reached
    return err


def request(host, path, token, body=None):
    # Aucun proxy ni redirection. Le jeton Beeper ne quitte jamais le Mac : sans hôte, l'adresse est toujours locale.
    local = host is None
    if local:
        conn = http.client.HTTPConnection("127.0.0.1", 23373, timeout=15)
    else:
        conn = http.client.HTTPSConnection(host, timeout=25)
    headers = {"Authorization": "Bearer " + token, "Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json"
    source = "Beeper" if local else "SYLAS"
    reached = False
    try:
        conn.connect()
        reached = True
        conn.request("GET" if body is None else "POST", path,
                     None if body is None else json.dumps(body, ensure_ascii=False).encode(), headers)
        res = conn.getresponse()
        if not 200 <= res.status < 300:
            hint = " Vérifie le jeton et sa portée." if res.status in (401, 403) else ""
            raise failure(f"{source} · HTTP {res.status}.{hint}", res.status, True)
        return json.loads(res.read(8000000))
    except (OSError, ValueError, http.client.HTTPException):
        raise failure(source + " inaccessible ou réponse non reconnue.", reached=reached) from None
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


# Relève 2.1 : les non-lus de Beeper, puis (si Alex l'a activé) ses lectures et ses envois.
UNREAD_CHATS = 50
SEND_WAIT = 20
FILE_WAIT = 60
SPECIAL = re.compile(r"([\\`*_~\[\]<>#|])")


def chat_path(chat, rest=""):
    return "/v1/chats/" + quote(chat, safe="") + rest


def moment(value):
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None


def sync_unread(account, name, record, end, get_page, send):
    """Dit à SYLAS les non-lus des conversations récentes quand ils changent : lues sur le téléphone, par exemple."""
    page = get_page("/v1/chats?" + urlencode(dict(accountIDs=account, limit=UNREAD_CHATS)))
    if not isinstance(page, dict) or not isinstance(page.get("items"), list):
        return
    known, chats = record.setdefault("unread", {}), []
    fresh = {}
    for chat in page["items"]:
        if not isinstance(chat, dict) or chat.get("accountID") != account or not isinstance(chat.get("id"), str):
            continue
        count, key = chat.get("unreadCount"), hashlib.sha256(chat["id"].encode()).hexdigest()[:16]
        last = moment(chat.get("lastActivity"))
        # Un message arrivé depuis le relevé fausserait le compte : on attend le passage suivant.
        if isinstance(count, bool) or not isinstance(count, int) or count < 0 or (last and last >= end):
            if key in known:
                fresh[key] = known[key]
            continue
        # Avec l'heure : un message lu et un autre arrivé laissent le même compte, mais plus les mêmes non-lus.
        fresh[key] = f"{count}@{chat.get('lastActivity') or ''}"
        if known.get(key) != fresh[key]:
            chats.append(dict(id=chat["id"], type="group" if chat.get("type") == "group" else "single", unread=count))
    if chats:
        send(dict(version=2, platform=name, account=account, chats=chats, items=[]))
    # Noté seulement après l'accord de SYLAS : un échec sera repris.
    record["unread"] = fresh


def sort_key(message):
    """La même clé d'ordre que SYLAS (entrySortKey) : « jusqu'ici » veut dire la même chose des deux côtés."""
    key = str(message.get("sortKey") or "").strip()
    if re.fullmatch(r"[0-9]{1,40}", key):
        return key.zfill(40)
    if re.fullmatch(r"[0-9]{1,20}[.][0-9]{1,9}", key):
        whole, part = key.split(".")
        return whole.zfill(20) + "." + part.ljust(9, "0")
    if key:
        return ("k" + key)[:120]
    when = moment(message.get("timestamp"))
    return ("t" + stamp(when) + "#" + str(message.get("id")))[:120] if when else ""


def push_reads(config):
    """Marque lu dans Beeper ce qu'Alex a lu dans SYLAS, jusqu'au dernier message qu'il a vu et pas plus loin."""
    host, sylas, beeper = config["host"], config["sylas"], config["beeper"]
    marks = request(host, "/api/capture/messages/lectures", sylas).get("marks") or []
    results = []
    for mark in marks:
        outcome = dict(id=mark["id"], ok=False, error="introuvable")
        try:
            chat = request(None, chat_path(mark["chat"]), beeper)
            if chat.get("accountID") not in config["selected"]:
                outcome["error"] = "refuse"
            elif mark.get("upTo"):
                items = request(None, chat_path(mark["chat"], "/messages"), beeper).get("items") or []
                seen = [m for m in items if isinstance(m, dict) and m.get("id") and sort_key(m) and sort_key(m) <= mark["upTo"]]
                if seen:
                    last = max(seen, key=sort_key)
                    request(None, chat_path(mark["chat"], "/read"), beeper, {"messageID": last["id"]})
                    outcome = dict(id=mark["id"], ok=True)
        except Failure as err:
            if err.status != 404:
                # Beeper fermé ou jeton sans droit d'écriture : la demande reste en attente, rien n'est perdu.
                break
        results.append(outcome)
    if results:
        request(host, "/api/capture/messages/lectures", sylas, {"results": results})
    return sum(r["ok"] for r in results)


def literal(text):
    """Le texte tel quel : Beeper lit le Markdown, « 2*3*4 » perdrait ses étoiles. Les adresses ne sont pas touchées."""
    parts = re.split(r"(https?://\S+)", text)
    out = "".join(part if i % 2 else SPECIAL.sub(r"\\\1", part) for i, part in enumerate(parts))
    return re.sub(r"(?m)^(\s*)([-+]|[0-9]+(?=[.)]\s))", lambda m: m[1] + ("\\" + m[2] if m[2] in "-+" else m[2] + "\\"), out)


def deliver(beeper, chat, text, sleep=time.sleep, piece=None):
    """Un envoi, une seule fois. Rend l'issue pour SYLAS ; dans le doute « uncertain », jamais un second essai."""
    body = {"text": text} if text or not piece else {}
    if piece:
        body["attachment"] = piece
    try:
        answer = request(None, chat_path(chat, "/messages"), beeper, body)
        pending = answer["pendingMessageID"]
        # Une conversation fusionnée part par l'une de ses conversations membres : c'est là qu'on relit le message.
        target = answer.get("chatID") or chat
    except Failure as err:
        if err.status in (401, 403):
            return dict(outcome="failed", error="refuse")
        if err.status == 404:
            return dict(outcome="failed", error="introuvable")
        if err.status and 400 <= err.status < 500:
            return dict(outcome="failed", error="refuse")
        return dict(outcome="uncertain", error="delai") if err.reached else dict(outcome="failed", error="indisponible")
    except (KeyError, TypeError, AttributeError):
        return dict(outcome="uncertain", error="autre")
    # Un fichier met plus longtemps à partir qu'un texte.
    for _ in range((FILE_WAIT if piece else SEND_WAIT) // 2):
        sleep(2)
        try:
            message = request(None, chat_path(target, "/messages/" + quote(str(pending), safe="")), beeper)
        except Failure:
            continue
        if not isinstance(message, dict):
            continue
        status = (message.get("sendStatus") or {}).get("status")
        if status == "FAIL_PERMANENT":
            return dict(outcome="failed", error="refuse")
        # FAIL_RETRIABLE : Beeper peut encore le renvoyer lui-même. L'annoncer échoué inviterait à un doublon.
        if message.get("id") and (status == "SUCCESS" or (status is None and message["id"] != pending)):
            result = dict(outcome="sent", text=message.get("text"))
            if message["id"] != pending:
                result["nativeId"] = str(message["id"])[:500]
            return result
    return dict(outcome="uncertain", error="delai")


def push_sends(config, sleep=time.sleep):
    """Envoie ce qu'Alex a envoyé depuis SYLAS, seulement sur un compte où il a lui-même réussi un essai."""
    host, sylas, beeper = config["host"], config["sylas"], config["beeper"]
    tested = config.get("send") or {}
    if not tested:
        return 0
    sends = request(host, "/api/capture/messages/envois", sylas).get("sends") or []
    for item in sends:
        try:
            chat = request(None, chat_path(item["chat"]), beeper)
            account = chat.get("accountID")
            if account not in tested or config["selected"].get(account) != item["platform"] or chat.get("isReadOnly") is True:
                result = dict(outcome="failed", error="refuse")
            else:
                text = literal(item["text"]) if tested[account] else item["text"]
                piece, error = prepare_file(config, chat, item, text) if item.get("file") else (None, None)
                # Le fichier n'est pas arrivé jusqu'à Beeper : aucun message n'est parti, pas même le texte seul.
                result = dict(outcome="failed", error=error) if error else deliver(beeper, item["chat"], text, sleep, piece)
        except Failure as err:
            result = dict(outcome="failed", error="introuvable" if err.status == 404 else "indisponible")
        result.pop("text", None)
        # Rendu envoi par envoi : une panne au milieu ne laisse dans le doute que celui qui était en cours.
        for attempt in range(3):
            try:
                request(host, "/api/capture/messages/envois", sylas, {"results": [dict(result, id=item["id"])]})
                break
            except Failure:
                sleep(2)
    return len(sends)


# Relève 2.2 : une photo, un vocal ou un fichier, seulement quand Alex le demande dans SYLAS. Lecture seule dans Beeper.
MEDIA_MAX = 20 * 1024 * 1024


def asset_url(raw):
    """L'adresse interne de Beeper pour cette pièce ; jamais un fichier du Mac ni une adresse du Web."""
    for value in (raw.get("id"), raw.get("srcURL")):
        if isinstance(value, str) and re.match(r"(local)?mxc://", value):
            return value
    return None


def read_asset(token, url):
    """Le contenu d'une pièce, lu dans le Beeper de ce Mac et borné pendant la lecture."""
    conn = http.client.HTTPConnection("127.0.0.1", 23373, timeout=60)
    try:
        conn.request("GET", "/v1/assets/serve?" + urlencode(dict(url=url)), None, {"Authorization": "Bearer " + token})
        res = conn.getresponse()
        if res.status != 200:
            raise failure(f"Beeper · HTTP {res.status}.", res.status, True)
        return res.read(MEDIA_MAX + 1)
    except (OSError, http.client.HTTPException):
        raise failure("Beeper inaccessible ou réponse non reconnue.") from None
    finally:
        conn.close()


def upload(host, path, token, data):
    # Comme request() : HTTPS vérifié, aucun proxy, aucune redirection.
    conn = http.client.HTTPSConnection(host, timeout=60)
    try:
        conn.request("POST", path, data, {"Authorization": "Bearer " + token, "Content-Type": "application/octet-stream",
                                          "Accept": "application/json"})
        res = conn.getresponse()
        res.read(65536)
        if not 200 <= res.status < 300:
            raise failure(f"SYLAS · HTTP {res.status}.", res.status, True)
    except (OSError, http.client.HTTPException):
        raise failure("SYLAS inaccessible ou réponse non reconnue.") from None
    finally:
        conn.close()


# Relève 2.3 : une photo ou un fichier qu'Alex envoie depuis SYLAS, un par message.
def number(value):
    return value if isinstance(value, (int, float)) else 0


def limits(chat, item, text):
    """Ce que cette messagerie dit refuser, su avant d'envoyer. Sans information, c'est Beeper qui tranche."""
    known = chat.get("capabilities")
    known = known.get("attachments") if isinstance(known, dict) else None
    if not isinstance(known, dict) or not known:
        return None
    mime = item["file"].get("mime") or "application/octet-stream"
    family = mime.split("/")[0]
    rule = known.get("m." + family if family in ("image", "video", "audio") else "m.file")
    if not isinstance(rule, dict):
        return "format"
    levels = rule.get("mimeTypes")
    if isinstance(levels, dict) and not any(number(levels.get(k)) > 0 for k in (mime, family + "/*", "*/*")):
        return "format"
    if 0 < number(rule.get("maxSize")) < item["file"]["size"]:
        return "trop_lourd"
    # Une légende refusée serait perdue sans rien dire : mieux vaut ne rien envoyer et l'expliquer.
    if text and ("caption" in rule and number(rule["caption"]) <= 0 or 0 < number(rule.get("maxCaptionLength")) < len(text)):
        return "legende"
    return None


def download(host, path, token):
    # Comme request() : HTTPS vérifié, aucun proxy, aucune redirection ; borné pendant la lecture.
    conn = http.client.HTTPSConnection(host, timeout=60)
    try:
        conn.request("GET", path, None, {"Authorization": "Bearer " + token})
        res = conn.getresponse()
        if res.status != 200:
            raise failure(f"SYLAS · HTTP {res.status}.", res.status, True)
        return res.read(MEDIA_MAX + 1)
    except (OSError, http.client.HTTPException):
        raise failure("SYLAS inaccessible ou réponse non reconnue.") from None
    finally:
        conn.close()


def put_asset(token, data, name, mime):
    """Confie les octets au Beeper de ce Mac (dossier temporaire à lui). Rien n'est encore envoyé à personne."""
    mark = "sylas" + os.urandom(16).hex()
    fields = dict(fileName=name, **({"mimeType": mime} if mime else {}))
    head = "".join(f'--{mark}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n' + re.sub(r"[\r\n]+", " ", value) + "\r\n"
                   for key, value in fields.items())
    head += (f'--{mark}\r\nContent-Disposition: form-data; name="file"; filename="fichier"\r\n'
             f"Content-Type: {mime or 'application/octet-stream'}\r\n\r\n")
    conn = http.client.HTTPConnection("127.0.0.1", 23373, timeout=60)
    try:
        conn.request("POST", "/v1/assets/upload", head.encode() + data + f"\r\n--{mark}--\r\n".encode(),
                     {"Authorization": "Bearer " + token, "Accept": "application/json",
                      "Content-Type": "multipart/form-data; boundary=" + mark})
        res = conn.getresponse()
        if not 200 <= res.status < 300:
            raise failure(f"Beeper · HTTP {res.status}.", res.status, True)
        answer = json.loads(res.read(65536))
    except (OSError, ValueError, http.client.HTTPException):
        raise failure("Beeper inaccessible ou réponse non reconnue.") from None
    finally:
        conn.close()
    if not isinstance(answer, dict) or answer.get("error") or not isinstance(answer.get("uploadID"), str) or not answer["uploadID"]:
        raise failure("Beeper n'a pas gardé le fichier.", 422, True)
    return answer["uploadID"]


def prepare_file(config, chat, item, text):
    """Le fichier de cet envoi, de SYLAS vers Beeper : la référence à joindre, ou la raison de ne rien envoyer."""
    error = limits(chat, item, text)
    if error:
        return None, error
    wanted = item["file"]
    try:
        data = download(config["host"], "/api/capture/messages/envois/" + quote(item["id"], safe=""), config["sylas"])
    except Failure as err:
        return None, "introuvable" if err.status == 404 else "indisponible"
    if not data or len(data) != wanted["size"]:
        return None, "indisponible"
    try:
        upload_id = put_asset(config["beeper"], data, wanted["name"], wanted.get("mime"))
    except Failure as err:
        return None, {401: "refuse", 403: "refuse", 413: "trop_lourd", 415: "format"}.get(err.status, "indisponible" if not err.status else "autre")
    return dict(uploadID=upload_id, fileName=wanted["name"], **({"mimeType": wanted["mime"]} if wanted.get("mime") else {})), None


def find_message(beeper, account, item):
    """Le message demandé, reconnu à sa clé d'ordre dans SA conversation."""
    when = moment(item["sentAt"])
    if when is None:
        return None
    params = dict(accountIDs=account, chatIDs=item["chat"], dateAfter=stamp(when - timedelta(seconds=2)),
                  dateBefore=stamp(when + timedelta(seconds=2)), limit=20, excludeLowPriority="false", includeMuted="true")
    page = request(None, "/v1/messages/search?" + urlencode(params), beeper)
    for message in page.get("items") or []:
        if (isinstance(message, dict) and message.get("accountID") == account and message.get("chatID") == item["chat"]
                and sort_key(message) == item["sortKey"]):
            return message
    return None


def fetch_media(config, item):
    """Une pièce demandée : ses octets, ou le code court qui dit pourquoi elle ne vient pas."""
    beeper = config["beeper"]
    chat = request(None, chat_path(item["chat"]), beeper)
    account = chat.get("accountID")
    if account not in config["selected"] or config["selected"][account] != item["platform"]:
        return None, "refuse"
    message = find_message(beeper, account, item)
    if message is None or message.get("isDeleted") is True:
        return None, "introuvable"
    # Le même compte de pièces que extract() : la place demandée désigne la même.
    pieces = [raw for raw in (message.get("attachments") or [])[:20] if isinstance(raw, dict)]
    url = asset_url(pieces[item["index"]]) if 0 <= item["index"] < len(pieces) else None
    if url is None:
        return None, "introuvable"
    try:
        data = read_asset(beeper, url)
    except Failure as err:
        # Le message est là, mais la messagerie n'a plus le fichier.
        if err.status in (404, 410):
            return None, "expire"
        raise
    if not data:
        return None, "expire"
    return (None, "trop_lourd") if len(data) > MEDIA_MAX else (data, None)


def push_media(config):
    """Dépose dans SYLAS les pièces qu'Alex y a demandées. Beeper fermé : la demande reste, le passage suivant reprend."""
    host, sylas = config["host"], config["sylas"]
    files = request(host, "/api/capture/messages/medias", sylas).get("files") or []
    done = 0
    for item in files:
        try:
            data, error = fetch_media(config, item)
        except Failure as err:
            if not err.reached or err.status in (401, 403) or (err.status or 500) >= 500:
                break
            data, error = None, "introuvable" if err.status == 404 else "autre"
        if data is not None:
            try:
                upload(host, "/api/capture/messages/medias/" + item["id"], sylas, data)
                done += 1
                continue
            except Failure as err:
                if err.status != 413:
                    raise
                error = "trop_lourd"
        request(host, "/api/capture/messages/medias", sylas, {"results": [dict(id=item["id"], error=error)]})
    return done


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
            # Après les archives : elles relisent aussi le récent et le compteraient lu dans SYLAS.
            if upper == end:
                try:
                    sync_unread(account, name, record, end, get_page, send)
                except Failure:
                    # Un Beeper plus ancien, ou une panne ici, ne remet pas en cause les messages déjà relevés.
                    pass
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
