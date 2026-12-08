// Stable IDs make retries safe. Hash the full source ID and destination rather
// than XORing dates, which can cancel out during repeated daily carries.
export async function carryIds(sourceId: string, destination: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`little-list:carry:${sourceId}:${destination}`),
    ),
  );
  function uuid(offset: number) {
    const part = bytes.slice(offset, offset + 16);
    part[6] = (part[6] & 0x0f) | 0x80;
    part[8] = (part[8] & 0x3f) | 0x80;
    const hex = Array.from(part, (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return { block: uuid(0), task: uuid(16) };
}
