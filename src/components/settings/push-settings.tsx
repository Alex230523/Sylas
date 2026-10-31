"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../use-api";

/**
 * Notifications push sur CET appareil. Sur iPhone, il faut d'abord installer
 * SYLAS sur l'écran d'accueil (Safari › Partager › Sur l'écran d'accueil),
 * puis l'ouvrir depuis l'icône : iOS n'autorise le push qu'aux PWA installées.
 */
type State = "loading" | "unsupported" | "needs-install" | "denied" | "off" | "on";

export function PushSettings({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const detect = async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        const ios = /iPhone|iPad/.test(navigator.userAgent);
        const standalone = window.matchMedia("(display-mode: standalone)").matches;
        return setState(ios && !standalone ? "needs-install" : "unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const subscription = await registration.pushManager.getSubscription();
      setState(subscription ? "on" : "off");
    };
    void detect().catch(() => setState("unsupported"));
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
      router.refresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const enable = () =>
    run(async () => {
      if (!vapidPublicKey) throw new Error("Notifications push non configurées sur le serveur (clés VAPID).");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(vapidPublicKey),
      });
      await api("/api/push", { body: { subscription: subscription.toJSON(), deviceLabel: deviceName() } });
      setState("on");
      setMessage("Notifications activées sur cet appareil.");
    });

  const disable = () =>
    run(async () => {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api("/api/push", { method: "DELETE", body: { endpoint: subscription.endpoint } });
        await subscription.unsubscribe();
      }
      setState("off");
      setMessage("Notifications coupées sur cet appareil.");
    });

  const test = () =>
    run(async () => {
      const result = await api<{ sent: number; failed: number }>("/api/push/test", { body: {} });
      setMessage(
        `Test envoyé à ${result.sent} appareil${result.sent > 1 ? "s" : ""}${result.failed ? `, ${result.failed} en échec` : ""}.`,
      );
    });

  return (
    <div className="stack">
      {state === "loading" && <p className="muted">Vérification de l&apos;appareil…</p>}
      {state === "unsupported" && <p className="warn">Ce navigateur ne gère pas les notifications push.</p>}
      {state === "needs-install" && (
        <p className="soft">
          Sur iPhone : ouvre SYLAS dans Safari, touche Partager › « Sur l&apos;écran d&apos;accueil », puis rouvre SYLAS depuis son icône
          pour activer les notifications.
        </p>
      )}
      {state === "denied" && <p className="warn">Notifications refusées pour ce site : les réautoriser dans les réglages du navigateur.</p>}
      {(state === "off" || state === "on") && (
        <div className="cluster">
          {state === "off" ? (
            <button type="button" className="btn primary" onClick={enable} disabled={busy || !vapidPublicKey}>
              Activer sur cet appareil
            </button>
          ) : (
            <button type="button" className="btn" onClick={disable} disabled={busy}>
              Couper sur cet appareil
            </button>
          )}
          <button type="button" className="btn" onClick={test} disabled={busy || !vapidPublicKey}>
            Envoyer une notification de test
          </button>
        </div>
      )}
      {!vapidPublicKey && <p className="warn">Clés VAPID absentes sur le serveur : générer avec npm run keys:generate.</p>}
      {message && (
        <p role="status" className="alert">
          {message}
        </p>
      )}
    </div>
  );
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function deviceName(): string {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  if (/Macintosh/.test(agent)) return "Mac";
  if (/Android/.test(agent)) return "Android";
  return "Navigateur";
}
