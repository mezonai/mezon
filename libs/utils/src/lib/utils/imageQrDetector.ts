import { decodeQrFromTriple } from './imageQrDecoder';

const REGION_SIZE = 8;
const MIN_DYNAMIC_RANGE = 24;
const MIN_IMAGE_EDGE = 5 * REGION_SIZE;
const ROW_SKIP = 2;
const MIN_CENTER_HITS = 2;
const MAX_CANDIDATES = 12;
const MAX_MODULE_SIZE_RATIO = 1.5;
const MAX_LEG_RATIO = 1.3;
const HYPOTENUSE_TOLERANCE = 0.1;
const VERSION_SEARCH_RADIUS = 2;
const MIN_TIMING_SAMPLES = 5;
const MIN_TIMING_MATCH = 0.8;

export type FinderCenter = { x: number; y: number; moduleSize: number; count: number };
export type QrTripleMatch = { corner: FinderCenter; first: FinderCenter; second: FinderCenter; versions: number[] };
export type QrScanOutput = { found: boolean; payload?: string };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function binarize(luma: ArrayLike<number>, width: number, height: number): Uint8Array {
	const regionsX = Math.ceil(width / REGION_SIZE);
	const regionsY = Math.ceil(height / REGION_SIZE);
	const blackPoints = new Float32Array(regionsX * regionsY);
	for (let ry = 0; ry < regionsY; ry++) {
		for (let rx = 0; rx < regionsX; rx++) {
			let min = 255;
			let max = 0;
			let sum = 0;
			for (let dy = 0; dy < REGION_SIZE; dy++) {
				const row = Math.min(ry * REGION_SIZE + dy, height - 1) * width;
				for (let dx = 0; dx < REGION_SIZE; dx++) {
					const value = luma[row + Math.min(rx * REGION_SIZE + dx, width - 1)];
					if (value < min) min = value;
					if (value > max) max = value;
					sum += value;
				}
			}
			let blackPoint = sum / (REGION_SIZE * REGION_SIZE);
			if (max - min <= MIN_DYNAMIC_RANGE) {
				blackPoint = min / 2;
				if (rx > 0 && ry > 0) {
					const neighbors =
						(blackPoints[(ry - 1) * regionsX + rx] +
							2 * blackPoints[ry * regionsX + rx - 1] +
							blackPoints[(ry - 1) * regionsX + rx - 1]) /
						4;
					if (min < neighbors) blackPoint = neighbors;
				}
			}
			blackPoints[ry * regionsX + rx] = blackPoint;
		}
	}
	const dark = new Uint8Array(width * height);
	for (let ry = 0; ry < regionsY; ry++) {
		const top = clamp(ry, 2, regionsY - 3);
		for (let rx = 0; rx < regionsX; rx++) {
			const left = clamp(rx, 2, regionsX - 3);
			let sum = 0;
			for (let oy = -2; oy <= 2; oy++) {
				for (let ox = -2; ox <= 2; ox++) {
					sum += blackPoints[(top + oy) * regionsX + left + ox];
				}
			}
			const threshold = sum / 25;
			const yEnd = Math.min((ry + 1) * REGION_SIZE, height);
			const xEnd = Math.min((rx + 1) * REGION_SIZE, width);
			for (let y = ry * REGION_SIZE; y < yEnd; y++) {
				for (let x = rx * REGION_SIZE; x < xEnd; x++) {
					const index = y * width + x;
					dark[index] = luma[index] <= threshold ? 1 : 0;
				}
			}
		}
	}
	return dark;
}

function totalOf(counts: number[]): number {
	return counts[0] + counts[1] + counts[2] + counts[3] + counts[4];
}

function isFinderRatio(counts: number[]): boolean {
	if (counts.some((count) => count === 0)) return false;
	const total = totalOf(counts);
	if (total < 7) return false;
	const moduleSize = total / 7;
	const maxVariance = moduleSize / 2;
	return (
		Math.abs(moduleSize - counts[0]) < maxVariance &&
		Math.abs(moduleSize - counts[1]) < maxVariance &&
		Math.abs(3 * moduleSize - counts[2]) < 3 * maxVariance &&
		Math.abs(moduleSize - counts[3]) < maxVariance &&
		Math.abs(moduleSize - counts[4]) < maxVariance
	);
}

function centerFromEnd(counts: number[], end: number): number {
	return end - counts[4] - counts[3] - counts[2] / 2;
}

