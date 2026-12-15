import { hasQrCode } from './imageQrDetector';

const INVITE_QR = [
	'#######.#.####.#.......##.#######',
	'#.....#...##.##...##....#.#.....#',
	'#.###.#..#.#..#..##..#..#.#.###.#',
	'#.###.#.####...###.#.##...#.###.#',
	'#.###.#.#..#.#..#..#.##...#.###.#',
	'#.....#.#..###.#....#####.#.....#',
	'#######.#.#.#.#.#.#.#.#.#.#######',
	'........#.##..#..#.####.#........',
	'#...#.#######.####..##########..#',
	'##.....#.#.....#.##..#.#.#...##..',
	'#..##.####...####.#....###...#...',
	'#.#..#.###.#.#.##..##.#.###....##',
	'#.#####.#.##.#..#..#..########.##',
	'##.###........#...###...#.....#..',
	'..#..##.#.#..#.#.##.####.#####.#.',
	'...#....####.######..#..######...',
	'#...####.#..###.####.##.#.#.##.#.',
	'.##.#..#....#.##..#....#.#...##..',
	'....######.#.#.###...###...#.#...',
	'##.##...##....##.#####...#.#...#.',
	'#.#...#.##.##.....#.#..#.#####..#',
	'#.#......#......##.#.####.....##.',
	'..##..###..##...#.##.#######.###.',
	'.....#...###.....#####...#..##.##',
	'###..##..#####.####.##..######.#.',
	'........##.##..#.#...#.##...#.#..',
	'#######.###.##.##.#.#...#.#.##...',
	'#.....#.....#..##.....#.#...#..#.',
	'#.###.#.##..##.##.....#.######.##',
	'#.###.#..#..###...####.##.###.##.',
	'#.###.#........#.#..#.....###.#..',
	'#.....#..###.######..#..#.#..#...',
	'#######.##.#.#..#######.#.#..#..#'
];

type Gray = { luma: Uint8Array; width: number; height: number };

function render(modules: string[], moduleSize: number, { dark = 0, light = 255, quietZone = 4 } = {}): Gray {
	const width = (modules.length + quietZone * 2) * moduleSize;
	const luma = new Uint8Array(width * width).fill(light);
	modules.forEach((row, r) => {
		[...row].forEach((cell, c) => {
			if (cell !== '#') return;
			for (let y = 0; y < moduleSize; y++) {
				for (let x = 0; x < moduleSize; x++) {
					luma[((r + quietZone) * moduleSize + y) * width + (c + quietZone) * moduleSize + x] = dark;
				}
			}
		});
	});
	return { luma, width, height: width };
}

function place(image: Gray, width: number, height: number, left: number, top: number, background = 255): Gray {
	const luma = new Uint8Array(width * height).fill(background);
	for (let y = 0; y < image.height; y++) {
		for (let x = 0; x < image.width; x++) {
			luma[(top + y) * width + left + x] = image.luma[y * image.width + x];
		}
	}
	return { luma, width, height };
}

function rotate(image: Gray, degrees: number): Gray {
	const radians = (degrees * Math.PI) / 180;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const size = Math.ceil(Math.abs(image.width * cos) + Math.abs(image.height * sin));
	const luma = new Uint8Array(size * size).fill(255);
	const center = size / 2;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const dx = x - center;
			const dy = y - center;
			const sourceX = Math.round(dx * cos + dy * sin + image.width / 2);
			const sourceY = Math.round(-dx * sin + dy * cos + image.height / 2);
			if (sourceX >= 0 && sourceY >= 0 && sourceX < image.width && sourceY < image.height) {
				luma[y * size + x] = image.luma[sourceY * image.width + sourceX];
			}
		}
	}
	return { luma, width: size, height: size };
}

function onlyFinderPatterns(modules: string[]): string[] {
	const count = modules.length;
	const inFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= count - 7) || (r >= count - 7 && c < 7);
	return modules.map((row, r) => [...row].map((cell, c) => (inFinder(r, c) ? cell : '.')).join(''));
}

function noise(width: number, height: number, seed: number): Gray {
	const luma = new Uint8Array(width * height);
	let state = seed;
	for (let i = 0; i < luma.length; i++) {
		state = (state * 1664525 + 1013904223) >>> 0;
		luma[i] = state >>> 24;
	}
	return { luma, width, height };
}

const detect = (image: Gray) => hasQrCode(image.luma, image.width, image.height);

describe('hasQrCode', () => {
	it.each([2, 3, 4, 8])('detects a QR code with %ipx modules', (moduleSize) => {
		expect(detect(render(INVITE_QR, moduleSize))).toBe(true);
	});

	it('detects a small QR code inside a large photo', () => {
		expect(detect(place(render(INVITE_QR, 3), 1200, 900, 700, 400, 235))).toBe(true);
	});

	it('detects a low contrast QR code', () => {
		expect(detect(render(INVITE_QR, 4, { dark: 90, light: 200 }))).toBe(true);
	});

	it.each([90, 180, 30, 45])('detects a QR code rotated by %i degrees', (degrees) => {
		expect(detect(rotate(render(INVITE_QR, 6), degrees))).toBe(true);
	});

	it('ignores images without a QR code', () => {
		expect(detect({ luma: new Uint8Array(400 * 300).fill(255), width: 400, height: 300 })).toBe(false);
		expect(detect(noise(400, 400, 7))).toBe(false);
		const checkerboard = new Uint8Array(320 * 320);
		for (let y = 0; y < 320; y++) {
			for (let x = 0; x < 320; x++) {
				checkerboard[y * 320 + x] = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 255 : 0;
			}
		}
		expect(detect({ luma: checkerboard, width: 320, height: 320 })).toBe(false);
	});

	it('needs the timing pattern between the finder patterns', () => {
		expect(detect(render(onlyFinderPatterns(INVITE_QR), 4))).toBe(false);
	});

	it('ignores images too small to hold a QR code', () => {
		expect(detect({ luma: new Uint8Array(30 * 30), width: 30, height: 30 })).toBe(false);
	});
});
