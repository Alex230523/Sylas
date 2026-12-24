"""Un passage de la vraie relève du Mac (agent.py + releve.py), pour les tests de bout en bout.

Seules différences avec le Mac : la configuration vient de l'entrée standard (pas du Trousseau) et SYLAS se joint en
HTTP sur localhost. Beeper est un faux serveur, ouvert par le test sur le port local habituel.
"""
import http.client
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[2] / "mac/messages/automatique"
sys.path.insert(0, str(HERE))
import agent  # noqa: E402

config = json.load(sys.stdin)
agent.BASE = Path(config.pop("folder"))
agent.STATUS = agent.BASE / "etat.json"
port = config.pop("port")
module = agent.load_source(agent.REPO_SOURCE)
module.domain = lambda: config["host"]
local = http.client.HTTPConnection
http.client.HTTPSConnection = lambda host, timeout: local("localhost", port, timeout=timeout)
agent.synchronize(module, config)
if config.get("write"):
    module.push_sends(config, sleep=lambda _: None)
    module.push_reads(config)
module.push_media(config)
print(agent.read_status())
