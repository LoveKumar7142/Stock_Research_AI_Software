import { createClient } from "redis";
import { Fault } from "./config.js";
const memory = new Map<string, { value: string; until: number }>();
let redis: ReturnType<typeof createClient> | undefined;
export async function initCache() {
  if (process.env.REDIS_URL) {
    redis = createClient({ url: process.env.REDIS_URL });
    redis.on("error", () => console.error(JSON.stringify({ event: "redis.unavailable" })));
    await redis.connect();
  }
}
export async function closeCache() {
  await redis?.quit();
  redis = undefined;
  memory.clear();
}
export async function readCache(k: string) {
  if (redis) return redis.get(k);
  const o = memory.get(k);
  if (o && o.until > Date.now()) return o.value;
  memory.delete(k);
  return null;
}
export async function writeCache(k: string, v: string, ttl: number) {
  if (redis) await redis.setEx(k, ttl, v);
  else {
    memory.set(k, { value: v, until: Date.now() + ttl * 1000 });
    if (memory.size > 1200) for (const [key, m] of memory) if (m.until <= Date.now()) memory.delete(key);
  }
}
export async function limit(key: string, max: number, seconds: number) {
  const k = "rate:" + key + ":" + Math.floor(Date.now() / (seconds * 1000));
  let count;
  if (redis)
    count = Number(
      await redis.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        { keys: [k], arguments: [String(seconds + 1)] },
      ),
    );
  else {
    const now = Date.now(),
      v = memory.get(k);
    count = Number(v && v.until > now ? v.value : 0) + 1;
    await writeCache(k, String(count), seconds + 1);
  }
  if (count > max) throw new Fault(429, "Too many requests. Try again shortly.");
}
export async function dedupGate<T>(key: string, fn: () => Promise<T>) {
  if (!redis) return fn();
  const token = crypto.randomUUID(),
    k = "busy:" + key;
  if (!(await redis.set(k, token, { NX: true, EX: 15 })))
    throw new Fault(409, "Command is being processed. Retry with the same key.");
  try {
    return await fn();
  } finally {
    await redis.eval(
      "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
      { keys: [k], arguments: [token] },
    );
  }
}
