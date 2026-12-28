export const isoNow = () => new Date().toISOString();
export const istDay = (now = new Date()) =>
  new Date(+now + 330 * 60000).toISOString().slice(0, 10);