function crossCheck(
	dark: Uint8Array,
	width: number,
	height: number,
	fixed: number,
	start: number,
	maxCount: number,
	originalTotal: number,
	vertical: boolean
): number {
	const limit = vertical ? height : width;
	const isDark = (position: number) => (vertical ? dark[position * width + fixed] : dark[fixed * width + position]) === 1;
	const counts = [0, 0, 0, 0, 0];
	let position = start;
	while (position >= 0 && isDark(position)) {
		counts[2]++;
		position--;
	}
	if (position < 0) return NaN;
	while (position >= 0 && !isDark(position) && counts[1] <= maxCount) {
		counts[1]++;
		position--;
	}
	if (position < 0 || counts[1] > maxCount) return NaN;
	while (position >= 0 && isDark(position) && counts[0] <= maxCount) {
		counts[0]++;
		position--;
	}
	if (counts[0] > maxCount) return NaN;
	position = start + 1;
	while (position < limit && isDark(position)) {
		counts[2]++;
		position++;
	}
	if (position === limit) return NaN;
	while (position < limit && !isDark(position) && counts[3] < maxCount) {
		counts[3]++;
		position++;
	}
	if (position === limit || counts[3] >= maxCount) return NaN;
	while (position < limit && isDark(position) && counts[4] < maxCount) {
		counts[4]++;
		position++;
	}
	if (counts[4] >= maxCount) return NaN;
	if (5 * Math.abs(totalOf(counts) - originalTotal) >= 2 * originalTotal) return NaN;
	return isFinderRatio(counts) ? centerFromEnd(counts, position) : NaN;
}

function recordCenter(dark: Uint8Array, width: number, height: number, counts: number[], endX: number, y: number, centers: FinderCenter[]) {
	const total = totalOf(counts);
	const rowCenterX = centerFromEnd(counts, endX);
	const centerY = crossCheck(dark, width, height, Math.floor(rowCenterX), y, counts[2], total, true);
	if (Number.isNaN(centerY)) return;
	const centerX = crossCheck(dark, width, height, Math.floor(centerY), Math.floor(rowCenterX), counts[2], total, false);
	if (Number.isNaN(centerX)) return;
	const moduleSize = total / 7;
	const existing = centers.find(
		(center) =>
			Math.abs(center.x - centerX) <= moduleSize &&
			Math.abs(center.y - centerY) <= moduleSize &&
			Math.abs(center.moduleSize - moduleSize) <= Math.max(1, center.moduleSize)
	);
	if (!existing) {
		centers.push({ x: centerX, y: centerY, moduleSize, count: 1 });
		return;
	}
	const merged = existing.count + 1;
	existing.x = (existing.x * existing.count + centerX) / merged;
	existing.y = (existing.y * existing.count + centerY) / merged;
	existing.moduleSize = (existing.moduleSize * existing.count + moduleSize) / merged;
	existing.count = merged;
}

function findFinderCenters(dark: Uint8Array, width: number, height: number): FinderCenter[] {
	const centers: FinderCenter[] = [];
	const counts = [0, 0, 0, 0, 0];
	for (let y = 0; y < height; y += ROW_SKIP) {
		counts.fill(0);
		let state = 0;
		const row = y * width;
		for (let x = 0; x < width; x++) {
			if (dark[row + x]) {
				if (state & 1) state++;
				counts[state]++;
			} else if (state & 1) {
				counts[state]++;
			} else if (state === 4) {
				if (isFinderRatio(counts)) recordCenter(dark, width, height, counts, x, y, centers);
				counts[0] = counts[2];
				counts[1] = counts[3];
				counts[2] = counts[4];
				counts[3] = 1;
				counts[4] = 0;
				state = 3;
			} else {
				state++;
				counts[state]++;
			}
		}
		if (state === 4 && isFinderRatio(counts)) recordCenter(dark, width, height, counts, width, y, centers);
	}
	return centers;
}

const distance = (a: FinderCenter, b: FinderCenter) => Math.hypot(a.x - b.x, a.y - b.y);

function timingMatches(
	dark: Uint8Array,
	width: number,
	height: number,
	corner: FinderCenter,
	along: FinderCenter,
	across: FinderCenter,
	version: number
): boolean {
	const length = distance(corner, along);
	const acrossLength = distance(corner, across);
	const modules = 10 + 4 * version;
	const step = length / modules;
	const ux = (along.x - corner.x) / length;
	const uy = (along.y - corner.y) / length;
	const vx = (across.x - corner.x) / acrossLength;
	const vy = (across.y - corner.y) / acrossLength;
	let samples = 0;
	let matches = 0;
	for (let k = 5; k <= modules - 5; k++) {
		const x = Math.round(corner.x + (ux * k + vx * 3) * step);
		const y = Math.round(corner.y + (uy * k + vy * 3) * step);
		if (x < 0 || y < 0 || x >= width || y >= height) return false;
		samples++;
		if (dark[y * width + x] === ((k - 5) % 2 === 0 ? 1 : 0)) matches++;
	}
	return samples >= MIN_TIMING_SAMPLES && matches >= samples * MIN_TIMING_MATCH;
}

