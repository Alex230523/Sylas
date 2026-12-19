#!/usr/bin/python3 -I
"""Renvoie uniquement un état prédéfini à Chrome."""
import json
from pathlib import Path
import re
import struct
import sys
import time


def status():
    try:
        data = json.loads((Path(__file__).parent / "etat.json").read_text())
        if not 0 <= time.time()-data["time"] <= 360:
            return "État ancien"
        value = data["message"]
        if re.fullmatch(r"[0-9]{1,3}/[0-9]{1,3} comptes à jour( · rattrapage)?", value):
            return value
        if value in ("Connexion en cours", "Démarrage demandé", "Certificat à vérifier"):
            return value
    except Exception:
        pass
    return "À vérifier"


if __name__ == "__main__":
    size = struct.unpack("=I",sys.stdin.buffer.read(4))[0]
    if size <= 128 and json.loads(sys.stdin.buffer.read(size)) == {"status":True}:
        output = json.dumps({"state":status()}).encode()
        sys.stdout.buffer.write(struct.pack("=I",len(output)) + output)
