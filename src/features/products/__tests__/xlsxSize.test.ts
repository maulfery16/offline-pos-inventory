import { describe, expect, it } from 'vitest';
import { xlsxUncompressedSize } from '.././xlsxSize';

/** Builds a minimal stored (uncompressed) ZIP with the given entries. */
function buildZip(entries: { name: string; data: Buffer }[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(entry.data.length, 18); // compressed size (stored)
    localHeader.writeUInt32LE(entry.data.length, 22); // uncompressed size
    localHeader.writeUInt16LE(name.length, 26);
    local.push(localHeader, name, entry.data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt32LE(entry.data.length, 20); // compressed size
    cd.writeUInt32LE(entry.data.length, 24); // uncompressed size
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42); // local header offset
    central.push(cd, name);

    offset += 30 + name.length + entry.data.length;
  }

  const centralBuffer = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...local, centralBuffer, eocd]);
}

describe('xlsxUncompressedSize', () => {
  it('returns -1 for a non-ZIP buffer', () => {
    expect(xlsxUncompressedSize(Buffer.from('not a zip file at all'))).toBe(-1);
  });

  it('sums the uncompressed sizes from the central directory', () => {
    const zip = buildZip([
      { name: 'a.txt', data: Buffer.alloc(100) },
      { name: 'b.txt', data: Buffer.alloc(250) },
    ]);
    expect(xlsxUncompressedSize(zip)).toBe(350);
  });
});
