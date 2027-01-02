import * as ort from 'onnxruntime-web';
import { MezonNSEngine } from './mezon-onnx-engine';

type InitMessage = {
	type: 'init';
	model: ArrayBuffer;
	wasm: ArrayBuffer;
	port: MessagePort;
	wasmPaths: string;
	captureActive: boolean;
};
type ControlMessage = InitMessage | { type: 'capture_active'; enabled: boolean } | { type: 'warmed_up' };
type FrameMessage = { type: 'process_frame'; requestId: number; frame: Float32Array };

const scope = globalThis as unknown as {
	onmessage: ((event: MessageEvent<ControlMessage>) => void) | null;
	postMessage: (message: { type: string; error?: string }) => void;
};

export const PROBE_FRAMES = 20;
export const PROBE_BUDGET_MS = 150;
export const OVERLOAD_WINDOW_MS = 2000;
export const OVERLOAD_WINDOW_DROPS = 4;

export const filterKeepsUp = async (
	targetEngine: Pick<MezonNSEngine, 'processFrame' | 'reset'>,
	now: () => number = () => performance.now()
): Promise<boolean> => {
	const probeInput = new Float32Array(160);
	const probeOutput = new Float32Array(160);
	const started = now();
	for (let i = 0; i < PROBE_FRAMES; i++) {
		await targetEngine.processFrame(probeInput, probeOutput);
		if (now() - started > PROBE_BUDGET_MS) {
			targetEngine.reset();
			return false;
		}
	}
	targetEngine.reset();
	return true;
};

let engine: MezonNSEngine | undefined;
let audioPort: MessagePort | undefined;
let captureActive = false;
let warmedUp = false;
let failed = false;
let queuedFrames = 0;
let warnedAboutBacklog = false;
let overloadWindowStart = 0;
let overloadWindowDrops = 0;
let processing = Promise.resolve();

const fail = (cause: unknown) => {
	if (failed) return;
	failed = true;
	audioPort?.close();
	scope.postMessage({ type: 'failure', error: cause instanceof Error ? cause.message : String(cause) });
};

const processFrame = ({ requestId, frame }: FrameMessage) => {
	if (failed || !engine) return;
	if (queuedFrames >= 12) {
		if (!warnedAboutBacklog) {
			warnedAboutBacklog = true;
			scope.postMessage({ type: 'backlog' });
		}
		const now = performance.now();
		if (overloadWindowDrops === 0 || now - overloadWindowStart >= OVERLOAD_WINDOW_MS) {
			overloadWindowStart = now;
			overloadWindowDrops = 0;
		}
		overloadWindowDrops++;
		if (overloadWindowDrops >= OVERLOAD_WINDOW_DROPS) {
			fail(new Error('Mezon-NS inference overloaded; falling back to native noise suppression'));
		}
		return;
	}
	queuedFrames++;
	processing = processing
		.then(async () => {
			if (failed || !engine || !audioPort) return;
			const output = new Float32Array(160);
			if (captureActive || !warmedUp) {
				for (let i = 0; i < frame.length; i++) frame[i] = Math.max(-32768, Math.min(32767, Math.round(frame[i] * 32768))) / 32768;
				await engine.processFrame(frame, output);
			}
			for (let i = 0; i < output.length; i++) {
				if (!Number.isFinite(output[i])) throw new Error('Mezon-NS produced non-finite audio');
			}
			audioPort.postMessage({ type: 'clean_frame', requestId, frame: output }, [output.buffer]);
		})
		.catch(fail)
		.finally(() => {
			queuedFrames--;
		});
};

scope.onmessage = ({ data }) => {
	if (!data) return;
	if (data.type === 'capture_active') {
		captureActive = data.enabled;
		return;
	}
	if (data.type === 'warmed_up') {
		warmedUp = true;
		return;
	}
	if (data.type !== 'init') return;
	failed = false;
	warmedUp = false;
	queuedFrames = 0;
	warnedAboutBacklog = false;
	overloadWindowStart = 0;
	overloadWindowDrops = 0;
	processing = Promise.resolve();
	engine = undefined;
	captureActive = data.captureActive;
	audioPort = data.port;
	void (async () => {
		ort.env.wasm.numThreads = 1;
		ort.env.wasm.simd = true;
		ort.env.wasm.wasmPaths = data.wasmPaths;
		ort.env.wasm.wasmBinary = data.wasm;
		const nextEngine = new MezonNSEngine({
			suppressionIntensity: 1.0,
			enableNoiseGate: false,
			attenuationLimitDb: 15,
			modelInputTargetDbfs: -28
		});
		await nextEngine.loadModel(new Uint8Array(data.model));
		await nextEngine.processFrame(new Float32Array(160), new Float32Array(160));
		nextEngine.reset();
		if (!(await filterKeepsUp(nextEngine))) {
			await nextEngine.dispose?.();
			throw new Error('Mezon-NS inference is too slow for real-time audio');
		}
		if (failed) {
			await nextEngine.dispose?.();
			return;
		}
		engine = nextEngine;
		audioPort.onmessage = ({ data: message }: MessageEvent<FrameMessage>) => {
			if (message?.type === 'process_frame') processFrame(message);
		};
		scope.postMessage({ type: 'ready' });
	})().catch(fail);
};
