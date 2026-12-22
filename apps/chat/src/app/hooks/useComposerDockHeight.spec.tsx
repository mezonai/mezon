import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useEffect, type ReactElement } from 'react';
import { useComposerDockHeight } from './useComposerDockHeight';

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

	trigger(blockSize?: number) {
		this.callback(blockSize === undefined ? [] : [{ borderBoxSize: [{ blockSize }] }]);
	}
}

type MockScroller = {
	scrollHeight: number;
	scrollTop: number;
	clientHeight: number;
};

type MockMainCol = {
	style: {
		setProperty: (name: string, value: string) => void;
		removeProperty: (name: string) => void;
	};
	closest: (selector: string) => object | null;
	getBoundingClientRect: () => { width: number; right: number; height: number };
	querySelector: (selector: string) => MockScroller | null;
};

type MockComposerDock = {
	getBoundingClientRect: () => { height: number };
};

function ComposerDockProbe({ mainCol, composerDock }: { mainCol: MockMainCol; composerDock: MockComposerDock }) {
	const { setMainColRef, setComposerDockRef } = useComposerDockHeight();
	useEffect(() => {
		setMainColRef(mainCol as unknown as HTMLDivElement);
		setComposerDockRef(composerDock as unknown as HTMLDivElement);
	}, [mainCol, composerDock, setMainColRef, setComposerDockRef]);
	return null;
}

