/**
 * qr.js — Pure JavaScript QR Code Generator (no external dependencies)
 * Supports: Version 1-10, Error Correction Level M, Byte mode
 * Works in both Node.js (module.exports) and browser (window.QR)
 *
 * Usage:
 *   const svg = qrSVG('https://example.com', { scale: 4, margin: 4 });
 *   document.getElementById('qr').innerHTML = svg;
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.QR = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // ---------------------------------------------------------------------------
  // GF(256) — Galois Field arithmetic
  // Primitive polynomial: x^8 + x^4 + x^3 + x^2 + 1  (285 = 0x11d)
  // ---------------------------------------------------------------------------
  const GF_EXP = new Uint8Array(512);
  const GF_LOG  = new Uint8Array(256);

  (function buildGFTables() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 285;
    }
    // Extend exp table to avoid modulo in multiply
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[(GF_LOG[a] + GF_LOG[b]) % 255];
  }

  function gfPow(x, power) {
    return GF_EXP[(GF_LOG[x] * power) % 255];
  }

  // Polynomial multiplication in GF(256)
  function gfPolyMul(p, q) {
    const r = new Uint8Array(p.length + q.length - 1);
    for (let j = 0; j < q.length; j++)
      for (let i = 0; i < p.length; i++)
        r[i + j] ^= gfMul(p[i], q[j]);
    return r;
  }

  // ---------------------------------------------------------------------------
  // Reed-Solomon — EC codeword generation
  // ---------------------------------------------------------------------------

  // Build the generator polynomial for `nec` EC codewords
  function rsGeneratorPoly(nec) {
    let g = new Uint8Array([1]);
    for (let i = 0; i < nec; i++) {
      g = gfPolyMul(g, new Uint8Array([1, gfPow(2, i)]));
    }
    return g;
  }

  // Compute EC codewords for one data block
  function rsEncode(data, nec) {
    const gen = rsGeneratorPoly(nec);
    const msg  = new Uint8Array(data.length + nec);
    msg.set(data);
    for (let i = 0; i < data.length; i++) {
      const coeff = msg[i];
      if (coeff !== 0) {
        for (let j = 1; j < gen.length; j++) {
          msg[i + j] ^= gfMul(gen[j], coeff);
        }
      }
    }
    return msg.slice(data.length); // last nec bytes = EC remainder
  }

  // ---------------------------------------------------------------------------
  // QR Version / EC tables — Level M only
  // [totalDataCW, [[groupCount, dcPerBlock, ecPerBlock], ...]]
  // ---------------------------------------------------------------------------
  const EC_TABLE_M = [
    null,
    [16,  [[1, 16, 10]]],
    [28,  [[1, 28, 16]]],
    [44,  [[1, 44, 26]]],
    [64,  [[2, 32, 18]]],
    [86,  [[2, 43, 24]]],
    [108, [[4, 27, 16]]],
    [124, [[4, 31, 18]]],
    [154, [[2, 38, 22], [2, 39, 22]]],
    [182, [[3, 36, 22], [2, 37, 22]]],
    [216, [[4, 43, 26], [1, 44, 26]]],
  ];

  // Max byte capacity for Level M (derived from spec)
  const BYTE_CAPACITY = [0, 14, 26, 42, 62, 84, 106, 123, 152, 180, 213];

  // Alignment pattern centre coordinates (spec Table E.1)
  const ALIGN_CENTERS = [
    [],           // V1
    [6, 18],      // V2
    [6, 22],      // V3
    [6, 26],      // V4
    [6, 30],      // V5
    [6, 34],      // V6
    [6, 22, 38],  // V7
    [6, 24, 42],  // V8
    [6, 26, 46],  // V9
    [6, 28, 50],  // V10
  ];

  function selectVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      if (byteLen <= BYTE_CAPACITY[v]) return v;
    }
    throw new Error('Text too long for QR versions 1-10 with Level M');
  }

  // ---------------------------------------------------------------------------
  // Data encoding — Byte mode
  // ---------------------------------------------------------------------------

  function encodeData(text, version) {
    const [totalDC] = EC_TABLE_M[version];

    // Convert to UTF-8 byte array (no external deps — manual encode)
    const bytes = strToUTF8Bytes(text);

    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    }

    // Mode indicator: Byte = 0b0100
    pushBits(0b0100, 4);
    // Character count: 8 bits for version ≤9, 16 bits for version ≥10
    pushBits(bytes.length, version < 10 ? 8 : 16);
    // Data bytes
    for (const b of bytes) pushBits(b, 8);

    // Terminator (up to 4 zero bits)
    const totalBits = totalDC * 8;
    for (let i = 0; i < 4 && bits.length < totalBits; i++) bits.push(0);
    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);
    // Pad codewords: alternate 0xEC and 0x11
    let padIdx = 0;
    while (bits.length < totalBits) {
      const pad = padIdx++ % 2 === 0 ? 0xEC : 0x11;
      pushBits(pad, 8);
    }

    // Convert bit stream to codeword bytes
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] || 0);
      codewords.push(b);
    }
    return codewords;
  }

  // UTF-8 encoder (no TextEncoder — works in Node and older browsers)
  function strToUTF8Bytes(str) {
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      // Handle surrogate pairs
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < str.length) {
        const low = str.charCodeAt(i + 1);
        if (low >= 0xDC00 && low <= 0xDFFF) {
          code = ((code - 0xD800) << 10) + (low - 0xDC00) + 0x10000;
          i++;
        }
      }
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
      } else if (code < 0x10000) {
        bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
      } else {
        bytes.push(
          0xF0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3F),
          0x80 | ((code >> 6)  & 0x3F),
          0x80 | (code & 0x3F)
        );
      }
    }
    return bytes;
  }

  // ---------------------------------------------------------------------------
  // Block interleaving + Reed-Solomon
  // ---------------------------------------------------------------------------

  function buildFinalMessage(dataCodewords, version) {
    const [, ecbGroups] = EC_TABLE_M[version];

    const dataBlocks = [];
    const ecBlocks   = [];
    let offset = 0;

    for (const [count, dcPer, ecPer] of ecbGroups) {
      for (let b = 0; b < count; b++) {
        const block = dataCodewords.slice(offset, offset + dcPer);
        dataBlocks.push(block);
        ecBlocks.push(Array.from(rsEncode(block, ecPer)));
        offset += dcPer;
      }
    }

    // Interleave data blocks (column-by-column)
    const interleaved = [];
    const maxDC = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxDC; i++)
      for (const blk of dataBlocks)
        if (i < blk.length) interleaved.push(blk[i]);

    // Interleave EC blocks
    const maxEC = Math.max(...ecBlocks.map(b => b.length));
    for (let i = 0; i < maxEC; i++)
      for (const blk of ecBlocks)
        if (i < blk.length) interleaved.push(blk[i]);

    return interleaved;
  }

  // ---------------------------------------------------------------------------
  // Format info — runtime BCH computation (Level M = ec indicator 00)
  // ---------------------------------------------------------------------------

  function formatInfoBits(maskPattern) {
    // 5-bit data: 00MMM (Level M = 00, maskPattern = 0-7)
    const data = maskPattern;
    let remainder = data << 10;
    const G = 0b10100110111; // BCH generator
    for (let i = 14; i >= 10; i--) {
      if ((remainder >> i) & 1) remainder ^= (G << (i - 10));
    }
    return ((data << 10) | remainder) ^ 0b101010000010010;
  }

  // Version info BCH for V7+ (18-bit word: 6-bit version + 12-bit BCH)
  function versionInfoBits(version) {
    let d = version << 12;
    const G = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((d >> i) & 1) d ^= (G << (i - 12));
    }
    return (version << 12) | (d & 0xFFF);
  }

  // ---------------------------------------------------------------------------
  // Matrix construction
  // Matrix cells: null = unset (available for data), true = dark, false = light
  // ---------------------------------------------------------------------------

  function makeMatrix(size) {
    return Array.from({ length: size }, () => new Array(size).fill(null));
  }

  function placeFinderPattern(matrix, row, col) {
    // 7×7 finder + 1-module white separator around it
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const mr = row + r, mc = col + c;
        if (mr < 0 || mr >= matrix.length || mc < 0 || mc >= matrix.length) continue;
        // Separator ring (the -1 / 7 boundary)
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          matrix[mr][mc] = false;
          continue;
        }
        // Outer dark border
        if (r === 0 || r === 6 || c === 0 || c === 6) { matrix[mr][mc] = true;  continue; }
        // Inner white ring
        if (r === 1 || r === 5 || c === 1 || c === 5) { matrix[mr][mc] = false; continue; }
        // 3×3 dark center
        matrix[mr][mc] = true;
      }
    }
  }

  function placeAlignmentPattern(matrix, row, col) {
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const mr = row + r, mc = col + c;
        if (mr < 0 || mr >= matrix.length || mc < 0 || mc >= matrix.length) continue;
        if (matrix[mr][mc] !== null) continue; // don't overwrite finders/timing
        if (r === -2 || r === 2 || c === -2 || c === 2) { matrix[mr][mc] = true;  continue; }
        if (r === 0  && c === 0)                         { matrix[mr][mc] = true;  continue; }
        matrix[mr][mc] = false;
      }
    }
  }

  function placeTimingPatterns(matrix, size) {
    for (let i = 8; i < size - 8; i++) {
      if (matrix[6][i] === null) matrix[6][i] = i % 2 === 0;
      if (matrix[i][6] === null) matrix[i][6] = i % 2 === 0;
    }
  }

  // Dark module mandatory at (4v+9, 8)
  function placeDarkModule(matrix, version) {
    matrix[4 * version + 9][8] = true;
  }

  // Reserve format info bits so the data placement skips them
  function reserveFormatAreas(matrix, size) {
    // Top-left copy: col 8 rows 0-8, row 8 cols 0-8
    for (let i = 0; i <= 8; i++) {
      if (matrix[8][i] === null) matrix[8][i] = false;
      if (matrix[i][8] === null) matrix[i][8] = false;
    }
    // Top-right copy: row 8 cols size-8..size-1
    for (let i = size - 8; i < size; i++) {
      if (matrix[8][i] === null) matrix[8][i] = false;
    }
    // Bottom-left copy: col 8 rows size-7..size-1
    for (let i = size - 7; i < size; i++) {
      if (matrix[i][8] === null) matrix[i][8] = false;
    }
  }

  // Reserve version info areas for V7+
  function reserveVersionAreas(matrix, size) {
    for (let r = 0; r < 6; r++)
      for (let c = size - 11; c < size - 8; c++)
        if (matrix[r][c] === null) matrix[r][c] = false;
    for (let r = size - 11; r < size - 8; r++)
      for (let c = 0; c < 6; c++)
        if (matrix[r][c] === null) matrix[r][c] = false;
  }

  // Write the 15-bit format info into the two reserved areas
  function writeFormatInfo(matrix, size, formatBits) {
    // Copy 1: top-left (col 8 descending, then row 8 ascending)
    const pos1 = [
      [8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],
      [7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]
    ];
    // Copy 2: bottom-left col 8 (top-down) + top-right row 8 (right-to-left)
    const pos2 = [
      [size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],[size-6,8],[size-7,8],
      [8,size-8],[8,size-7],[8,size-6],[8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]
    ];

    for (let i = 0; i < 15; i++) {
      const bit = (formatBits >> (14 - i)) & 1;
      matrix[pos1[i][0]][pos1[i][1]] = bit === 1;
      matrix[pos2[i][0]][pos2[i][1]] = bit === 1;
    }
  }

  // Write 18-bit version info for V7+
  function writeVersionInfo(matrix, size, versionBits) {
    for (let i = 0; i < 18; i++) {
      const bit = (versionBits >> i) & 1;
      const r = Math.floor(i / 3);
      const c = i % 3;
      matrix[r][size - 11 + c] = bit === 1;
      matrix[size - 11 + c][r] = bit === 1;
    }
  }

  // ---------------------------------------------------------------------------
  // Data placement — zigzag right-to-left, alternating up/down
  // ---------------------------------------------------------------------------

  function placeData(matrix, size, dataBits) {
    let bitIdx  = 0;
    let goingUp = true;

    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5; // skip timing column

      for (let rowStep = 0; rowStep < size; rowStep++) {
        const row = goingUp ? size - 1 - rowStep : rowStep;

        for (let cOffset = 0; cOffset <= 1; cOffset++) {
          const c = col - cOffset;
          if (matrix[row][c] !== null) continue; // reserved/function module

          matrix[row][c] = bitIdx < dataBits.length ? dataBits[bitIdx++] === 1 : false;
        }
      }
      goingUp = !goingUp;
    }
  }

  // ---------------------------------------------------------------------------
  // Masking — apply mask pattern (XOR only data/EC modules, not function ones)
  // The function module map is built separately and checked before XOR.
  // ---------------------------------------------------------------------------

  const MASK_FN = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
    (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0,
  ];

  // Build a boolean map of which cells are function modules (never masked)
  function buildFunctionMap(size, version) {
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));

    // Finder patterns + separators (3 corners, each is 9×9 including separator)
    function markFinder(row, col) {
      for (let r = -1; r <= 7; r++)
        for (let c = -1; c <= 7; c++) {
          const mr = row + r, mc = col + c;
          if (mr >= 0 && mr < size && mc >= 0 && mc < size) fn[mr][mc] = true;
        }
    }
    markFinder(0, 0);
    markFinder(0, size - 7);
    markFinder(size - 7, 0);

    // Timing patterns
    for (let i = 0; i < size; i++) { fn[6][i] = true; fn[i][6] = true; }

    // Dark module
    fn[4 * version + 9][8] = true;

    // Format info areas
    for (let i = 0; i <= 8; i++) { fn[8][i] = true; fn[i][8] = true; }
    for (let i = size - 8; i < size; i++) fn[8][i] = true;
    for (let i = size - 7; i < size; i++) fn[i][8] = true;

    // Version info (V7+)
    if (version >= 7) {
      for (let r = 0; r < 6; r++)
        for (let c = size - 11; c < size - 8; c++) fn[r][c] = true;
      for (let r = size - 11; r < size - 8; r++)
        for (let c = 0; c < 6; c++) fn[r][c] = true;
    }

    // Alignment patterns
    const ac = ALIGN_CENTERS[version - 1];
    if (ac.length > 1) {
      for (const ar of ac) {
        for (const acc of ac) {
          if ((ar <= 8 && acc <= 8) || (ar <= 8 && acc >= size - 9) || (ar >= size - 9 && acc <= 8))
            continue;
          for (let r = -2; r <= 2; r++)
            for (let c = -2; c <= 2; c++)
              fn[ar + r][acc + c] = true;
        }
      }
    }

    return fn;
  }

  // Apply mask: returns a new matrix with data modules XORed, function modules unchanged
  function applyMask(matrix, fnMap, maskFn) {
    const size = matrix.length;
    const out  = Array.from({ length: size }, (_, r) =>
      Array.from({ length: size }, (_, c) => {
        if (fnMap[r][c]) return matrix[r][c]; // function module: unchanged
        // Data module: XOR with mask (cast to boolean explicitly)
        return (matrix[r][c] === true) !== maskFn(r, c);
      })
    );
    return out;
  }

  // ---------------------------------------------------------------------------
  // Penalty scoring (all 4 rules)
  // ---------------------------------------------------------------------------

  function penalty(matrix) {
    const size = matrix.length;
    let score = 0;

    // Rule 1: 5+ consecutive same-color modules in a row or column
    for (let r = 0; r < size; r++) {
      let runRow = 1, runCol = 1;
      for (let c = 1; c < size; c++) {
        // Row
        if (matrix[r][c] === matrix[r][c - 1]) {
          runRow++;
          if (runRow === 5) score += 3;
          else if (runRow > 5) score++;
        } else { runRow = 1; }
        // Column
        if (matrix[c][r] === matrix[c - 1][r]) {
          runCol++;
          if (runCol === 5) score += 3;
          else if (runCol > 5) score++;
        } else { runCol = 1; }
      }
    }

    // Rule 2: 2×2 same-color blocks
    for (let r = 0; r < size - 1; r++)
      for (let c = 0; c < size - 1; c++)
        if (matrix[r][c] === matrix[r][c + 1] &&
            matrix[r][c] === matrix[r + 1][c] &&
            matrix[r][c] === matrix[r + 1][c + 1])
          score += 3;

    // Rule 3: specific 1:1:3:1:1 finder-like patterns
    const PAT_A = [1,0,1,1,1,0,1,0,0,0,0].map(Boolean);
    const PAT_B = [0,0,0,0,1,0,1,1,1,0,1].map(Boolean);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - 11; c++) {
        const rowSlice = matrix[r].slice(c, c + 11);
        if (PAT_A.every((v, i) => v === rowSlice[i]) ||
            PAT_B.every((v, i) => v === rowSlice[i])) score += 40;
        const colSlice = matrix.slice(c, c + 11).map(row => row[r]);
        if (PAT_A.every((v, i) => v === colSlice[i]) ||
            PAT_B.every((v, i) => v === colSlice[i])) score += 40;
      }
    }

    // Rule 4: ratio of dark modules
    let dark = 0;
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++)
        if (matrix[r][c]) dark++;
    const total = size * size;
    const pct   = (dark / total) * 100;
    const p1    = Math.floor(pct / 5) * 5;
    const p2    = p1 + 5;
    score += Math.min(Math.abs(p1 - 50), Math.abs(p2 - 50)) * 2;

    return score;
  }

  // ---------------------------------------------------------------------------
  // Build the full QR matrix (function patterns + data, before masking)
  // ---------------------------------------------------------------------------

  function buildDataMatrix(version, finalCodewords) {
    const size = version * 4 + 17;
    const ac   = ALIGN_CENTERS[version - 1];
    const matrix = makeMatrix(size);

    // Finder patterns (top-left, top-right, bottom-left)
    placeFinderPattern(matrix, 0, 0);
    placeFinderPattern(matrix, 0, size - 7);
    placeFinderPattern(matrix, size - 7, 0);

    // Timing patterns
    placeTimingPatterns(matrix, size);

    // Alignment patterns
    if (ac.length > 1) {
      for (const ar of ac) {
        for (const acc of ac) {
          // Skip positions that would overlap finder patterns
          if ((ar <= 8 && acc <= 8) ||
              (ar <= 8 && acc >= size - 9) ||
              (ar >= size - 9 && acc <= 8)) continue;
          placeAlignmentPattern(matrix, ar, acc);
        }
      }
    }

    // Dark module
    placeDarkModule(matrix, version);

    // Reserve format & version info areas (so data placement skips them)
    reserveFormatAreas(matrix, size);
    if (version >= 7) reserveVersionAreas(matrix, size);

    // Data placement: convert codewords to bit stream, then zigzag
    const dataBits = [];
    for (const cw of finalCodewords)
      for (let i = 7; i >= 0; i--) dataBits.push((cw >> i) & 1);

    placeData(matrix, size, dataBits);

    return matrix;
  }

  // ---------------------------------------------------------------------------
  // Main QR SVG entry point
  // ---------------------------------------------------------------------------

  function qrSVG(text, options) {
    options = options || {};
    const scale      = options.scale      != null ? options.scale      : 4;
    const margin     = options.margin     != null ? options.margin     : 4;
    const darkColor  = options.darkColor  || '#000';
    const lightColor = options.lightColor || '#fff';

    // 1. Select version for Level M
    const bytes   = strToUTF8Bytes(text);
    const version = selectVersion(bytes.length);
    const size    = version * 4 + 17;

    // 2. Encode data codewords
    const dataCW  = encodeData(text, version);

    // 3. RS encode + interleave
    const finalCW = buildFinalMessage(dataCW, version);

    // 4. Build matrix with function patterns + data (no mask yet)
    const dataMatrix = buildDataMatrix(version, finalCW);

    // 5. Build function module map (to protect function modules from masking)
    const fnMap = buildFunctionMap(size, version);

    // 6. Try all 8 masks, pick best (lowest penalty)
    let bestMatrix = null;
    let bestScore  = Infinity;

    for (let mask = 0; mask < 8; mask++) {
      // Apply mask to data modules only
      const masked = applyMask(dataMatrix, fnMap, MASK_FN[mask]);

      // Write format info into this masked copy
      writeFormatInfo(masked, size, formatInfoBits(mask));
      if (version >= 7) writeVersionInfo(masked, size, versionInfoBits(version));

      const sc = penalty(masked);
      if (sc < bestScore) {
        bestScore  = sc;
        bestMatrix = masked;
      }
    }

    // 7. Render SVG
    const moduleSize = scale;
    const totalSize  = (size + margin * 2) * moduleSize;
    const rects      = [];

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (bestMatrix[r][c] === true) {
          const x = (c + margin) * moduleSize;
          const y = (r + margin) * moduleSize;
          rects.push(
            `<rect x="${x}" y="${y}" width="${moduleSize}" height="${moduleSize}" fill="${darkColor}"/>`
          );
        }
      }
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg"`,
      ` viewBox="0 0 ${totalSize} ${totalSize}"`,
      ` width="${totalSize}" height="${totalSize}"`,
      ` shape-rendering="crispEdges">`,
      `<rect width="${totalSize}" height="${totalSize}" fill="${lightColor}"/>`,
      ...rects,
      `</svg>`
    ].join('\n');
  }

  return { svg: qrSVG, qrSVG };
});
