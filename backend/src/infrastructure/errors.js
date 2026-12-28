export class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}
export function requireThat(ok, status, detail) {
  if (!ok) throw new HttpError(status, detail);
}