describe('useComposerDockHeight', () => {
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
		};
		ResizeObserver?: typeof MockResizeObserver;
		requestAnimationFrame?: (callback: () => void) => number;
		cancelAnimationFrame?: (id: number) => void;
	};

	let renderer: TestRenderer | undefined;
	let materialAttr: string | null;
	let rootProps: Map<string, string>;
	let mainColProps: Map<string, string>;
	let resizeListeners: Set<() => void>;
	let rafQueue: Map<number, () => void>;
	let nextRafId: number;
	let dockHeight: number;
	let mainColRect: { width: number; right: number; height: number };
	let scroller: MockScroller;
	let inChatIsland: boolean;

	const makeNodes = (): { mainCol: MockMainCol; composerDock: MockComposerDock } => ({
		mainCol: {
			style: {
				setProperty: (name, value) => {
					mainColProps.set(name, value);
				},
				removeProperty: (name) => {
					mainColProps.delete(name);
				}
			},
			closest: (selector) => (selector === '.mz-chat-island' && inChatIsland ? {} : null),
			getBoundingClientRect: () => ({ ...mainColRect }),
			querySelector: (selector) => (selector === '.messages-scroll' ? scroller : null)
		},
		composerDock: {
			getBoundingClientRect: () => ({ height: dockHeight })
		}
	});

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

	const flushRaf = () => {
		const callbacks = Array.from(rafQueue.values());
		rafQueue.clear();
		callbacks.forEach((cb) => cb());
	};

	beforeEach(() => {
		MockResizeObserver.instances = [];
		mockSurfaceListeners.clear();
		resizeListeners = new Set();
		rootProps = new Map();
		mainColProps = new Map();
		rafQueue = new Map();
		nextRafId = 1;
		materialAttr = null;
		dockHeight = 58;
		mainColRect = { width: 1056, right: 1430, height: 880 };
		scroller = { scrollHeight: 2000, scrollTop: 1200, clientHeight: 800 };
		inChatIsland = true;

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
						rootProps.set(name, value);
					},
					removeProperty: (name) => {
						rootProps.delete(name);
					}
				}
			}
		};
		globalObj.ResizeObserver = MockResizeObserver;
		globalObj.requestAnimationFrame = (callback) => {
			const id = nextRafId++;
			rafQueue.set(id, callback);
			return id;
		};
		globalObj.cancelAnimationFrame = (id) => {
			rafQueue.delete(id);
		};
	});

	afterEach(() => {
		act(() => {
			renderer?.unmount();
		});
		renderer = undefined;
		delete globalObj.window;
		delete globalObj.document;
		delete globalObj.ResizeObserver;
		delete globalObj.requestAnimationFrame;
		delete globalObj.cancelAnimationFrame;
	});

	it('creates zero ResizeObservers and sets no CSS vars in Standard mode', () => {
		const { mainCol, composerDock } = makeNodes();
		act(() => {
			renderer = create(<ComposerDockProbe mainCol={mainCol} composerDock={composerDock} />);
		});

		expect(MockResizeObserver.instances).toHaveLength(0);
		expect(mainColProps.has('--mz-composer-dock-h')).toBe(false);
		expect(rootProps.has('--mz-topbar-right-inset')).toBe(false);
	});

	it('tracks composer dock height, pins scroll near bottom, and syncs topbar right inset', () => {
		materialAttr = 'liquid-glass';
		const { mainCol, composerDock } = makeNodes();
		act(() => {
			renderer = create(<ComposerDockProbe mainCol={mainCol} composerDock={composerDock} />);
		});

		expect(MockResizeObserver.instances).toHaveLength(2);
		expect(mainColProps.get('--mz-composer-dock-h')).toBe('92px');
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('22px');

		const dockObserver = MockResizeObserver.instances.find((inst) => inst.observed.includes(composerDock));
		const mainColObserver = MockResizeObserver.instances.find((inst) => inst.observed.includes(mainCol));
		expect(dockObserver).toBeDefined();
		expect(mainColObserver).toBeDefined();

		scroller.clientHeight = 766;
		act(() => {
			dockObserver?.trigger(110);
			flushRaf();
		});
		expect(mainColProps.get('--mz-composer-dock-h')).toBe('126px');
		expect(scroller.scrollTop).toBe(1234);

		mainColRect = { width: 806, right: 1180, height: 880 };
		act(() => {
			mainColObserver?.trigger();
		});
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('272px');

		mainColRect = { width: 1006, right: 1380, height: 880 };
		act(() => {
			setViewportWidth(1640);
		});
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('272px');

		mainColRect = { width: 1256, right: 1630, height: 880 };
		act(() => {
			setViewportWidth(1640);
		});
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('22px');
	});

	it('isolates non-primary side chat panels and cleans up CSS vars on mode or viewport exit', () => {
		materialAttr = 'liquid-glass';
		inChatIsland = false;
		rootProps.set('--mz-topbar-right-inset', '542px');
		const sideNodes = makeNodes();
		let sideRenderer: TestRenderer | undefined;
		act(() => {
			sideRenderer = create(<ComposerDockProbe mainCol={sideNodes.mainCol} composerDock={sideNodes.composerDock} />);
		});

		expect(MockResizeObserver.instances).toHaveLength(1);
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('542px');

		act(() => {
			sideRenderer?.unmount();
		});
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('542px');

		inChatIsland = true;
		rootProps.delete('--mz-topbar-right-inset');
		mainColProps.clear();
		MockResizeObserver.instances = [];
		const primaryNodes = makeNodes();
		act(() => {
			renderer = create(<ComposerDockProbe mainCol={primaryNodes.mainCol} composerDock={primaryNodes.composerDock} />);
		});

		expect(mainColProps.get('--mz-composer-dock-h')).toBe('92px');
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('22px');

		act(() => {
			setMaterial(null);
		});
		expect(mainColProps.has('--mz-composer-dock-h')).toBe(false);
		expect(rootProps.has('--mz-topbar-right-inset')).toBe(false);
		expect(MockResizeObserver.instances.every((inst) => inst.disconnected)).toBe(true);

		act(() => {
			setMaterial('liquid-glass');
		});
		expect(rootProps.get('--mz-topbar-right-inset')).toBe('22px');

		act(() => {
			setViewportWidth(390);
		});
		expect(mainColProps.has('--mz-composer-dock-h')).toBe(false);
		expect(rootProps.has('--mz-topbar-right-inset')).toBe(false);
	});
});
