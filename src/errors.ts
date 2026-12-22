/** Something the user can correct. The page shows the message. */
export class UserError extends Error {}

/** Somebody else changed it in the meantime. Carries what it says now. */
export class Changed extends UserError {
  constructor(readonly text: string, readonly stamp: string, what = "note") {
    super(`This ${what} was changed in another program.`);
  }
}
