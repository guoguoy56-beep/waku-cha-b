// Generate a symmetric AES-GCM key for one conversation.
export async function generateKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, ["encrypt", "decrypt"]);
}

// Encrypt plaintext to base64 ciphertext + IV (AES-GCM).
export async function encryptText(
  key: CryptoKey,
  text: string
): Promise<{ iv: string; data: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    encoded
  );
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
}

// Decrypt base64 ciphertext back to plaintext.
export async function decryptText(
  key: CryptoKey,
  ivB64: string,
  dataB64: string
): Promise<string> {
  const iv = fromBase64(ivB64);
  const data = fromBase64(dataB64);
  const buffer = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength
  ) as unknown as BufferSource;
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    buffer
  );
  return new TextDecoder().decode(plain);
}

// Convert bytes to base64 (for JSON transport).
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

// Convert base64 back to bytes.
function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}
