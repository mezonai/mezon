/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { loadMediaPipeScripts as LoadMediaPipeScripts } from './mediaPipeBackground';
import {
	MEDIAPIPE_SELFIE_SEGMENTATION_FALLBACK_URL,
	MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY,
	MEDIAPIPE_SELFIE_SEGMENTATION_URL
} from './mediaPipeBackground';

let loadMediaPipeScripts: typeof LoadMediaPipeScripts;
let scripts: HTMLScriptElement[];
let respondToScript: jest.Mock<(script: HTMLScriptElement) => void>;

beforeEach(async () => {
	jest.resetModules();
	document.head.innerHTML = '';
	scripts = [];
	respondToScript = jest.fn((script: HTMLScriptElement) => {
		Object.assign(window, { SelfieSegmentation: jest.fn() });
		script.dispatchEvent(new Event('load'));
	});
	const append = document.head.appendChild.bind(document.head);
	jest.spyOn(document.head, 'appendChild').mockImplementation((node) => {
		append(node);
		const script = node as HTMLScriptElement;
		scripts.push(script);
		queueMicrotask(() => respondToScript(script));
		return node;
	});
	({ loadMediaPipeScripts } = await import('./mediaPipeBackground'));
});

afterEach(() => {
	jest.restoreAllMocks();
	document.head.innerHTML = '';
	Object.assign(window, { SelfieSegmentation: undefined });
});

describe('on-demand MediaPipe scripts', () => {
	it('loads only selfie segmentation on demand and shares the request between concurrent callers', async () => {
		expect(scripts).toHaveLength(0);
		const first = loadMediaPipeScripts();
		expect(loadMediaPipeScripts()).toBe(first);
		await first;
		expect(scripts).toHaveLength(1);
		expect(scripts[0]).toMatchObject({
			src: MEDIAPIPE_SELFIE_SEGMENTATION_URL,
			async: true,
			integrity: MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY,
			crossOrigin: 'anonymous'
		});
		expect(scripts[0].integrity).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
		await loadMediaPipeScripts();
		expect(scripts).toHaveLength(1);
	});

	it.each(['error', 'load'])('uses the pinned fallback when a primary %s event leaves SelfieSegmentation unavailable', async (event) => {
		respondToScript.mockImplementationOnce((script) => script.dispatchEvent(new Event(event)));
		await loadMediaPipeScripts();
		expect(scripts.map((script) => script.src)).toEqual([MEDIAPIPE_SELFIE_SEGMENTATION_URL, MEDIAPIPE_SELFIE_SEGMENTATION_FALLBACK_URL]);
		expect(scripts[0].isConnected).toBe(false);
		expect(scripts[1].integrity).toBe(MEDIAPIPE_SELFIE_SEGMENTATION_INTEGRITY);
		expect(scripts[1].crossOrigin).toBe('anonymous');
	});

	it('skips the download when SelfieSegmentation is already available', async () => {
		Object.assign(window, { SelfieSegmentation: jest.fn() });
		await loadMediaPipeScripts();
		expect(scripts).toHaveLength(0);
	});

	it('removes failed scripts and retries after a network failure', async () => {
		const fail = (script: HTMLScriptElement) => script.dispatchEvent(new Event('error'));
		respondToScript.mockImplementationOnce(fail).mockImplementationOnce(fail);
		await expect(loadMediaPipeScripts()).rejects.toThrow();
		expect(document.head.querySelectorAll('script')).toHaveLength(0);
		await loadMediaPipeScripts();
		expect(scripts.map((script) => script.src)).toEqual([
			MEDIAPIPE_SELFIE_SEGMENTATION_URL,
			MEDIAPIPE_SELFIE_SEGMENTATION_FALLBACK_URL,
			MEDIAPIPE_SELFIE_SEGMENTATION_URL
		]);
		expect(document.head.querySelectorAll('script')).toHaveLength(1);
	});
});
