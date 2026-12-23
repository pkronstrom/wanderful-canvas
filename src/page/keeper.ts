/** `edit`: not saved yet. `mine`: could not be saved over what somebody else wrote. */
export type Slot = "edit" | "mine";
export type Kept = { text: string; base: string };
export type Told = { problem?: string; unsaved?: boolean };
type Host = {
  read(hash: string): Promise<string>;
  /** `based`: the content that was changed. Gives nothing when it failed. */
  save(text: string, based: string): Promise<{ hash: string } | "conflict" | undefined>;
  /** Puts it in a box of its own. Gives whether that worked. */
  copy(text: string): Promise<boolean>;
  /** Gives the plugin new content. What it saves says on which `rev` it was made. */
  show(text: string, rev: number): void;
  tell(what: Told): void;
  /** Outlives the page. */
  load(slot: Slot): Kept | undefined;
  store(slot: Slot, kept: Kept | undefined): void;
};

/** Saves what a plugin changes in a file. Nothing the user did is dropped: it is saved, still waiting, or in a box of its own. */
export class Keeper {
  /** What the plugin has. A frame that starts again gets this. */
  text = "";
  rev = 0;
  /** The content in the file that `text` comes from. */
  private base = "";
  private now = "";
  private busy = false;
  private next: string | undefined;
  /** Older content that is no news. */
  private skip = "";
  private mine: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private host: Host, private pause = 300) {}

  /** Goes on with what was left over when it was closed before. */
  resume(): void {
    this.mine = this.host.load("mine")?.text;
    if (this.mine !== undefined) void this.putAside();
    const left = this.host.load("edit");
    if (!left) return;
    [this.base, this.text, this.next] = [left.base, left.text, left.text];
    this.host.show(left.text, ++this.rev);
    void this.save();
  }

  /** The file has this content now. */
  arrived(hash: string): Promise<void> {
    this.now = hash;
    return this.sync();
  }

  edited(text: string, rev: number): void {
    // Made on content that is not the newest any more.
    if (rev !== this.rev) return this.aside(text);
    this.text = this.next = text;
    this.host.store("edit", { text, base: this.base });
    void this.save();
  }

  again(): void {
    if (this.mine !== undefined) void this.putAside();
    if (this.next !== undefined) void this.save();
    void this.sync();
  }

  private async sync(): Promise<void> {
    const { now } = this;
    // Our own change has arrived, so whatever comes after it is news, also when it is what was there before.
    if (now === this.base) this.skip = "";
    if (!now || this.busy || this.next !== undefined || now === this.base || now === this.skip) return;
    try {
      const text = await this.host.read(now);
      if (this.now !== now || this.busy || this.next !== undefined || this.base === now) return;
      [this.base, this.text] = [now, text];
      this.host.show(text, ++this.rev);
      this.host.tell({ problem: undefined });
    } catch (error) {
      // An older one may be gone already when the next has come.
      if (this.now === now) this.host.tell({ problem: error instanceof Error ? error.message : String(error) });
    }
  }

  private async save(): Promise<void> {
    if (this.busy || this.next === undefined) return;
    const text = this.next;
    this.next = undefined;
    this.busy = true;
    // Until we hear of our own change, the older content is no news.
    const was = this.now;
    const done = await this.host.save(text, this.base);
    this.busy = false;
    if (done === "conflict") {
      const last = this.next ?? text;
      this.next = undefined;
      // The newer content may not have arrived yet.
      this.skip = this.now === this.base ? this.now : "";
      this.base = "";
      this.rev++;
      this.aside(last);
      this.host.store("edit", undefined);
      this.host.tell({ unsaved: false });
    } else if (done) {
      this.base = done.hash;
      this.skip = this.now === done.hash ? "" : was;
      this.host.store("edit", this.next === undefined ? undefined : { text: this.next, base: this.base });
      this.host.tell({ problem: undefined, unsaved: this.mine !== undefined && !this.timer });
    } else if (this.next === undefined) {
      this.next = text;
      return this.host.tell({ unsaved: true });
    }
    // A pause, so a plugin cannot keep the disk busy.
    if (this.next !== undefined) setTimeout(() => void this.save(), this.pause);
    else void this.sync();
  }

  /** Waits a moment, because more changes on the older content can be on their way. */
  private aside(text: string): void {
    this.mine = text;
    this.host.store("mine", { text, base: "" });
    this.timer ??= setTimeout(() => void this.putAside(), this.pause);
  }
  private async putAside(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const text = this.mine;
    if (text === undefined) return;
    this.mine = undefined;
    const done = await this.host.copy(text);
    if (this.mine !== undefined) return; // newer ones have their own turn
    if (done) return this.host.store("mine", undefined);
    this.mine = text;
    this.host.tell({ unsaved: true });
  }
}
