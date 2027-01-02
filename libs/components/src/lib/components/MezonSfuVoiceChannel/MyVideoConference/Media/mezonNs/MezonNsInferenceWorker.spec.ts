import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockLoadModel = jest.fn<() => Promise<void>>(async () => undefined);
const mockProcessFrame = jest.fn<(input: Float32Array, output: Float32Array) => Promise<void>>(async () => undefined);
const mockReset = jest.fn<() => void>();
const mockDispose = jest.fn<() => Promise<void>>(async () => undefined);
const mockEngineCtor = jest.fn<(options?: Record<string, unknown>) => void>();

jest.mock('onnxruntime-web', () => ({
	env: { wasm: {} }
}));

jest.mock('./mezon-onnx-engine', () => ({
	MezonNSEngine: jest.fn((options?: unknown) => {
		mockEngineCtor(options as Record<string, unknown> | undefined);
		return {
			loadModel: mockLoadModel,
			processFrame: mockProcessFrame,
			reset: mockReset,
			dispose: mockDispose
		};
	})
}));

type WorkerScope = {
	onmessage: ((event: MessageEvent<unknown>) => void) | null;
	postMessage: jest.Mock<(message: { type: string; error?: string }) => void>;
};

const flushMicrotasks = async (ticks = 10) => {
	for (let i = 0; i < ticks; i++) {
		await Promise.resolve();
	}
};

const createFakePort = () => ({
	onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
	postMessage: jest.fn(),
	close: jest.fn()
});

