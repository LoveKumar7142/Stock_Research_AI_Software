export const words = (text) =>
  [
    ...new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []).filter(
        (w) =>
          ![
            "what",
            "which",
            "with",
            "from",
            "that",
            "this",
            "have",
            "does",
            "about",
            "please",
            "tell",
            "show",
            "the",
            "and",
            "are",
            "for",
            "how",
          ].includes(w),
      ),
    ),
  ].slice(0, 20);
export const cosine = (a, b) => {
  if (a.length !== b.length) return 0;
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] ** 2;
    bb += b[i] ** 2;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
};
