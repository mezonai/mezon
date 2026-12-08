/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { loadMediaPipeScripts as LoadMediaPipeScripts } from './mediaPipeBackground';

let loadMediaPipeScripts: typeof LoadMediaPipeScripts;
let scripts: HTMLScriptElement[];
let shouldFail: (src: string) => boolean;

beforeEach(async () => {
	jest.resetModules();
	document.head.innerHTML = '';
	Object.assign(window, { SelfieSegmentation: undefined });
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
	Object.assign(window, { SelfieSegmentation: undefined });
});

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