describe('MezonNsInferenceWorker', () => {
	const originalPostMessage = globalThis.postMessage;
	const originalOnMessage = (globalThis as unknown as { onmessage: unknown }).onmessage;
	let workerScope: WorkerScope;
	let nowValue = 0;

	beforeEach(async () => {
		jest.resetModules();
		mockLoadModel.mockReset().mockResolvedValue(undefined);
		mockProcessFrame.mockReset().mockResolvedValue(undefined);
		mockReset.mockReset();
		mockDispose.mockReset().mockResolvedValue(undefined);
		mockEngineCtor.mockReset();

		nowValue = 0;
		jest.spyOn(performance, 'now').mockImplementation(() => nowValue);

		const postMessage = jest.fn<(message: { type: string; error?: string }) => void>();
		workerScope = {
			onmessage: null,
			postMessage
		};
		Object.defineProperty(globalThis, 'postMessage', {
			value: postMessage,
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'onmessage', {
			value: null,
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
		Object.defineProperty(globalThis, 'postMessage', {
			value: originalPostMessage,
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'onmessage', {
			value: originalOnMessage,
			configurable: true,
			writable: true
		});
	});

	const loadWorker = async () => {
		const mod = await import('./MezonNsInferenceWorker');
		const g = globalThis as unknown as WorkerScope;
		workerScope.onmessage = g.onmessage;
		return mod;
	};

	describe('filterKeepsUp', () => {
		it('returns true and resets when 20 probe frames finish within 150 ms', async () => {
			const { filterKeepsUp, PROBE_FRAMES } = await loadWorker();
			let clock = 0;
			const processFrame = jest.fn(async () => {
				clock += 3;
			});
			const reset = jest.fn();

			const result = await filterKeepsUp({ processFrame, reset }, () => clock);

			expect(result).toBe(true);
			expect(processFrame).toHaveBeenCalledTimes(PROBE_FRAMES);
			expect(reset).toHaveBeenCalledTimes(1);
		});

		it('returns false early and resets once elapsed time exceeds 150 ms', async () => {
			const { filterKeepsUp } = await loadWorker();
			let clock = 0;
			const processFrame = jest.fn(async () => {
				clock += 11;
			});
			const reset = jest.fn();

			const result = await filterKeepsUp({ processFrame, reset }, () => clock);

			expect(result).toBe(false);
			expect(processFrame).toHaveBeenCalledTimes(14);
			expect(reset).toHaveBeenCalledTimes(1);
		});
	});

	it('initializes with attenuationLimitDb 15, runs warmup + probe, and posts ready when fast enough', async () => {
		const { PROBE_FRAMES } = await loadWorker();
		const port = createFakePort();
		mockProcessFrame.mockImplementation(async () => {
			nowValue += 3;
		});

		workerScope.onmessage?.({
			data: {
				type: 'init',
				model: new ArrayBuffer(8),
				wasm: new ArrayBuffer(8),
				port,
				wasmPaths: '/mezon-ns-cdn/',
				captureActive: true
			}
		} as MessageEvent);
		await flushMicrotasks(PROBE_FRAMES * 2 + 10);

		expect(mockEngineCtor).toHaveBeenCalledWith({
			suppressionIntensity: 1.0,
			enableNoiseGate: false,
			attenuationLimitDb: 15,
			modelInputTargetDbfs: -28
		});
		expect(mockProcessFrame).toHaveBeenCalledTimes(1 + PROBE_FRAMES);
		expect(mockReset).toHaveBeenCalledTimes(2);
		expect(mockDispose).not.toHaveBeenCalled();
		expect(workerScope.postMessage).toHaveBeenCalledWith({ type: 'ready' });
		expect(port.onmessage).toEqual(expect.any(Function));
	});

	it('posts failure without ready and disposes engine when probe exceeds budget', async () => {
		await loadWorker();
		const port = createFakePort();
		let calls = 0;
		mockProcessFrame.mockImplementation(async () => {
			calls++;
			if (calls > 1) nowValue += 11;
		});

		workerScope.onmessage?.({
			data: {
				type: 'init',
				model: new ArrayBuffer(8),
				wasm: new ArrayBuffer(8),
				port,
				wasmPaths: '/mezon-ns-cdn/',
				captureActive: true
			}
		} as MessageEvent);
		await flushMicrotasks(40);

		expect(mockDispose).toHaveBeenCalledTimes(1);
		expect(port.close).toHaveBeenCalledTimes(1);
		expect(port.onmessage).toBeNull();
		expect(workerScope.postMessage).not.toHaveBeenCalledWith({ type: 'ready' });
		expect(workerScope.postMessage).toHaveBeenCalledWith({
			type: 'failure',
			error: expect.stringContaining('too slow')
		});
	});

	it('posts backlog on first drop and failure after 4 drops within 2 seconds', async () => {
		const { OVERLOAD_WINDOW_DROPS } = await loadWorker();
		const port = createFakePort();

		workerScope.onmessage?.({
			data: {
				type: 'init',
				model: new ArrayBuffer(8),
				wasm: new ArrayBuffer(8),
				port,
				wasmPaths: '/mezon-ns-cdn/',
				captureActive: true
			}
		} as MessageEvent);
		await flushMicrotasks(60);
		expect(workerScope.postMessage).toHaveBeenCalledWith({ type: 'ready' });
		workerScope.postMessage.mockClear();

		mockProcessFrame.mockImplementation(() => new Promise<void>(() => undefined));

		for (let i = 0; i < 12; i++) {
			port.onmessage?.({
				data: { type: 'process_frame', requestId: 1, frame: new Float32Array(160) }
			} as MessageEvent);
		}
		expect(workerScope.postMessage).not.toHaveBeenCalled();

		nowValue = 100;
		for (let i = 0; i < OVERLOAD_WINDOW_DROPS; i++) {
			nowValue += 200;
			port.onmessage?.({
				data: { type: 'process_frame', requestId: 1, frame: new Float32Array(160) }
			} as MessageEvent);
		}

		expect(workerScope.postMessage.mock.calls).toEqual([
			[{ type: 'backlog' }],
			[{ type: 'failure', error: expect.stringContaining('overloaded') }]
		]);
		expect(port.close).toHaveBeenCalledTimes(1);
	});
});
