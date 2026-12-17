/** Types du pont (index.js), pour les tests ; l'extension n'embarque que le JavaScript. */
export function endpointOf(base: string): string | null;
export function createBridge(options: {
  url: string | undefined;
  token: string | undefined;
  fetchImpl?: typeof fetch;
  write: (message: unknown) => void;
  log?: (text: string) => void;
}): (line: string) => Promise<void>;
