// Domain errors shared by every backend layer.
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function check(
  ok: unknown,
  status: number,
  message: string,
): asserts ok {
  if (!ok) throw new Problem(status, message);
}
