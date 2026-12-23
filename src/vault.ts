import type { ModelConfig, PrivacyMode } from "@b-agent/core";

export interface Settings { readonly model: ModelConfig | null; readonly details: Readonly<Record<string, string>>; readonly privacyMode: PrivacyMode;
  /** Sites without https or on a private network that the user allowed, as exact origins. */
  readonly sites: readonly string[] }
export const EMPTY: Settings = { model: null, details: {}, privacyMode: "strict", sites: [] };

/** What the vault needs from the phone. Kept separate so that it can be tested on a computer. */
export interface VaultPort {
  /** Small secrets, protected by Android Keystore. Null if missing or if the Keystore key is gone. */
  secret(name: string): Promise<string | null>;
  setSecret(name: string, value: string): Promise<void>;
  deleteSecret(name: string): Promise<void>;
  /** Encrypted rows. */
  row(name: string): Promise<string | null>;
  setRow(name: string, value: string): Promise<void>;
  deleteRows(): Promise<void>;
  newKey(): Promise<string>;
  /** Authenticated encryption. `name` is bound to the text, so rows cannot be exchanged. */
  seal(key: string, name: string, text: string): Promise<string>;
  open(key: string, name: string, sealed: string): Promise<string>;
}

const SETTINGS = "mnm.settings.v1";
const KEY = "mnm.vault.key.v1";
const DETAILS = "details";
const PLACE = "place";

/**
 * The model key stays in Keystore storage, which suits small values only.
 * Details are one encrypted row, so many forms can be saved.
 */
export class Vault {
  private key: string | null = null;
  private saved: Settings = EMPTY;
  private tail: Promise<unknown> = Promise.resolve();
  private readonly p: VaultPort;
  constructor(p: VaultPort) { this.p = p; }

  /** One change at a time. A failed change does not block later ones. */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async write(name: string, text: string): Promise<void> {
    if (!this.key) {
      const key = await this.p.newKey();
      await this.p.setSecret(KEY, key);
      this.key = key;
    }
    await this.p.setRow(name, await this.p.seal(this.key, name, text));
  }

  /** `lost` is true when Android deleted the key, so older details cannot be read again. Other failures throw and delete nothing. */
  load(): Promise<{ settings: Settings; lost: boolean }> {
    return this.queue(async () => {
      const raw = await this.p.secret(SETTINGS);
      const { details: old = {}, ...rest } = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
      this.key = await this.p.secret(KEY);
      const row = await this.p.row(DETAILS);
      const lost = row !== null && this.key === null;
      if (lost) await this.p.deleteRows();
      let details: Record<string, string> = row !== null && this.key ? (JSON.parse(await this.p.open(this.key, DETAILS, row)) as Record<string, string>) : {};
      if (Object.keys(old).length > 0) {
        // Version 0.1.0 kept details next to the model key. Remove them there only after they are saved here.
        details = { ...old, ...details };
        await this.write(DETAILS, JSON.stringify(details));
        await this.p.setSecret(SETTINGS, JSON.stringify(rest));
      }
      this.saved = { ...EMPTY, ...rest, details };
      return { settings: this.saved, lost };
    });
  }

  save(s: Settings): Promise<void> {
    return this.queue(async () => {
      const { details, ...rest } = s;
      if (JSON.stringify(details) !== JSON.stringify(this.saved.details)) await this.write(DETAILS, JSON.stringify(details));
      await this.p.setSecret(SETTINGS, JSON.stringify(rest));
      this.saved = s;
    });
  }

  /** The page of the running task. An address can contain private text, so it is encrypted too. */
  setPlace(runId: string, url: string): Promise<void> { return this.queue(() => this.write(PLACE, JSON.stringify({ runId, url }))); }
  place(runId: string): Promise<string | null> {
    return this.queue(async () => {
      const row = await this.p.row(PLACE);
      if (!row || !this.key) return null;
      const v = JSON.parse(await this.p.open(this.key, PLACE, row)) as { runId: string; url: string };
      return v.runId === runId ? v.url : null;
    }).catch(() => null);
  }

  reset(): Promise<void> {
    return this.queue(async () => {
      await this.p.deleteRows(); await this.p.deleteSecret(KEY); await this.p.deleteSecret(SETTINGS);
      this.key = null; this.saved = EMPTY;
    });
  }
}
