export const round = (value, digits = 0) => {
  const scale = 10 ** digits;
  const n = value * scale;
  const floor = Math.floor(n);
  // Match Python's ties-to-even for existing indicator/ledger contracts.
  const result =
    n - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(n);
  return result / scale;
};
export const mean = (values) =>
  values.reduce((sum, n) => sum + n, 0) / values.length;
