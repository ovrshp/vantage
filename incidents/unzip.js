// The text of the first file in a zip, with what the browser has built in.
export async function unzip(buffer) {
  const v = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  const dir = v.getUint32(end + 16, true);                       // the directory has the sizes even when the file header does not
  const method = v.getUint16(dir + 10, true), size = v.getUint32(dir + 20, true), at = v.getUint32(dir + 42, true);
  const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  const body = new Blob([new Uint8Array(buffer, start, size)]);
  if (method === 0) return body.text();
  if (method !== 8) throw new Error('unknown zip method ' + method);
  return new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}
