import type { QrTripleMatch } from './imageQrDetector';

const MAX_SUPPORTED_VERSION = 20;
const FORMAT_MASK = 0x5412;
const FORMAT_BCH_POLY = 0x537;

const ALIGNMENT_COORDS: ReadonlyArray<readonly number[]> = [
	[],
	[],
	[6, 18],
	[6, 22],
	[6, 26],
	[6, 30],
	[6, 34],
	[6, 22, 38],
	[6, 24, 42],
	[6, 26, 46],
	[6, 28, 50],
	[6, 30, 54],
	[6, 32, 58],
	[6, 34, 62],
	[6, 26, 46, 66],
	[6, 26, 48, 70],
	[6, 26, 50, 74],
	[6, 30, 54, 78],
	[6, 30, 56, 82],
	[6, 30, 58, 86],
	[6, 34, 62, 90]
];

// Indexed by [ecLevel (L=0, M=1, Q=2, H=3)][version (1..20)]
const EC_CODEWORDS_PER_BLOCK: ReadonlyArray<readonly number[]> = [
	[0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28],
	[0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26],
	[0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30],
	[0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28]
];

const NUM_EC_BLOCKS: ReadonlyArray<readonly number[]> = [
	[0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8],
	[0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16],
	[0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20],
	[0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25]
];

const ALPHANUMERIC_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

const VALID_FORMAT_TABLE: ReadonlyArray<{ codeword: number; ecLevel: number; mask: number }> = (() => {
	const indicatorToEc = [1, 0, 3, 2]; // 00->M(1), 01->L(0), 10->H(3), 11->Q(2)
	const list: Array<{ codeword: number; ecLevel: number; mask: number }> = [];
	for (let data = 0; data < 32; data++) {
		let rem = data << 10;
		for (let bit = 14; bit >= 10; bit--) {
			if ((rem & (1 << bit)) !== 0) {
				rem ^= FORMAT_BCH_POLY << (bit - 10);
			}
		}
		const codeword = ((data << 10) | rem) ^ FORMAT_MASK;
		list.push({
			codeword,
			ecLevel: indicatorToEc[(data >> 3) & 3],
			mask: data & 7
		});
	}
	return list;
})();

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
	let x = 1;
	for (let i = 0; i < 255; i++) {
		GF_EXP[i] = x;
		GF_LOG[x] = i;
		x <<= 1;
		if (x & 0x100) x ^= 0x11d;
	}
	for (let i = 255; i < 512; i++) {
		GF_EXP[i] = GF_EXP[i - 255];
	}
})();

