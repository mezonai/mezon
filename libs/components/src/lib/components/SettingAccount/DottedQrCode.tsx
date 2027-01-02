import qrcode from 'qrcode-generator';
import { memo, type Ref } from 'react';

// Keep the same UTF-8 byte encoding as react-qr-code.
qrcode.stringToBytes = (value) => Array.from(new TextEncoder().encode(value));

const INK = '#0f172a';
const FINDER_SIZE = 7;

type QrLevel = 'L' | 'M' | 'Q' | 'H';

function computeDottedQr(value: string, margin: number, level: QrLevel) {
	const code = qrcode(0, level);
	for (const part of value.split(/(\d{10,})/)) {
		if (part) code.addData(part, /^\d+$/.test(part) ? 'Numeric' : 'Byte');
	}
	code.make();

	const count = code.getModuleCount();
	const extent = count + 2 * margin;
	const lastFinder = count - FINDER_SIZE;
	const dots: string[] = [];
	for (let row = 0; row < count; row++) {
		const start = row < FINDER_SIZE || row >= lastFinder ? FINDER_SIZE : 0;
		const end = row < FINDER_SIZE ? lastFinder : count;
		for (let col = start; col < end; col++) {
			if (code.isDark(row, col)) {
				// A zero-length stroke with a round cap draws one circular module.
				dots.push(`M${col + 0.5} ${row + 0.5}h0`);
			}
		}
	}

	return { count, extent, lastFinder, dotsPath: dots.join('') };
}

export function buildDottedQrDataUrl(value: string, options: { size?: number; margin?: number; level?: QrLevel } = {}): string {
	const { size = 512, margin = 4, level = 'M' } = options;
	const { count, extent, lastFinder, dotsPath } = computeDottedQr(value, margin, level);
	const finders = [
		[0, 0],
		[lastFinder, 0],
		[0, lastFinder]
	]
		.map(
			([x, y]) =>
				`<g transform="translate(${x} ${y})"><rect x="0.5" y="0.5" width="6" height="6" rx="1.2" fill="none" stroke="${INK}" stroke-width="1"/><rect x="2" y="2" width="3" height="3" rx="0.7" fill="${INK}"/></g>`
		)
		.join('');
	const alignment =
		count > 21
			? `<g transform="translate(${count - 9} ${count - 9})"><rect width="5" height="5" rx="0.45" fill="${INK}"/><rect x="1" y="1" width="3" height="3" rx="0.3" fill="#fff"/><circle cx="2.5" cy="2.5" r="0.5" fill="${INK}"/></g>`
			: '';
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-margin} ${-margin} ${extent} ${extent}"><rect x="${-margin}" y="${-margin}" width="${extent}" height="${extent}" fill="#fff"/><path d="${dotsPath}" fill="none" stroke="${INK}" stroke-width="1.05" stroke-linecap="round"/>${finders}${alignment}</svg>`;
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface DottedQrCodeProps {
	value: string;
	size: number;
	label: string;
	margin?: number;
	level?: QrLevel;
	svgRef?: Ref<SVGSVGElement>;
}

export const DottedQrCode = memo(({ value, size, label, margin = 0, level = 'L', svgRef }: DottedQrCodeProps) => {
	const { count, extent, lastFinder, dotsPath } = computeDottedQr(value, margin, level);

	return (
		<svg
			ref={svgRef}
			xmlns="http://www.w3.org/2000/svg"
			width={size}
			height={size}
			viewBox={`${-margin} ${-margin} ${extent} ${extent}`}
			className="h-auto w-full"
			role="img"
			aria-label={label}
		>
			<rect x={-margin} y={-margin} width={extent} height={extent} fill="#fff" />
			<path d={dotsPath} fill="none" stroke={INK} strokeWidth="1.05" strokeLinecap="round" />
			{[
				[0, 0],
				[lastFinder, 0],
				[0, lastFinder]
			].map(([x, y]) => (
				<g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
					<rect x="0.5" y="0.5" width="6" height="6" rx="1.2" fill="none" stroke={INK} strokeWidth="1" />
					<rect x="2" y="2" width="3" height="3" rx="0.7" fill={INK} />
				</g>
			))}
			{/* From version 2 on, scanners use the lower-right alignment pattern to correct perspective. */}
			{count > 21 && (
				<g transform={`translate(${count - 9} ${count - 9})`}>
					<rect width="5" height="5" rx="0.45" fill={INK} />
					<rect x="1" y="1" width="3" height="3" rx="0.3" fill="#fff" />
					<circle cx="2.5" cy="2.5" r="0.5" fill={INK} />
				</g>
			)}
		</svg>
	);
});
