import { getSurfaceMaterial, subscribeSurfaceMaterial } from '@mezon/themes';
import { IS_SAFARI } from '@mezon/utils';
import { useEffect, useMemo, useState } from 'react';

function buildBezelMapDataUri(width: number, height: number, cornerRatio: number, bezelRatio: number, twoAxis: boolean): string {
	if (typeof document === 'undefined') {
		return '';
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return '';
	}
	const img = ctx.createImageData(width, height);
	const data = img.data;
	const hw = width / 2;
	const hh = height / 2;
	const r = Math.min(hw, hh) * cornerRatio;
	const maxDepth = Math.min(hw, hh) * bezelRatio;

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const px = x + 0.5 - hw;
			const py = y + 0.5 - hh;
			const qx = Math.abs(px) - (hw - r);
			const qy = Math.abs(py) - (hh - r);
			const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
			const inDist = Math.min(Math.max(qx, qy), 0);
			const sdf = outDist + inDist - r;

			let dx = 0;
			let dy = 0;

			if (sdf <= 0 && sdf > -maxDepth) {
				const t = 1 - -sdf / maxDepth;
				const mag = Math.pow(t, 2.15) * (1 - 0.12 * (1 - t));

				let nx = 0;
				let ny = 0;
				if (twoAxis) {
					if (qx > 0 && qy > 0) {
						const d = Math.hypot(qx, qy) || 1;
						nx = (px >= 0 ? 1 : -1) * (qx / d);
						ny = (py >= 0 ? 1 : -1) * (qy / d);
					} else if (qx > qy) {
						nx = px >= 0 ? 1 : -1;
					} else {
						ny = py >= 0 ? 1 : -1;
					}
				} else {
					const edgeY = Math.abs(py) / hh;
					ny = py >= 0 ? edgeY : -edgeY;
				}
				dx = -nx * mag;
				dy = -ny * mag;
			}

			const idx = (y * width + x) * 4;
			data[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 120)));
			data[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 120)));
			data[idx + 2] = 128;
			data[idx + 3] = 255;
		}
	}
	ctx.putImageData(img, 0, 0);
	return canvas.toDataURL('image/png');
}

const isRefractionFilterEnabled = () => {
	const settings = getSurfaceMaterial();
	return settings.mode === 'liquid-glass' && settings.lensRefraction && !IS_SAFARI;
};

export const LiquidGlassFilterDefs = () => {
	const [enabled, setEnabled] = useState(isRefractionFilterEnabled);

	useEffect(() => {
		return subscribeSurfaceMaterial(() => {
			setEnabled(isRefractionFilterEnabled());
		});
	}, []);

	const maps = useMemo(() => {
		if (!enabled) {
			return null;
		}
		return {
			pill: buildBezelMapDataUri(160, 160, 0.46, 0.26, true),
			bar: buildBezelMapDataUri(64, 96, 0.32, 0.24, false),
			panel: buildBezelMapDataUri(200, 280, 0.08, 0.12, true)
		};
	}, [enabled]);

	if (!enabled || !maps || (!maps.pill && !maps.bar)) {
		return null;
	}

	return (
		<svg width={0} height={0} style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
			<defs>
				<filter
					id="mz-lg-refract-pill"
					filterUnits="objectBoundingBox"
					x="0%"
					y="0%"
					width="100%"
					height="100%"
					colorInterpolationFilters="sRGB"
				>
					<feImage href={maps.pill} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
					<feDisplacementMap in="SourceGraphic" in2="dispMap" scale={14} xChannelSelector="R" yChannelSelector="G" />
				</filter>
				<filter
					id="mz-lg-refract-bar"
					filterUnits="objectBoundingBox"
					x="0%"
					y="0%"
					width="100%"
					height="100%"
					colorInterpolationFilters="sRGB"
				>
					<feImage href={maps.bar} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
					<feDisplacementMap in="SourceGraphic" in2="dispMap" scale={12} xChannelSelector="R" yChannelSelector="G" />
				</filter>
				<filter
					id="mz-lg-refract-panel"
					filterUnits="objectBoundingBox"
					x="0%"
					y="0%"
					width="100%"
					height="100%"
					colorInterpolationFilters="sRGB"
				>
					<feImage href={maps.panel} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="dispMap" />
					<feDisplacementMap in="SourceGraphic" in2="dispMap" scale={22} xChannelSelector="R" yChannelSelector="G" />
				</filter>
			</defs>
		</svg>
	);
};

export default LiquidGlassFilterDefs;
