const scope = new TextEncoder();
const recordPattern = /^sealed-[0-9]{4}\.bin$/;
const metadataRecord = "sealed-0000.bin";

export class InvalidCode extends Error {}

async function readRecord(key, record, signal) {
  if (!recordPattern.test(record)) throw new Error("Invalid asset reference.");
  const response = await fetch(new URL(record, import.meta.url), {
    signal, credentials: "omit", redirect: "error",
  });
  if (!response.ok) throw new Error("An encrypted file could not be loaded.");
  const sealed = new Uint8Array(await response.arrayBuffer());
  if (sealed.byteLength < 28) throw new Error("Incomplete encrypted file.");
  return crypto.subtle.decrypt({
    name: "AES-GCM",
    iv: sealed.subarray(0, 12),
    additionalData: scope.encode("memory-lane/v1/" + record),
    tagLength: 128,
  }, key, sealed.subarray(12));
}

export async function unlockVault(code) {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) throw new Error("HTTPS is required.");
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new InvalidCode();

  const base64 = code.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=");
  if (btoa(binary).slice(0, -1) !== base64) throw new InvalidCode();
  const raw = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  let key;
  try {
    key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  } finally {
    raw.fill(0);
  }

  let clear;
  try {
    clear = await readRecord(key, metadataRecord);
  } catch (error) {
    if (error.name === "OperationError") throw new InvalidCode();
    throw error;
  }

  const bytes = new Uint8Array(clear);
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } finally {
    bytes.fill(0);
  }
  if (data.version !== 1 || !Array.isArray(data.manifest?.chapters) || !data.manifest.chapters.length) {
    throw new Error("This scrapbook could not be read.");
  }

  return {
    ...data,
    async url(asset, signal) {
      if (!asset || !/^(image|video)\/[a-z0-9.+-]+$/i.test(asset.type)) throw new Error("Invalid media reference.");
      const buffer = await readRecord(key, asset.record, signal);
      const plaintext = new Uint8Array(buffer);
      try {
        if (signal?.aborted) throw new DOMException("Media request cancelled.", "AbortError");
        return URL.createObjectURL(new Blob([plaintext], { type: asset.type }));
      } finally {
        plaintext.fill(0);
      }
    },
  };
}
