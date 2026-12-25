const fs = require('fs');
// GGUF v2/v3 little-endian structure. Read bounded chunks and seek past large
// tokenizer arrays; never load the entire model or a fixed metadata window.
// Reference: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
const widths = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const blocks = {
  0: [1, 4], 1: [1, 2], 2: [32, 18], 3: [32, 20], 6: [32, 22], 7: [32, 24], 8: [32, 34], 9: [32, 40],
  10: [256, 84], 11: [256, 110], 12: [256, 144], 13: [256, 176], 14: [256, 210], 15: [256, 292],
  16: [256, 66], 17: [256, 74], 18: [256, 98], 19: [256, 50], 20: [32, 18], 21: [256, 110],
  22: [256, 82], 23: [256, 136], 24: [1, 1], 25: [1, 2], 26: [1, 4], 27: [1, 8], 28: [1, 8],
  29: [256, 56], 30: [1, 2], 34: [256, 54], 35: [256, 66], 39: [32, 17],
};
function readGguf(file, { tensors = false, deep = false } = {}) {
  const metadata = {}, info = { metadata, tensorCount: 0, parameters: 0, unknownTensorTypes: [] };
  let fd;
  try {
    fd = fs.openSync(file, 'r'); const stat = fs.fstatSync(fd); info.size = stat.size; info.modifiedAt = stat.mtimeMs;
    let offset = 0, cache = Buffer.alloc(0), cacheStart = 0;
    function bounds(length) { if (!Number.isSafeInteger(length) || length < 0 || offset + length > stat.size) throw Error('GGUF 数据超出文件边界，文件可能被截断'); }
    function bytes(length) {
      bounds(length);
      if (offset < cacheStart || offset + length > cacheStart + cache.length) {
        cacheStart = offset; cache = Buffer.alloc(Math.min(Math.max(65536, length), stat.size - offset));
        const count = fs.readSync(fd, cache, 0, cache.length, offset); cache = cache.subarray(0, count);
      }
      const result = cache.subarray(offset - cacheStart, offset - cacheStart + length); offset += length;
      if (result.length !== length) throw Error('GGUF 文件读取不完整'); return result;
    }
    const u32 = () => bytes(4).readUInt32LE();
    const u64 = () => { const value = bytes(8).readBigUInt64LE(); if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('GGUF 数值超出安全范围'); return Number(value); };
    const skip = length => { bounds(length); offset += length; };
    function string(keep = true) { const length = u64(); if (!keep) { skip(length); return; } if (length > 1024 * 1024) throw Error('GGUF 字符串字段过大'); return bytes(length).toString('utf8'); }
    function value(type, keep, depth = 0) {
      if (depth > 4) throw Error('GGUF 数组嵌套过深');
      if (type === 8) return string(keep);
      if (type === 9) {
        const elementType = u32(), count = u64();
        if (widths[elementType]) skip(widths[elementType] * count);
        else { if (count > stat.size / 8) throw Error('GGUF 数组数量无效'); for (let i = 0; i < count; i++) value(elementType, false, depth + 1); }
        return;
      }
      const size = widths[type]; if (!size) throw Error(`未知 GGUF 元数据类型 ${type}`);
      if (!keep) { skip(size); return; }
      const data = bytes(size);
      return ({ 0: () => data.readUInt8(), 1: () => data.readInt8(), 2: () => data.readUInt16LE(), 3: () => data.readInt16LE(), 4: () => data.readUInt32LE(), 5: () => data.readInt32LE(), 6: () => data.readFloatLE(), 7: () => data[0] !== 0, 10: () => Number(data.readBigUInt64LE()), 11: () => Number(data.readBigInt64LE()), 12: () => data.readDoubleLE() })[type]();
    }
    if (bytes(4).toString('ascii') !== 'GGUF') throw Error('文件头不是 GGUF');
    const version = u32(); if (![2, 3].includes(version)) throw Error(`不支持的 GGUF 版本 ${version}`); info.version = version;
    info.tensorCount = u64(); const count = u64();
    if (count > stat.size / 12 || info.tensorCount > stat.size / 24) throw Error('GGUF 元数据或 tensor 数量无效');
    for (let i = 0; i < count; i++) {
      const key = string(), type = u32();
      const keep =
        /^general\./.test(key) ||
        /context_length$|block_count$|embedding_length$|attention\.head_count(?:_kv)?$|attention\.key_length$|adapter\.type$|clip\.has_.*encoder$/.test(key) ||
        (deep && (/^tokenizer\.chat_template$|^tokenizer\.ggml\.model$|rope\.freq_base$|rope\.scaling\.type$|expert_count$|expert_used_count$/.test(key)));
      const item = value(type, keep); if (keep && item !== undefined) metadata[key] = item;
    }
    if (tensors) {
      const entries = [], names = new Set();
      for (let i = 0; i < info.tensorCount; i++) {
        const name = string(), dimensions = u32();
        if (names.has(name)) throw Error('GGUF tensor 名称重复'); names.add(name);
        if (dimensions < 1 || dimensions > 4) throw Error('GGUF tensor 维度无效');
        let elements = 1, first;
        for (let d = 0; d < dimensions; d++) { const length = u64(); if (!d) first = length; elements *= length; if (!length || !Number.isSafeInteger(elements)) throw Error('GGUF tensor 大小无效'); }
        const type = u32(), tensorOffset = u64(), block = blocks[type];
        if (block && first % block[0]) throw Error('GGUF tensor 的量化块长度无效');
        entries.push({ tensorOffset, byteLength: block ? elements / block[0] * block[1] : undefined });
        if (!block) info.unknownTensorTypes.push(type);
        info.parameters += elements;
      }
      const alignment = Number(metadata['general.alignment'] ?? 32);
      if (!Number.isInteger(alignment) || alignment < 1 || alignment > 1048576 || (alignment & (alignment - 1))) throw Error('GGUF 对齐值无效');
      const dataStart = Math.ceil(offset / alignment) * alignment;
      for (const entry of entries) {
        if (entry.tensorOffset % alignment || dataStart + entry.tensorOffset >= stat.size || entry.byteLength !== undefined && dataStart + entry.tensorOffset + entry.byteLength > stat.size) throw Error('GGUF tensor 数据被截断或偏移无效');
      }
      info.unknownTensorTypes = [...new Set(info.unknownTensorTypes)];
    }
  } catch (error) { info.error = error.message; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
  return info;
}
function checkGguf(file) {
  const info = readGguf(file, { tensors: true, deep: true });
  const m = info.metadata || {};
  const arch = typeof m['general.architecture'] === 'string' ? m['general.architecture'] : '';
  const pick = suffix => {
    if (arch && m[`${arch}.${suffix}`] !== undefined) return m[`${arch}.${suffix}`];
    const found = Object.keys(m).find(k => k.endsWith(`.${suffix}`));
    return found ? m[found] : undefined;
  };
  const chatTemplate = typeof m['tokenizer.chat_template'] === 'string' ? m['tokenizer.chat_template'] : '';
  const details = {
    ggufVersion: info.version,
    tensorCount: info.tensorCount,
    blockCount: Number(pick('block_count')) || undefined,
    embeddingLength: Number(pick('embedding_length')) || undefined,
    headCount: Number(pick('attention.head_count')) || undefined,
    headCountKv: Number(pick('attention.head_count_kv')) || undefined,
    ropeFreqBase: Number(pick('rope.freq_base')) || undefined,
    expertCount: Number(pick('expert_count')) || undefined,
    expertUsedCount: Number(pick('expert_used_count')) || undefined,
    tokenizerModel: typeof m['tokenizer.ggml.model'] === 'string' ? m['tokenizer.ggml.model'] : undefined,
    chatTemplate: chatTemplate ? chatTemplate.slice(0, 4000) : undefined,
  };
  return { valid: !info.error, size: info.size, modifiedAt: info.modifiedAt, details,
    message: info.error || (info.unknownTensorTypes.length ? `基础结构和 tensor 偏移通过；量化类型 ${info.unknownTensorTypes.join(', ')} 未覆盖完整长度检查。不等同于哈希校验。` : 'GGUF 结构与已知 tensor 数据范围通过；未校验内容哈希。') };
}
module.exports = { readGguf, checkGguf };
