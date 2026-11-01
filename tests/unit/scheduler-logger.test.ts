import { afterEach, describe, expect, it, vi } from "vitest";
import { createScheduler } from "@/lib/jobs/scheduler";
import { createLogger, redact } from "@/lib/logger";

/** Planificateur du worker et journal technique. */
const silent = createLogger("error", {}, () => {});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("planificateur", () => {
  it("n'exécute jamais deux fois la même tâche en parallèle", async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let runs = 0;
    const scheduler = createScheduler(
      [
        {
          name: "lente",
          everyMs: 1_000,
          run: async () => {
            runs++;
            await gate.promise;
          },
        },
      ],
      silent,
    );
    scheduler.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(runs).toBe(1);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(runs).toBe(2);
    await scheduler.stop();
  });

  it("repasse une fois si un réveil arrive pendant l'exécution", async () => {
    const gate = deferred();
    let runs = 0;
    const scheduler = createScheduler(
      [
        {
          name: "push",
          everyMs: 60_000,
          runAtStart: false,
          run: async () => {
            runs++;
            if (runs === 1) await gate.promise;
          },
        },
      ],
      silent,
    );
    const first = scheduler.trigger("push");
    // Deux réveils pendant la première exécution : une seule reprise suffit.
    void scheduler.trigger("push");
    void scheduler.trigger("push");
    gate.resolve();
    await first;
    await vi.waitFor(() => expect(runs).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(runs).toBe(2);
    await scheduler.stop();
  });

  it("isole les erreurs : une tâche en échec n'arrête pas les autres", async () => {
    const lines: string[] = [];
    const logger = createLogger("info", {}, (line) => lines.push(line));
    let ok = 0;
    const scheduler = createScheduler(
      [
        {
          name: "casse",
          everyMs: 60_000,
          run: async () => {
            throw new Error("panne");
          },
        },
        {
          name: "saine",
          everyMs: 60_000,
          run: async () => {
            ok++;
          },
        },
      ],
      logger,
    );
    scheduler.start();
    await scheduler.stop();
    expect(ok).toBe(1);
    expect(lines.some((l) => l.includes("tâche en échec") && l.includes("panne"))).toBe(true);
  });

  it("n'exécute plus rien après l'arrêt", async () => {
    let runs = 0;
    const scheduler = createScheduler(
      [
        {
          name: "t",
          everyMs: 10,
          runAtStart: false,
          run: async () => {
            runs++;
          },
        },
      ],
      silent,
    );
    await scheduler.stop();
    await scheduler.trigger("t");
    expect(runs).toBe(0);
  });
});

describe("journal technique", () => {
  it("masque les clés qui ressemblent à un secret, à toute profondeur", () => {
    expect(
      redact({ user: "alex", password: "x", nested: { apiKey: "y", list: [{ accessToken: "z", ok: 1 }] }, error: new Error("e") }),
    ).toEqual({
      user: "alex",
      password: "[masqué]",
      nested: { apiKey: "[masqué]", list: [{ accessToken: "[masqué]", ok: 1 }] },
      error: { name: "Error", message: "e" },
    });
  });

  it("écrit une ligne JSON par message, au-dessus du niveau choisi", () => {
    const lines: string[] = [];
    const logger = createLogger("info", { process: "test" }, (line) => lines.push(line)).child({ job: "j" });
    logger.debug("ignoré");
    logger.warn("attention", { cookie: "c" });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: "warn", msg: "attention", process: "test", job: "j", cookie: "[masqué]" });
  });
});
