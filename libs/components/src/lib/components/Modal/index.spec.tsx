import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import Modal from './index';

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (el: unknown) => unknown }) => { unmount: () => void };
}>('react-test-renderer');

type KeyEvent = {
	key: string;
	shiftKey?: boolean;
	target?: unknown;
	defaultPrevented?: boolean;
	propagationStopped?: boolean;
	immediatePropagationStopped?: boolean;
	preventDefault: () => void;
	stopPropagation: () => void;
	stopImmediatePropagation: () => void;
};

type KeyListener = (event: KeyEvent) => void;

type FakeButton = {
	focus: jest.Mock;
	hasAttribute: (name: string) => boolean;
	hidden: boolean;
	closest: (sel: string) => null;
};

type FakeContainer = {
	focus: jest.Mock;
	contains: (node: unknown) => boolean;
	querySelectorAll: () => FakeButton[];
	addEventListener: jest.Mock<(type: string, fn: KeyListener) => void>;
	removeEventListener: jest.Mock<(type: string, fn: KeyListener) => void>;
	listeners: KeyListener[];
};

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalGetComputedStyle = globalThis.getComputedStyle;

let docCaptureListeners: KeyListener[] = [];
let docBubbleListeners: KeyListener[] = [];
let mountedContainers: FakeContainer[] = [];
let fakeDoc: {
	activeElement: unknown;
	body: object;
	documentElement: object;
	addEventListener: jest.Mock<(type: string, fn: KeyListener, capture?: boolean) => void>;
	removeEventListener: jest.Mock<(type: string, fn: KeyListener, capture?: boolean) => void>;
};

function makeFakeFocusable(): FakeButton {
	const btn: FakeButton = {
		focus: jest.fn(() => {
			fakeDoc.activeElement = btn;
		}),
		hasAttribute: () => false,
		hidden: false,
		closest: () => null
	};
	return btn;
}

function makeFakeContainer(buttons: FakeButton[]): FakeContainer {
	const listeners: KeyListener[] = [];
	const container: FakeContainer = {
		focus: jest.fn(() => {
			fakeDoc.activeElement = container;
		}),
		contains: (node: unknown) => node === container || buttons.includes(node as FakeButton),
		querySelectorAll: () => buttons,
		addEventListener: jest.fn((type: string, fn: KeyListener) => {
			if (type === 'keydown') listeners.push(fn);
		}),
		removeEventListener: jest.fn((type: string, fn: KeyListener) => {
			if (type === 'keydown') {
				const idx = listeners.indexOf(fn);
				if (idx !== -1) listeners.splice(idx, 1);
			}
		}),
		listeners
	};
	mountedContainers.push(container);
	return container;
}

function dispatchKey(key: string, shiftKey = false, ancestorBubbleListeners: KeyListener[] = []) {
	const target = fakeDoc.activeElement ?? fakeDoc.body;
	const event: KeyEvent = {
		key,
		shiftKey,
		target,
		defaultPrevented: false,
		propagationStopped: false,
		immediatePropagationStopped: false,
		preventDefault: jest.fn(() => {
			event.defaultPrevented = true;
		}),
		stopPropagation: jest.fn(() => {
			event.propagationStopped = true;
		}),
		stopImmediatePropagation: jest.fn(() => {
			event.propagationStopped = true;
			event.immediatePropagationStopped = true;
		})
	};

	for (const fn of [...docCaptureListeners]) {
		fn(event);
		if (event.immediatePropagationStopped) return event;
	}
	if (event.propagationStopped) return event;

	const targetContainer = [...mountedContainers].reverse().find((c) => c.contains(target));
	if (targetContainer) {
		for (const fn of [...targetContainer.listeners]) {
			fn(event);
			if (event.immediatePropagationStopped) return event;
		}
		if (event.propagationStopped) return event;
	}

	for (const fn of ancestorBubbleListeners) {
		fn(event);
		if (event.immediatePropagationStopped) return event;
		if (event.propagationStopped) return event;
	}

	for (const fn of [...docBubbleListeners]) {
		fn(event);
		if (event.immediatePropagationStopped) return event;
	}
	return event;
}

