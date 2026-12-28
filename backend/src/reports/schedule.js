import { istDay } from "../infrastructure/time.js";

export function nextDaily(time, after = Date.now()) {
  const [hours, minutes] = time.split(":").map(Number);
  let result =
    Date.parse(istDay(new Date(after)) + "T00:00:00+05:30") +
    (hours * 60 + minutes) * 60000;
  if (result <= after) result += 86400000;
  while ([0, 6].includes(new Date(result + 330 * 60000).getUTCDay()))
    result += 86400000;
  return result;
}
