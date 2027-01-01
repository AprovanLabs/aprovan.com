// Adds email addresses to the waitlist. It can write and can't read them back.
const { createHash, createHmac, randomBytes, timingSafeEqual } = require("node:crypto");

const LIMITS = { perAddress: 10, perDay: 5000, bits: 16, life: 600, body: 1024 };
const EMAIL = /^[a-z0-9_][a-z0-9_%+-]*(\.[a-z0-9_%+-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

const mac = (key, s) => createHmac("sha256", key).update(s).digest("hex").slice(0, 32);

// One IPv6 customer usually holds a whole /64, so count that as one address.
function network(ip = "") {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const all = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}

function solved(challenge, nonce, bits) {
  const h = createHash("sha256").update(`${challenge}:${nonce}`).digest();
  return h.readUInt32BE(0) >>> (32 - bits) === 0;
}

function reply(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(body),
  };
}
const fail = (status, error) => reply(status, { error });

// store.count(id, max, expires) adds one unless id is at max, and says whether it did.
// store.add(email, at) keeps the first signup for an address.
async function handle(event, { key, origin, store, now = Date.now(), limits = LIMITS }) {
  const { method, sourceIp } = event.requestContext?.http ?? {};
  const t = Math.floor(now / 1000);
  if (method === "GET" && event.rawPath === "/challenge") {
    const body = `${t + limits.life}.${randomBytes(12).toString("hex")}`;
    return reply(200, { challenge: `${body}.${mac(key, body)}`, bits: limits.bits });
  }
  if (method !== "POST" || event.rawPath !== "/join") return fail(404, "path");
  if (event.headers?.origin !== origin) return fail(403, "origin");

  let m;
  try {
    const raw = Buffer.from(event.body ?? "", event.isBase64Encoded ? "base64" : "utf8");
    if (raw.length > limits.body) return fail(413, "size");
    m = JSON.parse(raw.toString());
    if (!m || typeof m !== "object") throw 0;
  } catch {
    return fail(400, "body");
  }

  // People never see this field. Tell bots they succeeded.
  if (m.website) return reply(200, { ok: true });

  const email = typeof m.email === "string" ? m.email.trim().toLowerCase() : "";
  if (email.length > 254 || email.indexOf("@") > 64 || !EMAIL.test(email)) return fail(400, "email");

  const c = /^(\d{10,11})\.([0-9a-f]{24})\.([0-9a-f]{32})$/.exec(String(m.challenge));
  const nonce = String(m.nonce);
  if (
    !c ||
    !/^\d{1,12}$/.test(nonce) ||
    +c[1] < t ||
    !timingSafeEqual(Buffer.from(c[3]), Buffer.from(mac(key, `${c[1]}.${c[2]}`))) ||
    !solved(m.challenge, nonce, limits.bits)
  )
    return fail(400, "challenge");

  const hour = Math.floor(t / 3600);
  const day = Math.floor(t / 86400);
  const who = mac(key, `${hour}:${network(sourceIp)}`);
  if (!(await store.count(`limit#${who}`, limits.perAddress, (hour + 1) * 3600))) return fail(429, "busy");
  if (!(await store.count(`used#${c[2]}`, 1, +c[1] + 60))) return fail(400, "challenge");
  if (!(await store.count(`day#${day}`, limits.perDay, (day + 2) * 86400))) return fail(503, "full");

  await store.add(email, new Date(now).toISOString());
  return reply(200, { ok: true });
}

function dynamo(TableName) {
  const { DynamoDBClient, PutItemCommand, UpdateItemCommand } = require("@aws-sdk/client-dynamodb");
  const db = new DynamoDBClient({ maxAttempts: 4 });
  const send = (cmd) =>
    db.send(cmd).then(
      () => true,
      (e) => {
        if (e.name === "ConditionalCheckFailedException") return false;
        throw e;
      },
    );
  return {
    count: (id, max, expires) =>
      send(
        new UpdateItemCommand({
          TableName,
          Key: { id: { S: id } },
          UpdateExpression: "SET expires = :e ADD n :one",
          ConditionExpression: "attribute_not_exists(n) OR n < :max",
          ExpressionAttributeValues: { ":e": { N: `${expires}` }, ":one": { N: "1" }, ":max": { N: `${max}` } },
        }),
      ),
    add: (email, at) =>
      send(
        new PutItemCommand({
          TableName,
          Item: { id: { S: `signup#${email}` }, email: { S: email }, at: { S: at } },
          ConditionExpression: "attribute_not_exists(id)",
        }),
      ),
  };
}

let store;
async function handler(event) {
  const { KEY: key, ORIGIN: origin, TABLE } = process.env;
  store ??= dynamo(TABLE);
  try {
    return await handle(event, { key, origin, store });
  } catch (e) {
    // The name only, so no address reaches the logs.
    console.error(e.name);
    return fail(503, "unavailable");
  }
}

module.exports = { handle, handler, network, LIMITS };