function gfMul(a: number, b: number): number {
	if (a === 0 || b === 0) return 0;
	return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function gfInv(a: number): number {
	return GF_EXP[255 - GF_LOG[a]];
}

function polyEval(poly: Uint8Array, x: number): number {
	let y = poly[0];
	for (let i = 1; i < poly.length; i++) {
		y = gfMul(y, x) ^ poly[i];
	}
	return y;
}

/** In-place GF(256) Reed-Solomon error correction (primitive polynomial 0x11D, first consecutive root alpha^0). */
function reedSolomonCorrect(block: Uint8Array, ecCount: number): boolean {
	const n = block.length;
	if (ecCount <= 0 || ecCount >= n) return false;

	const syndromes = new Uint8Array(ecCount);
	let hasError = false;
	for (let i = 0; i < ecCount; i++) {
		const s = polyEval(block, GF_EXP[i]);
		syndromes[i] = s;
		if (s !== 0) hasError = true;
	}
	if (!hasError) return true;

	// Berlekamp-Massey: error locator sigma(z) = 1 + sigma_1*z + ... + sigma_L*z^L (ascending degree)
	let sigma = new Uint8Array([1]);
	let prev = new Uint8Array([1]);
	let l = 0;
	let m = 1;
	let b = 1;

	for (let step = 0; step < ecCount; step++) {
		let discrepancy = syndromes[step];
		for (let i = 1; i <= l; i++) {
			discrepancy ^= gfMul(sigma[i], syndromes[step - i]);
		}
		if (discrepancy === 0) {
			m++;
		} else {
			const copy = sigma.slice();
			const factor = gfMul(discrepancy, gfInv(b));
			const needed = Math.max(sigma.length, prev.length + m);
			if (sigma.length < needed) {
				const grown = new Uint8Array(needed);
				grown.set(sigma);
				sigma = grown;
			}
			for (let i = 0; i < prev.length; i++) {
				sigma[i + m] ^= gfMul(factor, prev[i]);
			}
			if (2 * l <= step) {
				l = step + 1 - l;
				prev = copy;
				b = discrepancy;
				m = 1;
			} else {
				m++;
			}
		}
	}

	if (l * 2 > ecCount) return false;

	// Chien search: find roots of sigma(z); X_k = z_k^-1 = alpha^power, array index = n - 1 - power
	const errorPositions: number[] = [];
	const errorLocators: number[] = [];
	for (let power = 0; power < n; power++) {
		const z = power === 0 ? 1 : GF_EXP[255 - (power % 255)];
		let val = 1;
		let zPow = 1;
		for (let i = 1; i <= l; i++) {
			zPow = gfMul(zPow, z);
			val ^= gfMul(sigma[i], zPow);
		}
		if (val === 0) {
			errorPositions.push(n - 1 - power);
			errorLocators.push(GF_EXP[power]);
		}
	}
	if (errorPositions.length !== l) return false;

	// Error evaluator omega(z) = S(z) * sigma(z) mod z^ecCount
	const omega = new Uint8Array(ecCount);
	for (let i = 0; i < ecCount; i++) {
		let sum = 0;
		for (let j = 0; j <= Math.min(i, l); j++) {
			sum ^= gfMul(sigma[j], syndromes[i - j]);
		}
		omega[i] = sum;
	}

	// Forney algorithm (first consecutive root = alpha^0): e_k = omega(X_k^-1) / sigma'(X_k^-1)
	for (let idx = 0; idx < l; idx++) {
		const xInv = gfInv(errorLocators[idx]);
		let omegaVal = 0;
		let zPow = 1;
		for (let i = 0; i < ecCount; i++) {
			omegaVal ^= gfMul(omega[i], zPow);
			zPow = gfMul(zPow, xInv);
		}
		let sigmaPrimeVal = 0;
		let zEvenPow = 1;
		for (let i = 1; i <= l; i += 2) {
			sigmaPrimeVal ^= gfMul(sigma[i], zEvenPow);
			zEvenPow = gfMul(zEvenPow, gfMul(xInv, xInv));
		}
		if (sigmaPrimeVal === 0) return false;
		const magnitude = gfMul(errorLocators[idx], gfMul(omegaVal, gfInv(sigmaPrimeVal)));
		block[errorPositions[idx]] ^= magnitude;
	}

	for (let i = 0; i < ecCount; i++) {
		if (polyEval(block, GF_EXP[i]) !== 0) return false;
	}
	return true;
}

function popcount15(v: number): number {
	let x = v & 0x7fff;
	let c = 0;
	while (x) {
		x &= x - 1;
		c++;
	}
	return c;
}

function decodeFormatInfo(copy1: number, copy2: number): { ecLevel: number; mask: number } | undefined {
	let bestDist = 4;
	let best: { ecLevel: number; mask: number } | undefined;
	for (const entry of VALID_FORMAT_TABLE) {
		const d = Math.min(popcount15(copy1 ^ entry.codeword), popcount15(copy2 ^ entry.codeword));
		if (d < bestDist) {
			bestDist = d;
			best = { ecLevel: entry.ecLevel, mask: entry.mask };
			if (d === 0) break;
		}
	}
	return best;
}

function buildFunctionMask(version: number, size: number): Uint8Array {
	const mask = new Uint8Array(size * size);
	const markRect = (top: number, left: number, h: number, w: number) => {
		for (let r = top; r < top + h; r++) {
			for (let c = left; c < left + w; c++) {
				if (r >= 0 && r < size && c >= 0 && c < size) mask[r * size + c] = 1;
			}
		}
	};

	// Finder patterns + separators + format information
	markRect(0, 0, 9, 9);
	markRect(0, size - 8, 9, 8);
	markRect(size - 8, 0, 8, 9);

	// Timing patterns
	for (let i = 0; i < size; i++) {
		mask[6 * size + i] = 1;
		mask[i * size + 6] = 1;
	}

	// Dark module
	mask[(4 * version + 9) * size + 8] = 1;

	// Alignment patterns
	const coords = ALIGNMENT_COORDS[version] ?? [];
	for (let i = 0; i < coords.length; i++) {
		for (let j = 0; j < coords.length; j++) {
			if ((i === 0 && j === 0) || (i === 0 && j === coords.length - 1) || (i === coords.length - 1 && j === 0)) {
				continue;
			}
			markRect(coords[i] - 2, coords[j] - 2, 5, 5);
		}
	}

	// Version information (versions >= 7)
	if (version >= 7) {
		markRect(0, size - 11, 6, 3);
		markRect(size - 11, 0, 3, 6);
	}
	return mask;
}

function applyMaskBit(maskPattern: number, r: number, c: number): boolean {
	switch (maskPattern) {
		case 0:
			return (r + c) % 2 === 0;
		case 1:
			return r % 2 === 0;
		case 2:
			return c % 3 === 0;
		case 3:
			return (r + c) % 3 === 0;
		case 4:
			return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
		case 5:
			return ((r * c) % 2) + ((r * c) % 3) === 0;
		case 6:
			return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
		case 7:
			return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
		default:
			return false;
	}
}

class BitReader {
	private bitOffset = 0;
	constructor(private readonly bytes: Uint8Array) {}

	get remaining(): number {
		return this.bytes.length * 8 - this.bitOffset;
	}

	read(count: number): number {
		let val = 0;
		for (let i = 0; i < count; i++) {
			const byteIdx = this.bitOffset >> 3;
			const shift = 7 - (this.bitOffset & 7);
			val = (val << 1) | ((this.bytes[byteIdx] >> shift) & 1);
			this.bitOffset++;
		}
		return val;
	}
}

function decodeDataSegments(data: Uint8Array, version: number): string | undefined {
	const bits = new BitReader(data);
	const outBytes: number[] = [];
	let result = '';
	const flushUtf8 = () => {
		if (!outBytes.length) return;
		if (typeof TextDecoder !== 'undefined') {
			result += new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(outBytes));
		} else {
			result += Buffer.from(outBytes).toString('utf8');
		}
		outBytes.length = 0;
	};

	const countBits = (mode: number): number => {
		if (version <= 9) return mode === 1 ? 10 : mode === 2 ? 9 : 8;
		return mode === 1 ? 12 : mode === 2 ? 11 : 16;
	};

	while (bits.remaining >= 4) {
		const mode = bits.read(4);
		if (mode === 0) break; // Terminator

		if (mode === 7) {
			// ECI designator
			if (bits.remaining < 8) return undefined;
			const first = bits.read(8);
			if ((first & 0x80) !== 0) {
				const extra = (first & 0xc0) === 0x80 ? 8 : 16;
				if (bits.remaining < extra) return undefined;
				bits.read(extra);
			}
			continue;
		}

		if (mode === 1) {
			// Numeric
			flushUtf8();
			const nBits = countBits(1);
			if (bits.remaining < nBits) return undefined;
			let count = bits.read(nBits);
			while (count >= 3) {
				if (bits.remaining < 10) return undefined;
				const triple = bits.read(10);
				if (triple >= 1000) return undefined;
				result += String(triple).padStart(3, '0');
				count -= 3;
			}
			if (count === 2) {
				if (bits.remaining < 7) return undefined;
				const pair = bits.read(7);
				if (pair >= 100) return undefined;
				result += String(pair).padStart(2, '0');
			} else if (count === 1) {
				if (bits.remaining < 4) return undefined;
				const single = bits.read(4);
				if (single >= 10) return undefined;
				result += String(single);
			}
		} else if (mode === 2) {
			// Alphanumeric
			flushUtf8();
			const nBits = countBits(2);
			if (bits.remaining < nBits) return undefined;
			let count = bits.read(nBits);
			while (count >= 2) {
				if (bits.remaining < 11) return undefined;
				const pair = bits.read(11);
				if (pair >= 45 * 45) return undefined;
				result += ALPHANUMERIC_CHARS[Math.floor(pair / 45)] + ALPHANUMERIC_CHARS[pair % 45];
				count -= 2;
			}
			if (count === 1) {
				if (bits.remaining < 6) return undefined;
				const single = bits.read(6);
				if (single >= 45) return undefined;
				result += ALPHANUMERIC_CHARS[single];
			}
		} else if (mode === 4) {
			// Byte
			const nBits = countBits(4);
			if (bits.remaining < nBits) return undefined;
			const count = bits.read(nBits);
			if (bits.remaining < count * 8) return undefined;
			for (let i = 0; i < count; i++) {
				outBytes.push(bits.read(8));
			}
		} else {
			return undefined;
		}
	}

	flushUtf8();
	return result.length > 0 ? result : undefined;
}

