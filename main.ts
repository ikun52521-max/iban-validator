import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';

// Fastest bulk IBAN checksum validator (ISO 13616 mod-97).
//
// One pass over the input bytes. Spaces are skipped and a-z is upper-cased
// on the fly through a 256-entry table that maps every byte to its IBAN
// numeric value (digits 0-9, letters 10-35, anything else -1). As soon as
// a line is certainly invalid (bad leading letters, a letter in the check
// digits, punctuation, or a 35th character) the rest of the line is skipped
// with Buffer.indexOf, a native memchr, instead of a JS byte loop.
//
// The mod-97 remainder is accumulated over the rearranged number without
// building it: the suffix (characters from position 4 on) is folded in
// directly, reducing mod 97 only when the accumulator nears 2^53, and the
// first four characters (two letters + two check digits = six decimal
// digits) are folded in at the end of the line with the factor
// 10^6 mod 97 = 27. No BigInt, no strings, no regular expressions.

const VAL = new Int16Array(256).fill(-1);
for (let c = 48; c <= 57; c++) VAL[c] = c - 48; // 0-9
for (let c = 65; c <= 90; c++) VAL[c] = c - 55; // A-Z -> 10-35
for (let c = 97; c <= 122; c++) VAL[c] = c - 87; // a-z -> 10-35

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = readdirSync(inDir);
let inName = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith('.in')) { inName = names[i]; break; }
}
const buf = readFileSync(inDir + '/' + inName);
const n = buf.length;

// Output: at most 11 bytes per line ("XX INVALID\n"). Start with a guess
// and double when needed; empty input lines are 1 byte in, 11 out.
let out = Buffer.allocUnsafe(Math.max(1024, n >> 1));
let o = 0;

function ensure() {
  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
}

function emitXX() {
  ensure();
  out[o] = 88; out[o + 1] = 88; out[o + 2] = 32;
  out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
  out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
  o += 11;
}

function emit(cc0, cc1, valid) {
  ensure();
  out[o] = cc0; out[o + 1] = cc1; out[o + 2] = 32;
  if (valid) {
    out[o + 3] = 86; out[o + 4] = 65; out[o + 5] = 76; out[o + 6] = 73;
    out[o + 7] = 68; out[o + 8] = 10;
    o += 9;
  } else {
    out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65;
    out[o + 7] = 76; out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
    o += 11;
  }
}

let i = 0;
while (i < n) {
  // One line: scan bytes until LF (or end of input).
  let pos = 0; // non-space characters seen on this line
  let cc0 = 88, cc1 = 88; // upper-cased country letters
  let head = 0; // numeric value of the first four characters (6 digits)
  let acc = 0; // running value of the suffix, reduced mod 97 when large
  let done = false; // answer already emitted; skip to the next line

  while (i < n) {
    const b = buf[i++];
    if (b === 10) break; // LF ends the line
    if (b === 32) continue; // spaces are stripped
    const v = VAL[b];
    if (pos < 2) {
      if (v < 10) { // not an ASCII letter: XX INVALID whatever follows
        emitXX();
        done = true;
        break;
      }
      if (pos === 0) cc0 = v + 55; else cc1 = v + 55;
      head = head * 100 + v;
    } else if (pos < 4) {
      if (v < 0 || v > 9) { // check digits must be digits
        emit(cc0, cc1, false);
        done = true;
        break;
      }
      head = head * 10 + v;
    } else {
      if (v < 0 || pos > 33) { // punctuation / non-ASCII, or too long
        emit(cc0, cc1, false);
        done = true;
        break;
      }
      // Fold this character into the suffix accumulator: a digit appends
      // one decimal place, a letter (value 10-35) appends two.
      acc = v > 9 ? acc * 100 + v : acc * 10 + v;
      // Reduce only near the exact-integer limit: 90071992547409 is
      // floor((2^53 - 1) / 100), so one more *100 step from any acc at
      // or below it still stays exact; reducing earlier would add a
      // modulo per character for no benefit.
      if (acc > 90071992547409) acc %= 97;
    }
    pos++;
  }

  if (done) {
    // Skip the remainder of the line natively.
    const nl = buf.indexOf(10, i);
    i = nl === -1 ? n : nl + 1;
    continue;
  }
  if (pos < 2) {
    emitXX();
  } else if (pos < 15) {
    emit(cc0, cc1, false);
  } else {
    // Rearranged number = suffix followed by the 6-digit head.
    emit(cc0, cc1, ((acc % 97) * 27 + head) % 97 === 1);
  }
}

mkdirSync(outDir, { recursive: true });
const outName = inName.endsWith('.in') ? inName.slice(0, -3) + '.out' : inName + '.out';
writeFileSync(outDir + '/' + outName, out.subarray(0, o));
