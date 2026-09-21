// oxTARA — RFC 1951 DEFLATE decompression (pure TypeScript, zero dependencies).
//
// The read side of the interchange track: real Excel files (unlike oxTARA's own stored-method
// exports) compress their ZIP entries with DEFLATE, so importing a customer's .xlsx needs an
// inflator. This is the classic "puff" algorithm (Zlib license lineage, Mark Adler's reference
// shape): canonical Huffman tables decoded bit by bit, fixed and dynamic blocks, stored blocks.
// Decompression only — writing ZIPs stays in zip.ts, which stores entries uncompressed.

/** Canonical Huffman decoding table: code-length histogram + symbols in canonical order. */
interface HuffmanTable {
  count: Uint16Array; // count[length] codes of that bit length, 0..15
  symbol: Uint16Array; // symbols sorted by (length, symbol value)
}

const MAX_BITS = 15;

function buildHuffman(lengths: Uint8Array): HuffmanTable {
  const count = new Uint16Array(MAX_BITS + 1);
  for (const length of lengths) count[length]++;
  count[0] = 0;
  // Single-code trees are legal in DEFLATE (one symbol, incomplete code); over-subscribed
  // trees are not. puff's left-count check: a complete tree leaves exactly 0.
  let left = 1;
  for (let length = 1; length <= MAX_BITS; length++) {
    left <<= 1;
    left -= count[length];
    if (left < 0) throw new Error("over-subscribed huffman code");
  }
  const offsets = new Uint16Array(MAX_BITS + 2);
  for (let length = 1; length <= MAX_BITS; length++) offsets[length + 1] = offsets[length] + count[length];
  const symbol = new Uint16Array(lengths.length);
  for (let symbolValue = 0; symbolValue < lengths.length; symbolValue++) {
    if (lengths[symbolValue] !== 0) symbol[offsets[lengths[symbolValue]]++] = symbolValue;
  }
  return { count, symbol };
}

// RFC 1951 §3.2.5: length codes 257..285 and distance codes 0..29 with their extra bits.
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function fixedLiteralLengths(): Uint8Array {
  const lengths = new Uint8Array(288);
  for (let i = 0; i < 144; i++) lengths[i] = 8;
  for (let i = 144; i < 256; i++) lengths[i] = 9;
  for (let i = 256; i < 280; i++) lengths[i] = 7;
  for (let i = 280; i < 288; i++) lengths[i] = 8;
  return lengths;
}

const FIXED_LITERALS = buildHuffman(fixedLiteralLengths());
const FIXED_DISTANCES = buildHuffman(new Uint8Array(30 + 2).fill(5));

/** Growable output buffer; `push` amortizes to O(1) per byte. */
class Output {
  private data = new Uint8Array(1024);
  private size = 0;
  append(bytes: Uint8Array) {
    if (this.size + bytes.length > this.data.length) {
      let capacity = this.data.length;
      while (capacity < this.size + bytes.length) capacity *= 2;
      const grown = new Uint8Array(capacity);
      grown.set(this.data);
      this.data = grown;
    }
    this.data.set(bytes, this.size);
    this.size += bytes.length;
  }
  get length(): number {
    return this.size;
  }
  bytes(): Uint8Array {
    return this.data.subarray(0, this.size);
  }
}

class BitReader {
  private bitBuffer = 0;
  private bitCount = 0;
  private position = 0;
  constructor(private readonly data: Uint8Array) {}
  bits(needed: number): number {
    while (this.bitCount < needed) {
      if (this.position >= this.data.length) throw new Error("unexpected end of deflate stream");
      this.bitBuffer |= this.data[this.position++] << this.bitCount;
      this.bitCount += 8;
    }
    const value = this.bitBuffer & ((1 << needed) - 1);
    this.bitBuffer >>>= needed;
    this.bitCount -= needed;
    return value;
  }
  alignToByte(): void {
    this.bitBuffer = 0;
    this.bitCount = 0;
  }
  get offset(): number {
    return this.position;
  }
  readBytes(count: number): Uint8Array {
    // Only valid immediately after alignToByte().
    const slice = this.data.subarray(this.position, this.position + count);
    if (slice.length !== count) throw new Error("unexpected end of stored block");
    this.position += count;
    return slice;
  }
}