function findBottomRightAlignment(
	dark: Uint8Array,
	width: number,
	height: number,
	predX: number,
	predY: number,
	moduleSize: number
): { x: number; y: number } | undefined {
	const radius = Math.max(3, Math.round(moduleSize * 3.5));
	const minX = Math.max(2, Math.round(predX) - radius);
	const maxX = Math.min(width - 3, Math.round(predX) + radius);
	const minY = Math.max(2, Math.round(predY) - radius);
	const maxY = Math.min(height - 3, Math.round(predY) + radius);
	const maxRun = Math.max(2, Math.ceil(moduleSize * 2.2));

	const checkAxis = (fixed: number, center: number, vertical: boolean): number | undefined => {
		const limit = vertical ? height : width;
		const at = (pos: number) => (vertical ? dark[pos * width + fixed] : dark[fixed * width + pos]) === 1;
		if (!at(center)) return undefined;
		const counts = [0, 0, 0];
		let p = center;
		while (p >= 0 && at(p) && counts[1] <= maxRun) {
			counts[1]++;
			p--;
		}
		if (p < 0 || counts[1] > maxRun) return undefined;
		while (p >= 0 && !at(p) && counts[0] <= maxRun) {
			counts[0]++;
			p--;
		}
		if (counts[0] === 0 || counts[0] > maxRun) return undefined;
		p = center + 1;
		while (p < limit && at(p) && counts[1] <= maxRun) {
			counts[1]++;
			p++;
		}
		if (p >= limit || counts[1] > maxRun) return undefined;
		while (p < limit && !at(p) && counts[2] <= maxRun) {
			counts[2]++;
			p++;
		}
		if (counts[2] === 0 || counts[2] > maxRun) return undefined;
		const avg = (counts[0] + counts[1] + counts[2]) / 3;
		if (Math.abs(counts[0] - avg) > avg * 0.8 || Math.abs(counts[1] - avg) > avg * 0.8 || Math.abs(counts[2] - avg) > avg * 0.8) {
			return undefined;
		}
		return p - counts[2] - counts[1] / 2;
	};

	let bestDist = Number.POSITIVE_INFINITY;
	let best: { x: number; y: number } | undefined;
	for (let y = minY; y <= maxY; y++) {
		for (let x = minX; x <= maxX; x++) {
			if (dark[y * width + x] !== 1) continue;
			const cx = checkAxis(y, x, false);
			if (cx === undefined) continue;
			const cy = checkAxis(Math.round(cx), y, true);
			if (cy === undefined) continue;
			const d = Math.hypot(cx - predX, cy - predY);
			if (d < bestDist) {
				bestDist = d;
				best = { x: cx, y: cy };
			}
		}
	}
	return best;
}

