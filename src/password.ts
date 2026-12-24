import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "./errors.ts";
import { privateDir } from "./store/paths.ts";

const SHORTEST = 12;
/** More at once would let somebody fill the memory, which each check needs a lot of. */
const LONGEST = 200;
/** Wrong ones in a row that cost nothing, for a slip of the finger. */
const FREE = 4;
const LONGEST_WAIT = 5 * 60_000;
const fileIn = (dir: string) => join(dir, "password");

/** Lets pages sign in with a password. Whoever is signed in is out after the next start, because the key goes too. */
export async function setPassword(dir: string, password: string): Promise<void> {
  if (password.length < SHORTEST || password.length > LONGEST) throw new UserError(`Take a password of ${SHORTEST} to ${LONGEST} characters.`);
  const file = fileIn(privateDir(dir));
  writeFileSync(`${file}.new`, await Bun.password.hash(password), { mode: 0o600 });
  renameSync(`${file}.new`, file);
  rmSync(join(dir, "key.json"), { force: true });
}

/**
 * Signs pages in, when a password was set. Tries are counted for everyone together: behind another server all come from one address.
 * So somebody who guesses can keep the user waiting, but not get in.
 */
export class Door {
  private wrong = 0;
  private until = 0;
  private busy = false;
  constructor(private dir: string, private secret: string, private now = Date.now) {}

  open(): boolean {
    return existsSync(fileIn(this.dir));
  }

  /** The key for the page. */
  async enter(password: unknown): Promise<string> {
    if (!this.open()) throw new UserError("No password is set here.");
    const wait = Math.ceil((this.until - this.now()) / 1000);
    if (wait > 0) throw new UserError(`Too many wrong passwords. Try again in ${wait} seconds.`);
    if (this.busy) throw new UserError("Another sign-in is being checked. Try again.");
    this.busy = true;
    try {
      const right = typeof password === "string" && password.length <= LONGEST && (await Bun.password.verify(password, readFileSync(fileIn(this.dir), "utf8")));
      if (!right) {
        this.wrong++;
        if (this.wrong > FREE) this.until = this.now() + Math.min(LONGEST_WAIT, 5000 * 2 ** (this.wrong - FREE - 1));
        throw new UserError("This is not the password.");
      }
      this.wrong = 0;
      return this.secret;
    } finally {
      this.busy = false;
    }
  }
}
