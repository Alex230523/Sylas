"use client";

import { useState } from "react";

/**
 * Le jeton d'un agent qui vient d'être créé, montré une seule fois, avec ce
 * qu'il faut pour brancher Claude (lot 17, partie 2) : la commande de Claude
 * Code, et l'extension de Claude Desktop où coller le jeton.
 */
/** Un fichier à télécharger, pas une page : un lien simple, sans le routeur. */
const EXTENSION_URL = "/api/agents/extension";

export function AgentToken({ token, mcpUrl, onDone }: { token: string; mcpUrl: string; onDone: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const command = `claude mcp add --transport http sylas ${mcpUrl} --header "Authorization: Bearer ${token}"`;
  const copy = async (what: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(what);
  };
  return (
    <div className="alert stack" role="status" style={{ gap: 8 }}>
      <p>
        Agent créé. Voici son jeton : il ne sera <strong>plus jamais affiché</strong>.
      </p>
      <code className="mono token">{token}</code>
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => void copy("jeton", token)}>
          {copied === "jeton" ? "Jeton copié" : "Copier le jeton"}
        </button>
      </div>
      <p>
        <strong>Claude Desktop</strong> : télécharge{" "}
        <a href={EXTENSION_URL} download="sylas.mcpb">
          l&apos;extension SYLAS
        </a>
        , ouvre le fichier (double-clic), puis colle le jeton quand Claude Desktop le demande. Il le range dans le trousseau du Mac.
      </p>
      <p>
        <strong>Claude Code</strong> : dans le Terminal du Mac, cette commande (jeton compris) :
      </p>
      <code className="mono token">{command}</code>
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => void copy("commande", command)}>
          {copied === "commande" ? "Commande copiée" : "Copier la commande"}
        </button>
        <button type="button" className="btn small" onClick={onDone}>
          J&apos;ai rangé le jeton
        </button>
      </div>
    </div>
  );
}