type Homography = readonly [number, number, number, number, number, number, number, number, number];

function computeQuadToQuad(
	src: readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }],
	dst: readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
): Homography | undefined {
	const sqToQuad = (
		pts: readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]
	): Homography | undefined => {
		const [p0, p1, p2, p3] = pts;
		const dx3 = p0.x - p1.x + p2.x - p3.x;
		const dy3 = p0.y - p1.y + p2.y - p3.y;
		if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
			return [p1.x - p0.x, p2.x - p1.x, p0.x, p1.y - p0.y, p2.y - p1.y, p0.y, 0, 0, 1];
		}
		const dx1 = p1.x - p2.x;
		const dx2 = p3.x - p2.x;
		const dy1 = p1.y - p2.y;
		const dy2 = p3.y - p2.y;
		const denom = dx1 * dy2 - dx2 * dy1;
		if (Math.abs(denom) < 1e-9) return undefined;
		const g = (dx3 * dy2 - dx2 * dy3) / denom;
		const h = (dx1 * dy3 - dx3 * dy1) / denom;
		return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
	};

	const adj = (m: Homography): Homography => [
		m[4] * m[8] - m[5] * m[7],
		m[2] * m[7] - m[1] * m[8],
		m[1] * m[5] - m[2] * m[4],
		m[5] * m[6] - m[3] * m[8],
		m[0] * m[8] - m[2] * m[6],
		m[2] * m[3] - m[0] * m[5],
		m[3] * m[7] - m[4] * m[6],
		m[1] * m[6] - m[0] * m[7],
		m[0] * m[4] - m[1] * m[3]
	];

	const mul = (a: Homography, b: Homography): Homography => [
		a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
		a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
		a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
		a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
		a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
		a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
		a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
		a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
		a[6] * b[2] + a[7] * b[5] + a[8] * b[8]
	];

	const a = sqToQuad(src);
	const b = sqToQuad(dst);
	if (!a || !b) return undefined;
	return mul(b, adj(a));
}

