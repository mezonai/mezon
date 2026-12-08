/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { loadMediaPipeScripts as LoadMediaPipeScripts } from './mediaPipeBackground';
import {
	MEDIAPIPE_CAMERA_UTILS_FALLBACK_URL,
	MEDIAPIPE_CAMERA_UTILS_INTEGRITY,
	MEDIAPIPE_CAMERA_UTILS_URL,
	MEDIAPIPE_SELFIE_SEGMENTATION_FALLBACK_URL,
	MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY,
	MEDIAPIPE_SELFIE_SEGMENTATION_URL
} from './mediaPipeBackground';

let loadMediaPipeScripts: typeof LoadMediaPipeScripts;
let scripts: HTMLScriptElement[];
let shouldFail: (src: string) => boolean;

beforeEach(async () => {
	jest.resetModules();
	document.head.innerHTML = '';
	Object.assign(window, { Camera: undefined, SelfieSegmentation: undefined });
	scripts = [];
	shouldFail = () => false;
	const append = document.head.appendChild.bind(document.head);
	jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
		append(node);
		const script = node as HTMLScriptElement;
		scripts.push(script);
		queueMicrotask(() => {
			if (shouldFail(script.src)) {
				script.dispatchEvent(new Event('error'));
			} else {
				if (script.src.includes('camera_utils')) Object.assign(window, { Camera: jest.fn() });
				if (script.src.includes('selfie_segmentation')) Object.assign(window, { SelfieSegmentation: jest.fn() });
				script.dispatchEvent(new Event('load'));
			}
		});
		return node;
	});
	({ loadMediaPipeScripts } = await import('./mediaPipeBackground'));
});

afterEach(() => {
	jest.restoreAllMocks();
	document.head.innerHTML = '';
	Object.assign(window, { Camera: undefined, SelfieSegmentation: undefined });
});

const addExistingScripts = () => {
	document.head.innerHTML = [MEDIAPIPE_CAMERA_UTILS_URL, MEDIAPIPE_SELFIE_SEGMENTATION_URL].map((src) => `<script src="${src}"></script>`).join('');
};

const expectPinnedFallbacks = () => {
	expect(scripts.map(({ src, integrity, crossOrigin }) => ({ src, integrity, crossOrigin }))).toEqual([
		{ src: MEDIAPIPE_CAMERA_UTILS_FALLBACK_URL, integrity: MEDIAPIPE_CAMERA_UTILS_INTEGRITY, crossOrigin: 'anonymous' },
		{ src: MEDIAPIPE_SELFIE_SEGMENTATION_FALLBACK_URL, integrity: MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY, crossOrigin: 'anonymous' }
	]);
};

describe('on-demand MediaPipe scripts', () => {
	it('does not fetch on import and shares one load between concurrent callers', async () => {
		expect(scripts).toHaveLength(0);
		const first = loadMediaPipeScripts();
		expect(loadMediaPipeScripts()).toBe(first);
		await first;
		expect(scripts).toHaveLength(2);
		for (const script of scripts) {
			expect(script.async).toBe(true);
			expect(script.integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
			expect(script.crossOrigin).toBe('anonymous');
		}
		await loadMediaPipeScripts();
		expect(scripts).toHaveLength(2);
	});

	it('falls back to pinned CDN versions with the same integrity', async () => {
		shouldFail = (src) => src.includes('cdn.komu.vn');
		await loadMediaPipeScripts();
		expect(scripts).toHaveLength(4);
		expect(scripts[1].src).toContain('@mediapipe/camera_utils@0.3.1675466862/');
		expect(scripts[3].src).toContain('@mediapipe/selfie_segmentation@0.1.1675465747/');
		expect(scripts[1].integrity).toBe(scripts[0].integrity);
		expect(scripts[3].integrity).toBe(scripts[2].integrity);
		expect(scripts[1].integrity).toBe(MEDIAPIPE_CAMERA_UTILS_INTEGRITY);
		expect(scripts[3].integrity).toBe(MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY);
		expect(scripts.every((script) => script.crossOrigin === 'anonymous')).toBe(true);
	});

	it('uses pinned fallbacks when existing scripts failed before the loader was called', async () => {
		addExistingScripts();
		jest.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
		await loadMediaPipeScripts();
		expectPinnedFallbacks();
	});

	it('waits for page load before falling back from pending existing scripts', async () => {
		addExistingScripts();
		const readyState = jest.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		const loading = loadMediaPipeScripts();
		expect(scripts).toHaveLength(0);
		readyState.mockReturnValue('complete');
		window.dispatchEvent(new Event('load'));
		await loading;
		expectPinnedFallbacks();
	});

	it('reuses existing scripts whose globals became available', async () => {
		addExistingScripts();
		jest.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
		Object.assign(window, { Camera: jest.fn() });
		const loading = loadMediaPipeScripts();
		Object.assign(window, { SelfieSegmentation: jest.fn() });
		await loading;
		expect(scripts).toHaveLength(0);
		expect(document.head.querySelectorAll('script')).toHaveLength(2);
	});

	it('removes failed scripts and retries after a network failure', async () => {
		shouldFail = () => true;
		await expect(loadMediaPipeScripts()).rejects.toThrow();
		expect(document.head.querySelectorAll('script')).toHaveLength(0);
		shouldFail = () => false;
		await loadMediaPipeScripts();
		expect(document.head.querySelectorAll('script')).toHaveLength(2);
	});
});
