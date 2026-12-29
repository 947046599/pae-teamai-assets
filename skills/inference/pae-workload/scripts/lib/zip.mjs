import fs from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import zlib from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

let crcTable;

function makeCrcTable() {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[n] = c >>> 0;
  }
  return crcTable;
}

function crc32Update(crc, buffer) {
  const table = makeCrcTable();
  for (let i = 0; i < buffer.length; i += 1) {
    crc = table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc;
}

function crc32(buffer) {
  return (crc32Update(0xffffffff, buffer) ^ 0xffffffff) >>> 0;
}

function normalizeEntryName(rawName) {
  let name = String(rawName || '').replace(/\\/g, '/');
  if (name.startsWith('./')) name = name.slice(2);
  if (name.startsWith('/')) throw new Error(`ZIP 含绝对路径条目: ${rawName}`);
  const parts = name.split('/');
  if (parts.some((part) => part === '..')) {
    throw new Error(`ZIP 含越界路径条目: ${rawName}`);
  }
  return name.replace(/\/+/g, '/');
}

function findEocd(buffer) {
  const min = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= min; offset -= 1) {
    if (buffer.readUInt32LE(offset) !== EOCD_SIG) continue;
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) return offset;
  }
  return -1;
}

function parseCentralEntries(buffer, centralOffset, centralSize, entriesTotal) {
  const entries = [];
  const byName = new Map();
  let cursor = centralOffset;
  for (let index = 0; index < entriesTotal; index += 1) {
    if (cursor + 46 > centralOffset + centralSize
        || buffer.readUInt32LE(cursor) !== CENTRAL_SIG) {
      throw new Error('ZIP 中央目录损坏');
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    if (cursor + 46 + nameLength + extraLength + commentLength > centralOffset + centralSize) {
      throw new Error('ZIP 中央目录条目越界');
    }
    const nameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLength);
    const rawName = new TextDecoder('utf-8', { fatal: false }).decode(nameBytes);
    const name = normalizeEntryName(rawName);
    const isDirectory = name.endsWith('/');
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error('暂不支持 ZIP64 条目');
    }
    if (uncompressedSize > MAX_ENTRY_BYTES) {
      throw new Error(`ZIP 条目过大: ${name}`);
    }
    if (flags & 0x0001) throw new Error(`暂不支持加密 ZIP 条目: ${name}`);
    const entry = {
      index,
      name: isDirectory ? name.slice(0, -1) : name,
      isDirectory,
      flags,
      method,
      expectedCrc,
      compressedSize,
      uncompressedSize,
      localOffset,
    };
    entries.push(entry);
    if (!isDirectory) {
      if (byName.has(name)) throw new Error(`ZIP 含重复文件条目: ${name}`);
      byName.set(name, entry);
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return { entries, byName };
}

export function inspectZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('ZIP 文件过小或不完整');
  }
  const eocdOffset = findEocd(buffer);
  if (eocdOffset < 0) throw new Error('无法找到 ZIP 中央目录');
  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesDisk = buffer.readUInt16LE(eocdOffset + 8);
  const entriesTotal = buffer.readUInt16LE(eocdOffset + 10);
  const centralSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (
    diskNumber === 0xffff ||
    centralDisk === 0xffff ||
    entriesDisk === 0xffff ||
    entriesTotal === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  ) {
    throw new Error('暂不支持 ZIP64 输入');
  }
  if (diskNumber !== 0 || centralDisk !== 0 || entriesDisk !== entriesTotal) {
    throw new Error('暂不支持分卷 ZIP 输入');
  }
  if (centralOffset + centralSize > buffer.length) {
    throw new Error('ZIP 中央目录超出文件范围');
  }
  const { entries, byName } = parseCentralEntries(
    buffer, centralOffset, centralSize, entriesTotal,
  );

  function readEntry(entryOrName) {
    const entry = typeof entryOrName === 'string' ? byName.get(entryOrName) : entryOrName;
    if (!entry || entry.isDirectory) throw new Error('ZIP 文件条目不存在');
    const localOffset = entry.localOffset;
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw new Error(`ZIP 本地文件头损坏: ${entry.name}`);
    }
    const nameLength = buffer.readUInt16LE(localOffset + 26);
    const extraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + nameLength + extraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buffer.length) throw new Error(`ZIP 文件数据超出范围: ${entry.name}`);
    const compressed = buffer.subarray(dataStart, dataEnd);
    let output;
    if (entry.method === 0) {
      output = Buffer.from(compressed);
    } else if (entry.method === 8) {
      try {
        output = zlib.inflateRawSync(compressed, {
          maxOutputLength: Math.min(MAX_ENTRY_BYTES, entry.uncompressedSize + 1),
        });
      } catch (error) {
        throw new Error(`ZIP 解压失败: ${entry.name}`, { cause: error });
      }
    } else {
      throw new Error(`不支持的 ZIP 压缩方式 ${entry.method}: ${entry.name}`);
    }
    if (output.length !== entry.uncompressedSize) {
      throw new Error(`ZIP 条目长度不一致: ${entry.name}`);
    }
    if (crc32(output) !== entry.expectedCrc) {
      throw new Error(`ZIP 条目校验失败: ${entry.name}`);
    }
    return output;
  }

  return {
    entries,
    readEntry,
    has(name) {
      return byName.has(normalizeEntryName(name));
    },
  };
}