function sampleGrid(
	dark: Uint8Array,
	width: number,
	height: number,
	size: number,
	mapPoint: (colCenter: number, rowCenter: number) => { x: number; y: number }
): Uint8Array | undefined {
	const grid = new Uint8Array(size * size);
	for (let r = 0; r < size; r++) {
		for (let c = 0; c < size; c++) {
			const pt = mapPoint(c + 0.5, r + 0.5);
			const x = Math.floor(pt.x);
			const y = Math.floor(pt.y);
			if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
			grid[r * size + c] = dark[y * width + x];
		}
	}
	return grid;
}

function decodeSampledMatrix(grid: Uint8Array, version: number): string | undefined {
	const size = 17 + 4 * version;
	const at = (r: number, c: number) => grid[r * size + c];

	// Copy 1 around top-left finder: MSB at (8,0) .. LSB at (0,8)
	const copy1Coords: ReadonlyArray<readonly [number, number]> = [
		[8, 0],
		[8, 1],
		[8, 2],
		[8, 3],
		[8, 4],
		[8, 5],
		[8, 7],
		[8, 8],
		[7, 8],
		[5, 8],
		[4, 8],
		[3, 8],
		[2, 8],
		[1, 8],
		[0, 8]
	];
	let copy1 = 0;
	for (const [r, c] of copy1Coords) {
		copy1 = (copy1 << 1) | at(r, c);
	}

	let copy2 = 0;
	for (let r = size - 1; r >= size - 7; r--) {
		copy2 = (copy2 << 1) | at(r, 8);
	}
	for (let c = size - 8; c < size; c++) {
		copy2 = (copy2 << 1) | at(8, c);
	}

	const format = decodeFormatInfo(copy1, copy2);
	if (!format) return undefined;

	const functionMask = buildFunctionMask(version, size);
	let totalDataBits = 0;
	for (let i = 0; i < functionMask.length; i++) {
		if (!functionMask[i]) totalDataBits++;
	}
	const totalCodewords = Math.floor(totalDataBits / 8);
	const codewords = new Uint8Array(totalCodewords);
	let cwIdx = 0;
	let bitAcc = 0;
	let bitCount = 0;
	let upward = true;

	for (let rightCol = size - 1; rightCol >= 1 && cwIdx < totalCodewords; rightCol -= 2) {
		if (rightCol === 6) rightCol = 5;
		for (let step = 0; step < size && cwIdx < totalCodewords; step++) {
			const r = upward ? size - 1 - step : step;
			for (let dc = 0; dc < 2 && cwIdx < totalCodewords; dc++) {
				const c = rightCol - dc;
				if (functionMask[r * size + c]) continue;
				const unmasked = at(r, c) ^ (applyMaskBit(format.mask, r, c) ? 1 : 0);
				bitAcc = (bitAcc << 1) | unmasked;
				bitCount++;
				if (bitCount === 8) {
					codewords[cwIdx++] = bitAcc;
					bitAcc = 0;
					bitCount = 0;
				}
			}
		}
		upward = !upward;
	}
	if (cwIdx < totalCodewords) return undefined;

	const ecPerBlock = EC_CODEWORDS_PER_BLOCK[format.ecLevel]?.[version];
	const numBlocks = NUM_EC_BLOCKS[format.ecLevel]?.[version];
	if (!ecPerBlock || !numBlocks) return undefined;

	const totalEc = numBlocks * ecPerBlock;
	if (totalEc >= totalCodewords) return undefined;
	const totalData = totalCodewords - totalEc;
	const shortDataLen = Math.floor(totalData / numBlocks);
	const numLongBlocks = totalData % numBlocks;
	const numShortBlocks = numBlocks - numLongBlocks;

	const blocks: Uint8Array[] = [];
	for (let b = 0; b < numBlocks; b++) {
		const dataLen = b < numShortBlocks ? shortDataLen : shortDataLen + 1;
		blocks.push(new Uint8Array(dataLen + ecPerBlock));
	}

	let srcOffset = 0;
	const maxDataLen = numLongBlocks > 0 ? shortDataLen + 1 : shortDataLen;
	for (let col = 0; col < maxDataLen; col++) {
		for (let b = 0; b < numBlocks; b++) {
			const dataLen = b < numShortBlocks ? shortDataLen : shortDataLen + 1;
			if (col < dataLen) {
				blocks[b][col] = codewords[srcOffset++];
			}
		}
	}
	for (let col = 0; col < ecPerBlock; col++) {
		for (let b = 0; b < numBlocks; b++) {
			const dataLen = b < numShortBlocks ? shortDataLen : shortDataLen + 1;
			blocks[b][dataLen + col] = codewords[srcOffset++];
		}
	}

	const dataBytes = new Uint8Array(totalData);
	let dstOffset = 0;
	for (let b = 0; b < numBlocks; b++) {
		const dataLen = b < numShortBlocks ? shortDataLen : shortDataLen + 1;
		if (!reedSolomonCorrect(blocks[b], ecPerBlock)) return undefined;
		dataBytes.set(blocks[b].subarray(0, dataLen), dstOffset);
		dstOffset += dataLen;
	}

	return decodeDataSegments(dataBytes, version);
}