function matchingTimingVersions(
	dark: Uint8Array,
	width: number,
	height: number,
	corner: FinderCenter,
	along: FinderCenter,
	across: FinderCenter,
	rowModuleSize: number
): number[] {
	const length = distance(corner, along);
	let angle = Math.abs(Math.atan2(along.y - corner.y, along.x - corner.x)) % (Math.PI / 2);
	if (angle > Math.PI / 4) angle = Math.PI / 2 - angle;
	const moduleSize = rowModuleSize * Math.cos(angle);
	const estimate = Math.round((length / moduleSize - 10) / 4);
	const versions: number[] = [];
	for (let delta = 0; delta <= VERSION_SEARCH_RADIUS; delta++) {
		const candidates = delta === 0 ? [estimate] : [estimate - delta, estimate + delta];
		for (const version of candidates) {
			if (version >= 1 && version <= 40 && timingMatches(dark, width, height, corner, along, across, version)) {
				versions.push(version);
			}
		}
	}
	return versions;
}

function matchQrTriple(
	dark: Uint8Array,
	width: number,
	height: number,
	a: FinderCenter,
	b: FinderCenter,
	c: FinderCenter
): QrTripleMatch | undefined {
	const sizes = [a.moduleSize, b.moduleSize, c.moduleSize];
	if (Math.max(...sizes) > Math.min(...sizes) * MAX_MODULE_SIZE_RATIO) return undefined;
	const ab = distance(a, b);
	const bc = distance(b, c);
	const ca = distance(c, a);
	const [corner, first, second, hypotenuse]: [FinderCenter, FinderCenter, FinderCenter, number] =
		bc >= ab && bc >= ca ? [a, b, c, bc] : ca >= ab && ca >= bc ? [b, c, a, ca] : [c, a, b, ab];
	const legA = distance(corner, first);
	const legB = distance(corner, second);
	if (Math.max(legA, legB) > Math.min(legA, legB) * MAX_LEG_RATIO) return undefined;
	const expected = Math.hypot(legA, legB);
	if (Math.abs(hypotenuse - expected) > expected * HYPOTENUSE_TOLERANCE) return undefined;
	const moduleSize = (a.moduleSize + b.moduleSize + c.moduleSize) / 3;
	const versionsA = matchingTimingVersions(dark, width, height, corner, first, second, moduleSize);
	if (!versionsA.length) return undefined;
	const versionsB = matchingTimingVersions(dark, width, height, corner, second, first, moduleSize);
	if (!versionsB.length) return undefined;
	const shared = versionsA.filter((v) => versionsB.includes(v));
	const versions = shared.length > 0 ? shared : [...new Set([...versionsA, ...versionsB])];
	return { corner, first, second, versions };
}

export function scanQrCode(luma: ArrayLike<number>, width: number, height: number): QrScanOutput {
	if (width < MIN_IMAGE_EDGE || height < MIN_IMAGE_EDGE) return { found: false };
	const dark = binarize(luma, width, height);
	const candidates = findFinderCenters(dark, width, height)
		.filter((center) => center.count >= MIN_CENTER_HITS)
		.sort((left, right) => right.count - left.count)
		.slice(0, MAX_CANDIDATES);
	let found = false;
	for (let i = 0; i < candidates.length; i++) {
		for (let j = i + 1; j < candidates.length; j++) {
			for (let k = j + 1; k < candidates.length; k++) {
				const match = matchQrTriple(dark, width, height, candidates[i], candidates[j], candidates[k]);
				if (!match) continue;
				found = true;
				const payload = decodeQrFromTriple(dark, width, height, match);
				if (payload !== undefined) return { found: true, payload };
			}
		}
	}
	return { found };
}

export function hasQrCode(luma: ArrayLike<number>, width: number, height: number): boolean {
	if (width < MIN_IMAGE_EDGE || height < MIN_IMAGE_EDGE) return false;
	const dark = binarize(luma, width, height);
	const candidates = findFinderCenters(dark, width, height)
		.filter((center) => center.count >= MIN_CENTER_HITS)
		.sort((left, right) => right.count - left.count)
		.slice(0, MAX_CANDIDATES);
	for (let i = 0; i < candidates.length; i++) {
		for (let j = i + 1; j < candidates.length; j++) {
			for (let k = j + 1; k < candidates.length; k++) {
				if (matchQrTriple(dark, width, height, candidates[i], candidates[j], candidates[k])) return true;
			}
		}
	}
	return false;
}