function readFileRange(fd, position, length) {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const count = fs.readSync(fd, buffer, done, length - done, position + done);
    if (!count) throw new Error('ZIP 文件读取不完整');
    done += count;
  }
  return buffer;
}

export function inspectZipFile(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size < 22) throw new Error('ZIP 文件过小或不完整');
  const tailSize = Math.min(stat.size, 65_557);
  const fd = fs.openSync(filePath, 'r');
  let tail;
  let central;
  let entriesTotal = 0;
  try {
    tail = readFileRange(fd, stat.size - tailSize, tailSize);
    const eocdInTail = findEocd(tail);
    if (eocdInTail < 0) throw new Error('无法找到 ZIP 中央目录');
    const diskNumber = tail.readUInt16LE(eocdInTail + 4);
    const centralDisk = tail.readUInt16LE(eocdInTail + 6);
    const entriesDisk = tail.readUInt16LE(eocdInTail + 8);
    entriesTotal = tail.readUInt16LE(eocdInTail + 10);
    const centralSize = tail.readUInt32LE(eocdInTail + 12);
    const centralOffset = tail.readUInt32LE(eocdInTail + 16);
    if (
      diskNumber === 0xffff ||
      centralDisk === 0xffff ||
      entriesDisk === 0xffff ||
      entriesTotal === 0xffff ||
      centralSize === 0xffffffff ||
      centralOffset === 0xffffffff
    ) {
      throw new Error('暂不支持 ZIP64 输入');
    }
    if (diskNumber !== 0 || centralDisk !== 0 || entriesDisk !== entriesTotal) {
      throw new Error('暂不支持分卷 ZIP 输入');
    }
    if (centralOffset + centralSize > stat.size) {
      throw new Error('ZIP 中央目录超出文件范围');
    }
    central = readFileRange(fd, centralOffset, centralSize);
  } finally {
    fs.closeSync(fd);
  }
  const { entries, byName } = parseCentralEntries(
    central, 0, central.length, entriesTotal,
  );
  async function readText(entryOrName) {
    const entry = typeof entryOrName === 'string' ? byName.get(entryOrName) : entryOrName;
    if (!entry || entry.isDirectory) throw new Error('ZIP 文件条目不存在');
    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(`不支持的 ZIP 压缩方式 ${entry.method}: ${entry.name}`);
    }
    const localFd = fs.openSync(filePath, 'r');
    let header;
    try {
      if (entry.localOffset + 30 > stat.size) {
        throw new Error(`ZIP 本地文件头损坏: ${entry.name}`);
      }
      header = readFileRange(localFd, entry.localOffset, 30);
    } finally {
      fs.closeSync(localFd);
    }
    if (header.readUInt32LE(0) !== LOCAL_SIG) {
      throw new Error(`ZIP 本地文件头损坏: ${entry.name}`);
    }
    const dataStart = entry.localOffset + 30
      + header.readUInt16LE(26) + header.readUInt16LE(28);
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > stat.size) throw new Error(`ZIP 文件数据超出范围: ${entry.name}`);
    if (entry.compressedSize === 0) {
      if (entry.uncompressedSize !== 0 || entry.expectedCrc !== 0) {
        throw new Error(`ZIP 条目长度不一致: ${entry.name}`);
      }
      return '';
    }
    const raw = fs.createReadStream(filePath, {
      start: dataStart,
      end: dataEnd - 1,
      highWaterMark: 64 * 1024,
    });
    const stream = entry.method === 8 ? raw.pipe(zlib.createInflateRaw()) : raw;
    const decoder = new StringDecoder('utf8');
    const chunks = [];
    let crc = 0xffffffff;
    let total = 0;
    let tooLong = false;
    try {
      for await (const chunk of stream) {
        total += chunk.length;
        if (total > entry.uncompressedSize || total > MAX_ENTRY_BYTES) {
          tooLong = true;
          stream.destroy();
          break;
        }
        crc = crc32Update(crc, chunk);
        chunks.push(decoder.write(chunk));
      }
    } catch (error) {
      throw new Error(`ZIP 解压失败: ${entry.name}`, { cause: error });
    } finally {
      raw.destroy();
    }
    chunks.push(decoder.end());
    if (tooLong || total !== entry.uncompressedSize) {
      throw new Error(`ZIP 条目长度不一致: ${entry.name}`);
    }
    if (((crc ^ 0xffffffff) >>> 0) !== entry.expectedCrc) {
      throw new Error(`ZIP 条目校验失败: ${entry.name}`);
    }
    return chunks.join('');
  }
  return {
    entries,
    readText,
    has(name) {
      return byName.has(normalizeEntryName(name));
    },
  };
}