function decodeSymbol(reader: BitReader, table: HuffmanTable): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let length = 1; length <= MAX_BITS; length++) {
    code |= reader.bits(1);
    const count = table.count[length];
    if (code - count < first) return table.symbol[index + (code - first)];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error("invalid huffman code");
}

function readDynamicTables(reader: BitReader): { literals: HuffmanTable; distances: HuffmanTable } {
  const literalCount = reader.bits(5) + 257;
  const distanceCount = reader.bits(5) + 1;
  const codeLengthCount = reader.bits(4) + 4;
  const codeLengthLengths = new Uint8Array(19);
  for (let i = 0; i < codeLengthCount; i++) codeLengthLengths[CODE_LENGTH_ORDER[i]] = reader.bits(3);
  const codeLengthTable = buildHuffman(codeLengthLengths);

  const lengths = new Uint8Array(literalCount + distanceCount);
  let index = 0;
  while (index < lengths.length) {
    const symbol = decodeSymbol(reader, codeLengthTable);
    if (symbol < 16) {
      lengths[index++] = symbol;
    } else if (symbol === 16) {
      if (index === 0) throw new Error("repeat with no previous length");
      const previous = lengths[index - 1];
      for (let repeat = reader.bits(2) + 3; repeat > 0 && index < lengths.length; repeat--) lengths[index++] = previous;
    } else if (symbol === 17) {
      for (let repeat = reader.bits(3) + 3; repeat > 0 && index < lengths.length; repeat--) lengths[index++] = 0;
    } else {
      for (let repeat = reader.bits(7) + 11; repeat > 0 && index < lengths.length; repeat--) lengths[index++] = 0;
    }
  }
  if (lengths[256] === 0) throw new Error("missing end-of-block code");
  return {
    literals: buildHuffman(lengths.subarray(0, literalCount)),
    distances: buildHuffman(lengths.subarray(literalCount)),
  };
}

function inflateBlock(reader: BitReader, output: Output, literals: HuffmanTable, distances: HuffmanTable): void {
  for (;;) {
    const symbol = decodeSymbol(reader, literals);
    if (symbol === 256) return;
    if (symbol < 256) {
      output.append(Uint8Array.of(symbol));
      continue;
    }
    if (symbol > 285) throw new Error("invalid length symbol");
    const lengthSymbol = symbol - 257;
    const length = LENGTH_BASE[lengthSymbol] + (LENGTH_EXTRA[lengthSymbol] ? reader.bits(LENGTH_EXTRA[lengthSymbol]) : 0);
    const distanceSymbol = decodeSymbol(reader, distances);
    if (distanceSymbol > 29) throw new Error("invalid distance symbol");
    const distance = DIST_BASE[distanceSymbol] + (DIST_EXTRA[distanceSymbol] ? reader.bits(DIST_EXTRA[distanceSymbol]) : 0);
    if (distance > output.length) throw new Error("distance beyond output");
    if (distance >= length) {
      // Non-overlapping: one bulk copy of the source window.
      const start = output.length - distance;
      const chunk = output.bytes().slice(start, start + length);
      output.append(chunk);
    } else {
      // Overlapping LZ77 copy: later bytes must read bytes this copy just wrote, so append
      // byte-by-byte against the live buffer.
      for (let i = 0; i < length; i++) {
        const byte = output.bytes()[output.length - distance];
        output.append(Uint8Array.of(byte));
      }
    }
  }
}

/**
 * Inflates a raw DEFLATE stream (RFC 1951 — no zlib/gzip wrapper). Throws on truncated input,
 * invalid codes or bad distances; never loops forever: every path either consumes input or ends.
 */
export function inflate(data: Uint8Array): Uint8Array {
  const reader = new BitReader(data);
  const output = new Output();
  for (;;) {
    const isFinal = reader.bits(1);
    const type = reader.bits(2);
    if (type === 0) {
      reader.alignToByte();
      const header = reader.readBytes(4);
      const length = header[0] | (header[1] << 8);
      const negated = header[2] | (header[3] << 8);
      if ((length ^ 0xFFFF) !== negated) throw new Error("stored-block length check failed");
      output.append(reader.readBytes(length));
    } else if (type === 1) {
      inflateBlock(reader, output, FIXED_LITERALS, FIXED_DISTANCES);
    } else if (type === 2) {
      const tables = readDynamicTables(reader);
      inflateBlock(reader, output, tables.literals, tables.distances);
    } else {
      throw new Error("invalid block type 3");
    }
    if (isFinal) return output.bytes();
  }
}
