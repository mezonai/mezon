import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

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
});

describe('mezon-ns-processor overload tracking', () => {
	type ProcessorPort = {
		onmessage: ((event: { data: unknown }) => void) | null;
		postMessage: jest.Mock<(msg: unknown, transfer?: unknown[]) => void>;
		close: jest.Mock<() => void>;
	};

	const loadProcessor = () => {
		let ProcessorCtor:
			| (new (options?: unknown) => {
					port: ProcessorPort;
					process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
					inFlightFrames: number;
			  })
			| undefined;
		let fakeTimeSec = 0;
		const processorPath = path.resolve(process.cwd(), 'apps/chat/src/assets/mezon-ns/mezon-ns-processor.js');
		const source = fs.readFileSync(processorPath, 'utf8');
		class BaseAudioWorkletProcessor {
			port: ProcessorPort = {
				onmessage: null,
				postMessage: jest.fn(),
				close: jest.fn()
			};
		}
		const context = vm.createContext({
			AudioWorkletProcessor: BaseAudioWorkletProcessor,
			Float32Array,
			Math,
			registerProcessor: (_name: string, ctor: NonNullable<typeof ProcessorCtor>) => {
				ProcessorCtor = ctor;
			}
		});
		Object.defineProperty(context, 'currentTime', {
			get: () => fakeTimeSec,
			configurable: true
		});
		vm.runInContext(source, context, { filename: processorPath });
		if (!ProcessorCtor) {
			throw new Error('mezon-ns-processor did not register a processor');
		}
		const instance = new ProcessorCtor({ processorOptions: { denoisingEnabled: true } });
		const inferencePort: ProcessorPort = {
			onmessage: null,
			postMessage: jest.fn(),
			close: jest.fn()
		};
		instance.port.onmessage?.({ data: { type: 'bind_inference_port', port: inferencePort } });
		const pushFrame = () => {
			const input = [new Float32Array(160)];
			const output = [new Float32Array(160)];
			instance.process([input], [output]);
		};
		const returnCleanFrame = (requestId = 0) => {
			inferencePort.onmessage?.({ data: { type: 'clean_frame', requestId, frame: new Float32Array(160) } });
		};
		return {
			instance,
			inferencePort,
			pushFrame,
			returnCleanFrame,
			advanceTime: (sec: number) => {
				fakeTimeSec += sec;
			}
		};
	};

	it('posts backlog at frame 13 and overload after 4 drops within 2 s while capping in-flight frames', () => {
		const { instance, inferencePort, pushFrame, advanceTime } = loadProcessor();

		for (let i = 0; i < 12; i++) {
			pushFrame();
			advanceTime(0.01);
		}
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(12);
		expect(instance.inFlightFrames).toBe(12);
		expect(instance.port.postMessage).not.toHaveBeenCalled();

		// Next 4 frames exceed MAX_IN_FLIGHT_FRAMES (12) within 2 s
		for (let i = 0; i < 4; i++) {
			pushFrame();
			advanceTime(0.2);
		}
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(12);
		expect(instance.port.postMessage.mock.calls).toEqual([
			[{ type: 'backlog', requestId: 0 }],
			[
				{
					type: 'overload',
					requestId: 0,
					error: expect.stringContaining('overloaded')
				}
			]
		]);

		// Further frames do not re-emit overload or send to worker
		pushFrame();
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(12);
		expect(instance.port.postMessage).toHaveBeenCalledTimes(2);
	});

	it('allows 12 warmup frames and resets in-flight count as clean_frame replies arrive', () => {
		const { instance, inferencePort, pushFrame, returnCleanFrame } = loadProcessor();

		for (let i = 0; i < 12; i++) {
			pushFrame();
		}
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(12);
		expect(instance.inFlightFrames).toBe(12);

		// All 6 startup discarded frames + 6 prefill frames decrement inFlightFrames
		for (let i = 0; i < 12; i++) {
			returnCleanFrame(0);
		}
		expect(instance.inFlightFrames).toBe(0);

		for (let i = 0; i < 12; i++) {
			pushFrame();
		}
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(24);
		expect(instance.port.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'backlog' }));
		expect(instance.port.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'overload' }));
	});

	it('resets drop counter after the 2 s window expires', () => {
		const { instance, inferencePort, pushFrame, advanceTime } = loadProcessor();

		for (let i = 0; i < 12; i++) {
			pushFrame();
		}
		// 3 drops at t=0.0, 0.2, 0.4
		for (let i = 0; i < 3; i++) {
			pushFrame();
			advanceTime(0.2);
		}
		// Wait past the 2 s window so the next 3 drops start a fresh window
		advanceTime(2.0);
		for (let i = 0; i < 3; i++) {
			pushFrame();
			advanceTime(0.2);
		}
		expect(inferencePort.postMessage).toHaveBeenCalledTimes(12);
		expect(instance.port.postMessage.mock.calls).toEqual([[{ type: 'backlog', requestId: 0 }]]);
	});
});