export function decodeQrFromTriple(dark: Uint8Array, width: number, height: number, match: QrTripleMatch): string | undefined {
	const { corner, first, second, versions } = match;
	const cross = (first.x - corner.x) * (second.y - corner.y) - (first.y - corner.y) * (second.x - corner.x);
	const orientations: ReadonlyArray<readonly [typeof first, typeof second]> =
		cross >= 0
			? [
					[first, second],
					[second, first]
				]
			: [
					[second, first],
					[first, second]
				];

	const moduleSize = (corner.moduleSize + first.moduleSize + second.moduleSize) / 3;

	for (const version of versions) {
		if (version < 1 || version > MAX_SUPPORTED_VERSION) continue;
		const size = 17 + 4 * version;
		const span = size - 7;

		for (const [topRight, bottomLeft] of orientations) {
			const ux = (topRight.x - corner.x) / span;
			const uy = (topRight.y - corner.y) / span;
			const vx = (bottomLeft.x - corner.x) / span;
			const vy = (bottomLeft.y - corner.y) / span;

			if (version >= 2) {
				const alignOffset = size - 10;
				const predX = corner.x + ux * alignOffset + vx * alignOffset;
				const predY = corner.y + uy * alignOffset + vy * alignOffset;
				const align = findBottomRightAlignment(dark, width, height, predX, predY, moduleSize);
				if (align) {
					const homography = computeQuadToQuad(
						[
							{ x: 3.5, y: 3.5 },
							{ x: size - 3.5, y: 3.5 },
							{ x: size - 6.5, y: size - 6.5 },
							{ x: 3.5, y: size - 6.5 }
						],
						[
							{ x: corner.x, y: corner.y },
							{ x: topRight.x, y: topRight.y },
							align,
							{ x: corner.x + vx * alignOffset, y: corner.y + vy * alignOffset }
						]
					);
					if (homography) {
						const grid = sampleGrid(dark, width, height, size, (col, row) => {
							const denom = homography[6] * col + homography[7] * row + homography[8];
							return {
								x: (homography[0] * col + homography[1] * row + homography[2]) / denom,
								y: (homography[3] * col + homography[4] * row + homography[5]) / denom
							};
						});
						if (grid) {
							const decoded = decodeSampledMatrix(grid, version);
							if (decoded !== undefined) return decoded;
						}
					}
				}
			}

			const affineGrid = sampleGrid(dark, width, height, size, (col, row) => ({
				x: corner.x + (col - 3.5) * ux + (row - 3.5) * vx,
				y: corner.y + (col - 3.5) * uy + (row - 3.5) * vy
			}));
			if (affineGrid) {
				const decoded = decodeSampledMatrix(affineGrid, version);
				if (decoded !== undefined) return decoded;
			}
		}
	}
	return undefined;
}
