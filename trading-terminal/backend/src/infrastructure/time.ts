export const dayOf = (n: number) => new Date(n + 19800000).toISOString().slice(0, 10);
