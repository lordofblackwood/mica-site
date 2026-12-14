import { validateAmrap as validateSnapshot } from "./weekly-amrap-history.mjs";
export const SYNC_ENDPOINT = "https://powerlevel-sync.micak27.chatgpt.site";
const b64 = (bytes) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
};
const unb64 = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
export function cleanCode(text) {
  const code = String(text).trim();
  if (!/^pl1_[\w-]{43}$/.test(code))
    throw new Error("Paste the complete connection code from Powerlevel.");
  const bytes = unb64(code.slice(4));
  if (bytes.length !== 32 || `pl1_${b64(bytes)}` !== code)
    throw new Error("That connection code is invalid.");
  return code;
}
async function keyFor(code) {
  return crypto.subtle.importKey(
    "raw",
    unb64(cleanCode(code).slice(4)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function authFor(code) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`powerlevel-auth:${cleanCode(code)}`),
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export async function encryptSnapshot(code, snapshot) {
  validateSnapshot(snapshot, snapshot.source);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(snapshot));
  const cipher = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode(snapshot.source),
    },
    await keyFor(code),
    data,
  );
  return { version: 1, iv: b64(iv), ciphertext: b64(new Uint8Array(cipher)) };
}
export async function decryptSnapshot(code, envelope, source) {
  if (
    envelope?.version !== 1 ||
    typeof envelope.iv !== "string" ||
    typeof envelope.ciphertext !== "string"
  )
    throw new Error("The encrypted history is invalid.");
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: unb64(envelope.iv),
        additionalData: new TextEncoder().encode(source),
      },
      await keyFor(code),
      unb64(envelope.ciphertext),
    );
    return validateSnapshot(
      JSON.parse(new TextDecoder().decode(plaintext)),
      source,
    );
  } catch {
    throw new Error(
      "History could not be unlocked. Check that all connected apps use the same connection code.",
    );
  }
}

// Compare-and-swap under a source key unique to Weekly AMRAP.
export async function syncAmrap(code, snapshot, { endpoint = SYNC_ENDPOINT, fetcher = fetch } = {}) {
  validateSnapshot(snapshot, "amrap");
  if (!snapshot.writer) throw new Error("This installation has no sync identity.");
  const path = endpoint + "/api/history/amrap";
  const auth = { Authorization: `Bearer ${await authFor(code)}` };
  const request = (options) => fetcher(path, {
    ...options, cache: "no-store", signal: AbortSignal.timeout(10000),
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const incoming = await request({ headers: auth });
    const precondition = {};
    if (incoming.status === 404 && (await incoming.json()).error === "Not connected") {
      if (!snapshot.events.length) return { synced: false };
      precondition["If-None-Match"] = "*";
    } else if (incoming.ok) {
      const body = await incoming.json();
      const remote = await decryptSnapshot(code, body, "amrap");
      if (remote.writer !== snapshot.writer)
        throw new Error("This code already has a Weekly AMRAP tracker. Sync from the installation that owns that log.");
      if (JSON.stringify(remote.events) === JSON.stringify(snapshot.events))
        return { synced: true };
      if (!/^"[^"\\]+"$/.test(body.snapshotEtag ?? ""))
        throw new Error("The relay did not provide a safe history version.");
      precondition["If-Match"] = body.snapshotEtag;
    } else {
      throw new Error("Could not reach Powerlevel sync. Your sets are saved here.");
    }
    const result = await request({
      method: "PUT", body: JSON.stringify(await encryptSnapshot(code, snapshot)),
      headers: { ...auth, "Content-Type": "application/json", ...precondition },
    });
    if (result.ok) return { synced: true };
    if (result.status !== 412)
      throw new Error("Could not sync to Powerlevel. Your sets are saved here.");
  }
  throw new Error("Another tab updated the log. Reopen Weekly AMRAP to retry.");
}
