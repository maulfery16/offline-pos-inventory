/**
 * Sums the uncompressed sizes recorded in an .xlsx (ZIP) central directory
 * without decompressing the file, so a zip bomb can be rejected up front.
 * Returns -1 when the buffer isn't a readable ZIP — the caller should then
 * proceed (the normal parse will validate the file).
 */
export function xlsxUncompressedSize(buffer: Buffer): number {
  // End of Central Directory record signature "PK\x05\x06".
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return -1;

  const entryCount = buffer.readUInt16LE(eocd + 10);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  if (cdOffset + 46 > buffer.length) return -1;

  let total = 0;
  let offset = cdOffset;
  for (let n = 0; n < entryCount; n++) {
    // Central directory file header signature "PK\x01\x02".
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      return -1;
    }
    total += buffer.readUInt32LE(offset + 24); // uncompressed size
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return total;
}
