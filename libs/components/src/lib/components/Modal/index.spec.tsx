import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import Modal from './index';

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (el: unknown) => unknown }) => { unmount: () => void };
}>('react-test-renderer');

type KeyListener = (event: {
	key: string;
	shiftKey?: boolean;
	defaultPrevented?: boolean;
	preventDefault: () => void;
	stopPropagation: () => void;
}) => void;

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
};

const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalGetComputedStyle = globalThis.getComputedStyle;

let listeners: KeyListener[] = [];
let fakeDoc: {
	activeElement: unknown;
	body: object;
	documentElement: object;
	addEventListener: jest.Mock<(type: string, fn: KeyListener) => void>;
	removeEventListener: jest.Mock<(type: string, fn: KeyListener) => void>;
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
	const container: FakeContainer = {
		focus: jest.fn(() => {
			fakeDoc.activeElement = container;
		}),
		contains: (node: unknown) => node === container || buttons.includes(node as FakeButton),
		querySelectorAll: () => buttons
	};
	return container;
}

function dispatchKey(key: string, shiftKey = false) {
	const event = {
		key,
		shiftKey,
		defaultPrevented: false,
		preventDefault: jest.fn(() => {
			event.defaultPrevented = true;
		}),
		stopPropagation: jest.fn()
	};
	for (const fn of [...listeners]) {
		fn(event);
	}
	return event;
}

beforeEach(() => {
	listeners = [];
	const body = {};
	fakeDoc = {
		activeElement: body,
		body,
		documentElement: {},
		addEventListener: jest.fn((type: string, fn: KeyListener) => {
			if (type === 'keydown') listeners.push(fn);
		}),
		removeEventListener: jest.fn((type: string, fn: KeyListener) => {
			if (type === 'keydown') listeners = listeners.filter((item) => item !== fn);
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
});
