/**
 * Fehler, die als verständliche Meldung bei der Person ankommen sollen.
 * message ist Du-Form und sagt, was zu tun ist. fields enthält Fehler je Formularfeld.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
  }
}
