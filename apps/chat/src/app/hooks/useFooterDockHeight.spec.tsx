import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { useFooterDockHeight } from './useFooterDockHeight';

const mockSurfaceListeners = new Set<() => void>();

jest.mock('@mezon/themes', () => ({
	subscribeSurfaceMaterial: (listener: () => void) => {
		mockSurfaceListeners.add(listener);
		return () => {
			mockSurfaceListeners.delete(listener);
		};
	}
}));

type TestRenderer = { unmount: () => void };
const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

type MockResizeEntry = { borderBoxSize?: Array<{ blockSize: number }> };
type ResizeCallback = (entries: MockResizeEntry[]) => void;

class MockResizeObserver {
	static instances: MockResizeObserver[] = [];
	observed: unknown[] = [];
	disconnected = false;
	callback: ResizeCallback;

	constructor(callback: ResizeCallback) {
		this.callback = callback;
		MockResizeObserver.instances.push(this);
	}

	observe(target: unknown) {
		this.observed.push(target);
	}

	disconnect() {
		this.disconnected = true;
	}

	trigger(blockSize: number) {
		this.callback([{ borderBoxSize: [{ blockSize }] }]);
	}
}

function FooterDockProbe() {
	useFooterDockHeight();
	return null;
}

describe('useFooterDockHeight', () => {
	const globalObj = globalThis as unknown as {
		window?: {
			innerWidth: number;
			addEventListener: (event: string, listener: () => void) => void;
			removeEventListener: (event: string, listener: () => void) => void;
		};
		document?: {
			documentElement: {
				getAttribute: (name: string) => string | null;
				style: {
					setProperty: (name: string, value: string) => void;
					removeProperty: (name: string) => void;
				};
			};
			getElementById: (id: string) => { getBoundingClientRect: () => { height: number } } | null;
		};
		ResizeObserver?: typeof MockResizeObserver;
	};

	let renderer: TestRenderer | undefined;
	let materialAttr: string | null;
	let footerHeight: number;
	let styleProps: Map<string, string>;
	let resizeListeners: Set<() => void>;

	const setMaterial = (next: string | null) => {
		materialAttr = next;
		mockSurfaceListeners.forEach((listener) => listener());
	};

	const setViewportWidth = (width: number) => {
		if (globalObj.window) {
			globalObj.window.innerWidth = width;
		}
		resizeListeners.forEach((listener) => listener());
	};

	beforeEach(() => {
		MockResizeObserver.instances = [];
		mockSurfaceListeners.clear();
		resizeListeners = new Set();
		materialAttr = null;
		footerHeight = 58;
		styleProps = new Map();

		globalObj.window = {
			innerWidth: 1440,
			addEventListener: (event, listener) => {
				if (event === 'resize') resizeListeners.add(listener);
			},
			removeEventListener: (event, listener) => {
				if (event === 'resize') resizeListeners.delete(listener);
			}
		};
		globalObj.document = {
			documentElement: {
				getAttribute: (name) => (name === 'data-mz-material' ? materialAttr : null),
				style: {
					setProperty: (name, value) => {
						styleProps.set(name, value);
					},
					removeProperty: (name) => {
						styleProps.delete(name);
					}
				}
			},
			getElementById: (id) =>
				id === 'clan-footer'
					? {
							getBoundingClientRect: () => ({ height: footerHeight })
						}
					: null
		};
		globalObj.ResizeObserver = MockResizeObserver;
	});

	afterEach(() => {
		act(() => {
			renderer?.unmount();
		});
		renderer = undefined;
		delete globalObj.window;
		delete globalObj.document;
		delete globalObj.ResizeObserver;
	});

	it.each([null, 'liquid-glass'])('%s: tracks footer height in every surface mode and updates when voice connects', (material) => {
		materialAttr = material;

		act(() => {
			renderer = create(<FooterDockProbe />);
		});

		expect(MockResizeObserver.instances).toHaveLength(1);
		expect(styleProps.get('--mz-footer-dock-h')).toBe('58px');

		act(() => {
			MockResizeObserver.instances[0].trigger(166);
		});
		expect(styleProps.get('--mz-footer-dock-h')).toBe('166px');

		act(() => {
			MockResizeObserver.instances[0].trigger(58.001);
		});
		expect(styleProps.get('--mz-footer-dock-h')).toBe('58px');
	});

	it('keeps one observer across material and width changes and cleans up on unmount', () => {
		act(() => {
			renderer = create(<FooterDockProbe />);
		});

		act(() => {
			setMaterial('liquid-glass');
			setViewportWidth(390);
		});

		expect(MockResizeObserver.instances).toHaveLength(1);
		expect(styleProps.get('--mz-footer-dock-h')).toBe('58px');

		act(() => {
			renderer?.unmount();
		});

		expect(MockResizeObserver.instances[0].disconnected).toBe(true);
		expect(styleProps.has('--mz-footer-dock-h')).toBe(false);
	});
});
