import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Component, Suspense, type ReactElement, type ReactNode } from 'react';
import { lazyPage } from './lazyPage';

type TestRenderer = {
	toJSON: () => unknown;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
	state: { error: Error | null } = { error: null };

	static getDerivedStateFromError(error: Error) {
		return { error };
	}

	render() {
		if (this.state.error) {
			return <div>{`error:${this.state.error.message}`}</div>;
		}
		return this.props.children;
	}
}

describe('lazyPage', () => {
	const originalWindow = globalThis.window;
	const originalSessionStorage = globalThis.sessionStorage;
	let storage: Map<string, string>;
	let reloadMock: jest.Mock;

	beforeEach(() => {
		storage = new Map<string, string>();
		reloadMock = jest.fn();
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			writable: true,
			value: {
				location: {
					pathname: '/about',
					reload: reloadMock
				}
			}
		});
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			writable: true,
			value: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => {
					storage.set(key, value);
				},
				removeItem: (key: string) => {
					storage.delete(key);
				}
			}
		});
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			writable: true,
			value: originalWindow
		});
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			writable: true,
			value: originalSessionStorage
		});
		jest.restoreAllMocks();
	});

	it('clears the reload marker and renders when the chunk loads', async () => {
		storage.set('homepage:reloaded', '/about');
		const Page = lazyPage(async () => ({ default: () => <div>About loaded</div> }));

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<ErrorBoundary>
					<Suspense fallback={<div>Loading</div>}>
						<Page />
					</Suspense>
				</ErrorBoundary>
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(reloadMock).not.toHaveBeenCalled();
		expect(storage.has('homepage:reloaded')).toBe(false);
		expect(JSON.stringify(renderer.toJSON())).toContain('About loaded');
		renderer.unmount();
	});

	it('reloads once on the first chunk load failure and stays on fallback', async () => {
		const Page = lazyPage(async () => {
			throw new Error('Failed to fetch dynamically imported module');
		});

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<ErrorBoundary>
					<Suspense fallback={<div>Loading</div>}>
						<Page />
					</Suspense>
				</ErrorBoundary>
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(reloadMock).toHaveBeenCalledTimes(1);
		expect(storage.get('homepage:reloaded')).toBe('/about');
		expect(JSON.stringify(renderer.toJSON())).toContain('Loading');
		renderer.unmount();
	});

	it('stops reloading and throws when the same pathname fails a second time', async () => {
		storage.set('homepage:reloaded', '/about');
		const Page = lazyPage(async () => {
			throw new Error('Chunk permanently missing');
		});

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<ErrorBoundary>
					<Suspense fallback={<div>Loading</div>}>
						<Page />
					</Suspense>
				</ErrorBoundary>
			);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(reloadMock).not.toHaveBeenCalled();
		expect(JSON.stringify(renderer.toJSON())).toContain('error:Chunk permanently missing');
		renderer.unmount();
	});
});
