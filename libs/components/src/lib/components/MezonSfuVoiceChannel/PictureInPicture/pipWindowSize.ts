export interface PipSize {
	width: number;
	height: number;
}

const STORAGE_KEY = 'voice-call-pip-size';
const DEFAULT_SIZE: PipSize = { width: 520, height: 480 };
const MIN_SIZE: PipSize = { width: 320, height: 280 };

export const parsePipSize = (saved: string | null): PipSize => {
	try {
		const size = JSON.parse(saved ?? 'null') as Partial<PipSize> | null;
		if (!Number.isFinite(size?.width) || !Number.isFinite(size?.height)) return DEFAULT_SIZE;
		return { width: Math.max(MIN_SIZE.width, size?.width as number), height: Math.max(MIN_SIZE.height, size?.height as number) };
	} catch {
		return DEFAULT_SIZE;
	}
};

export const readPipSize = () => parsePipSize(localStorage.getItem(STORAGE_KEY));

export const savePipSize = ({ width, height }: PipSize) => {
	if (width > 0 && height > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify({ width, height }));
};