beforeEach(() => {
	docCaptureListeners = [];
	docBubbleListeners = [];
	mountedContainers = [];
	const body = {};
	fakeDoc = {
		activeElement: body,
		body,
		documentElement: {},
		addEventListener: jest.fn((type: string, fn: KeyListener, capture?: boolean) => {
			if (type !== 'keydown') return;
			if (capture) {
				docCaptureListeners.push(fn);
			} else {
				docBubbleListeners.push(fn);
			}
		}),
		removeEventListener: jest.fn((type: string, fn: KeyListener, capture?: boolean) => {
			if (type !== 'keydown') return;
			if (capture) {
				docCaptureListeners = docCaptureListeners.filter((item) => item !== fn);
			} else {
				docBubbleListeners = docBubbleListeners.filter((item) => item !== fn);
			}
		})
	};
	Object.defineProperty(globalThis, 'document', {
		value: fakeDoc,
		configurable: true,
		writable: true
	});
	globalThis.getComputedStyle = (() => ({ display: 'block', visibility: 'visible' })) as unknown as typeof getComputedStyle;
});

afterEach(() => {
	if (originalDocumentDescriptor) {
		Object.defineProperty(globalThis, 'document', originalDocumentDescriptor);
	} else {
		delete (globalThis as { document?: unknown }).document;
	}
	globalThis.getComputedStyle = originalGetComputedStyle;
});

describe('Modal', () => {
	it('traps Tab and Shift+Tab inside focusable modal elements', () => {
		const first = makeFakeFocusable();
		const last = makeFakeFocusable();
		const container = makeFakeContainer([first, last]);
		const onClose = jest.fn();

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Modal onClose={onClose}>
					<div>content</div>
				</Modal>,
				{ createNodeMock: () => container }
			);
		});

		fakeDoc.activeElement = last;
		const forwardTab = dispatchKey('Tab', false);
		expect(forwardTab.preventDefault).toHaveBeenCalledTimes(1);
		expect(first.focus).toHaveBeenCalledTimes(1);
		expect(fakeDoc.activeElement).toBe(first);

		const backwardTab = dispatchKey('Tab', true);
		expect(backwardTab.preventDefault).toHaveBeenCalledTimes(1);
		expect(last.focus).toHaveBeenCalledTimes(1);
		expect(fakeDoc.activeElement).toBe(last);

		act(() => {
			renderer.unmount();
		});
	});

	it('closes on Escape even when focus moved to document.body', () => {
		const container = makeFakeContainer([makeFakeFocusable()]);
		const onClose = jest.fn();

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Modal onClose={onClose}>
					<div>content</div>
				</Modal>,
				{ createNodeMock: () => container }
			);
		});

		fakeDoc.activeElement = fakeDoc.body;
		const esc = dispatchKey('Escape');
		expect(esc.preventDefault).toHaveBeenCalledTimes(1);
		expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
		expect(onClose).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.unmount();
		});
	});

	it('closes only the topmost stacked Modal on Escape', () => {
		const c1 = makeFakeContainer([makeFakeFocusable()]);
		const c2 = makeFakeContainer([makeFakeFocusable()]);
		const containers = [c1, c2];
		const onCloseBottom = jest.fn();
		const onCloseTop = jest.fn();

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<>
					<Modal onClose={onCloseBottom}>
						<div>bottom</div>
					</Modal>
					<Modal onClose={onCloseTop}>
						<div>top</div>
					</Modal>
				</>,
				{ createNodeMock: () => containers.shift() }
			);
		});

		fakeDoc.activeElement = fakeDoc.body;
		dispatchKey('Escape');
		expect(onCloseTop).toHaveBeenCalledTimes(1);
		expect(onCloseBottom).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
	});

	it('does not propagate Escape to outer ancestor elements or pre-registered document listeners', () => {
		const outerDocumentListener = jest.fn();
		const outerAncestorListener = jest.fn();
		fakeDoc.addEventListener('keydown', outerDocumentListener);

		const innerButton = makeFakeFocusable();
		const container = makeFakeContainer([innerButton]);
		const onClose = jest.fn();

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Modal onClose={onClose}>
					<div>content</div>
				</Modal>,
				{ createNodeMock: () => container }
			);
		});

		fakeDoc.activeElement = innerButton;
		dispatchKey('Escape', false, [outerAncestorListener]);
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(outerAncestorListener).not.toHaveBeenCalled();
		expect(outerDocumentListener).not.toHaveBeenCalled();

		fakeDoc.activeElement = fakeDoc.body;
		dispatchKey('Escape', false, [outerAncestorListener]);
		expect(onClose).toHaveBeenCalledTimes(2);
		expect(outerAncestorListener).not.toHaveBeenCalled();
		expect(outerDocumentListener).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
		fakeDoc.removeEventListener('keydown', outerDocumentListener);
	});
});
