export class Fault extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function insist(ok: unknown, msg: string, status = 422): asserts ok {
  if (!ok) throw new Fault(status, msg);
}
