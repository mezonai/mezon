import * as ort from 'onnxruntime-web';

ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;

const SAMPLE_RATE = 16000;
const FFT_SIZE = 512;
const FREQ_BINS = 257;
const WIN_LENGTH = 400;
const HOP_LENGTH = 160;
const PAD_LEFT = WIN_LENGTH - HOP_LENGTH;

function numel(shape) {
	return shape.reduce((a, b) => a * b, 1);
}

/**
 * 512-point Complex/Real FFT & Periodic Hann Window (Ported from fast_fft.hpp)
 */
class FastRealFFT512 {
	constructor() {
		this.N = FFT_SIZE;
		this.bitRev = new Int32Array(this.N);
		for (let i = 0; i < this.N; i++) {
			let rev = 0;
			let temp = i;
			for (let bit = 0; bit < 9; bit++) {
				rev = (rev << 1) | (temp & 1);
				temp >>= 1;
			}
			this.bitRev[i] = rev;
		}

		this.twiddleRe = new Float32Array(this.N / 2);
		this.twiddleIm = new Float32Array(this.N / 2);
		for (let k = 0; k < this.N / 2; k++) {
			const angle = (-2.0 * Math.PI * k) / this.N;
			this.twiddleRe[k] = Math.cos(angle);
			this.twiddleIm[k] = Math.sin(angle);
		}

		this.window = new Float32Array(WIN_LENGTH);
		for (let i = 0; i < WIN_LENGTH; i++) {
			this.window[i] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / WIN_LENGTH));
		}

		this.re = new Float32Array(this.N);
		this.im = new Float32Array(this.N);
		this.tempRe = new Float32Array(this.N);
		this.tempIm = new Float32Array(this.N);
	}

	_runRadix2() {
		for (let len = 2; len <= this.N; len <<= 1) {
			const half = len >> 1;
			const step = this.N / len;
			for (let i = 0; i < this.N; i += len) {
				for (let j = 0; j < half; j++) {
					const k = j * step;
					const wr = this.twiddleRe[k];
					const wi = this.twiddleIm[k];
					const idxU = i + j;
					const idxV = idxU + half;
					const uRe = this.re[idxU];
					const uIm = this.im[idxU];
					const vr = this.re[idxV];
					const vi = this.im[idxV];
					const tRe = vr * wr - vi * wi;
					const tIm = vr * wi + vi * wr;
					this.re[idxU] = uRe + tRe;
					this.im[idxU] = uIm + tIm;
					this.re[idxV] = uRe - tRe;
					this.im[idxV] = uIm - tIm;
				}
			}
		}
	}

	forwardComplex(input512, outRe, outIm) {
		for (let i = 0; i < this.N; i++) {
			const rev = this.bitRev[i];
			this.re[rev] = input512[i];
			this.im[rev] = 0.0;
		}
		this._runRadix2();
		outRe.set(this.re.subarray(0, FREQ_BINS));
		outIm.set(this.im.subarray(0, FREQ_BINS));
	}

	inverseComplex(inRe, inIm, out512) {
		for (let k = 0; k < FREQ_BINS; k++) {
			this.re[k] = inRe[k];
			this.im[k] = -inIm[k];
		}
		for (let k = FREQ_BINS; k < this.N; k++) {
			this.re[k] = this.re[this.N - k];
			this.im[k] = -this.im[this.N - k];
		}
		for (let i = 0; i < this.N; i++) {
			const rev = this.bitRev[i];
			this.tempRe[rev] = this.re[i];
			this.tempIm[rev] = this.im[i];
		}
		this.re.set(this.tempRe);
		this.im.set(this.tempIm);
		this._runRadix2();

		const scale = 1.0 / this.N;
		for (let i = 0; i < this.N; i++) {
			out512[i] = this.re[i] * scale;
		}
	}
}

/**
 * Mezon-NS v2 Complex 24-Band Dual-Path Streaming Engine for Web
 */
export class MezonNSEngine {
	constructor(options = {}) {
		this.suppressionIntensity = options.suppressionIntensity ?? 1.0;
		this.enableNoiseGate = options.enableNoiseGate ?? false;
		this.attenuationLimitDb = options.attenuationLimitDb ?? 0.0;
		if (options.modelInputTargetDbfs !== undefined) {
			if (Number.isFinite(options.modelInputTargetDbfs) && options.modelInputTargetDbfs < 0) {
				this.enableLevelGuard = true;
				this.levelTargetDbfs = options.modelInputTargetDbfs;
			} else {
				this.enableLevelGuard = false;
				this.levelTargetDbfs = -28.0;
			}
		} else {
			this.enableLevelGuard = options.enableLevelGuard ?? true;
			this.levelTargetDbfs = -28.0;
		}
		this.levelReleaseDbPerS = 10.0;
		this.levelMaxGainDb = 24.0;

		this.noiseFloor = 0.0;
		this.vadState = 0.0;

		this.fft = new FastRealFFT512();
		this.modelBins = 256;
		this.lookaheadFrames = 1;
		this.delaySamples = PAD_LEFT + this.lookaheadFrames * HOP_LENGTH;

		this.wolaNormFactors = new Float32Array(HOP_LENGTH);
		const win = this.fft.window;
		let winSqSum = 0.0;
		for (let i = 0; i < WIN_LENGTH; i++) {
			winSqSum += win[i] * win[i];
		}
		this.fullScale = FFT_SIZE * winSqSum;

		for (let i = 0; i < HOP_LENGTH; i++) {
			let sumSq = 0.0;
			for (let k = 0; i + k * HOP_LENGTH < WIN_LENGTH; k++) {
				const w = win[i + k * HOP_LENGTH];
				sumSq += w * w;
			}
			this.wolaNormFactors[i] = sumSq > 1e-8 ? 1.0 / sumSq : 1.0;
		}

		this.specShape = [256, 2];
		this.pastShape = [2, 256, 2];
		this.hShape = [5, 24, 160];
		this.cShape = [5, 24, 160];

		this.session = null;
		this._allocBuffers();
		this.reset();
	}

	_allocBuffers() {
		this.cHist = new Float32Array(PAD_LEFT);
		this.rawFifo = new Float32Array(this.delaySamples + HOP_LENGTH);
		this.alignedFrame = new Float32Array(HOP_LENGTH);
		this.windowedFrame = new Float32Array(FFT_SIZE);
		this.fftRe = new Float32Array(FREQ_BINS);
		this.fftIm = new Float32Array(FREQ_BINS);
		this.delayedRe = new Float32Array(FREQ_BINS);
		this.delayedIm = new Float32Array(FREQ_BINS);
		this.deltaRe = new Float32Array(FREQ_BINS);
		this.deltaIm = new Float32Array(FREQ_BINS);
		this.synthFrame = new Float32Array(FFT_SIZE);
		this.olaDelta = new Float32Array(WIN_LENGTH);
		this.specInBuf = new Float32Array(numel(this.specShape));

		this.xFifoCap = this.lookaheadFrames + 1;
		this.xFifoRe = new Float32Array(this.xFifoCap * FREQ_BINS);
		this.xFifoIm = new Float32Array(this.xFifoCap * FREQ_BINS);
		this.levelsFifo = new Float32Array(this.xFifoCap);

		this.pastState = new Float32Array(numel(this.pastShape));
		this.hState = new Float32Array(numel(this.hShape));
		this.cState = new Float32Array(numel(this.cShape));
	}

	_readShape(metaByName, name, fallback) {
		const m = metaByName[name];
		const dims = m && (Array.isArray(m.shape) ? m.shape : Array.isArray(m.dims) ? m.dims : null);
		if (dims && dims.length > 0 && dims.every((d) => typeof d === 'number' && d > 0)) {
			return dims.slice();
		}
		return fallback;
	}

	/**
	 * Load the ONNX model from URL or buffer.
	 */
	async loadModel(modelUrlOrBuffer = 'https://cdn.komu.vn/ns/mezon_ns_v2_4_int8.onnx') {
		const sessionOptions = {
			executionProviders: ['wasm'],
			graphOptimizationLevel: 'all'
		};
		const session = await ort.InferenceSession.create(modelUrlOrBuffer, sessionOptions);

		try {
			for (const name of ['spec', 'past', 'h', 'c']) {
				if (!session.inputNames || !session.inputNames.includes(name)) {
					throw new Error(`Mezon-NS v2 model is missing required input "${name}"`);
				}
			}
			for (const name of ['out', 'past_out', 'h_out', 'c_out']) {
				if (!session.outputNames || !session.outputNames.includes(name)) {
					throw new Error(`Mezon-NS v2 model is missing required output "${name}"`);
				}
			}
		} catch (error) {
			await session.release();
			throw error;
		}

		await this.dispose();
		this.session = session;

		const metaByName = {};
		const rawMeta = this.session.inputMetadata;
		if (Array.isArray(rawMeta)) {
			for (const m of rawMeta) {
				if (m && m.name) metaByName[m.name] = m;
			}
		} else if (rawMeta && typeof rawMeta === 'object') {
			Object.assign(metaByName, rawMeta);
		}

		this.specShape = this._readShape(metaByName, 'spec', [256, 2]);
		this.pastShape = this._readShape(metaByName, 'past', [2, 256, 2]);
		this.hShape = this._readShape(metaByName, 'h', [5, 24, 160]);
		this.cShape = this._readShape(metaByName, 'c', [5, 24, 160]);
		this.modelBins = this.specShape[0];
		this.delaySamples = PAD_LEFT + this.lookaheadFrames * HOP_LENGTH;

		this._allocBuffers();
		this.reset();
	}

	async dispose() {
		await this.session?.release();
		this.session = null;
	}

	reset() {
		this.cHist.fill(0.0);
		this.rawFifo.fill(0.0);
		this.olaDelta.fill(0.0);
		this.pastState.fill(0.0);
		this.hState.fill(0.0);
		this.cState.fill(0.0);
		this.xFifoRe.fill(0.0);
		this.xFifoIm.fill(0.0);
		this.xFifoHead = 0;
		this.xFifoCount = 0;
		this.levelsFifo.fill(1.0);
		this.levelsHead = 0;
		this.levelsCount = this.lookaheadFrames;
		this.loudestDb = this.levelTargetDbfs;
		this.noiseFloor = 0.0;
		this.vadState = 0.0;
		this.framePos = 0;
	}

	_computeInputGain(re, im) {
		if (!this.enableLevelGuard) return 1.0;
		let power = 0.0;
		for (let k = 0; k < FREQ_BINS; k++) {
			power += re[k] * re[k] + im[k] * im[k];
		}
		const levelDb = 10.0 * Math.log10((2.0 * power) / this.fullScale + 1e-12);
		const fallen = this.loudestDb - (this.levelReleaseDbPerS * HOP_LENGTH) / SAMPLE_RATE;
		const floorDb = this.levelTargetDbfs - this.levelMaxGainDb;
		this.loudestDb = Math.max(levelDb, fallen, floorDb);
		const boostDb = Math.max(this.levelTargetDbfs - this.loudestDb, 0.0);
		return Math.pow(10.0, boostDb / 20.0);
	}

	/**
	 * Process a single 10ms frame (160 samples) of float audio [-1.0, 1.0].
	 * @param {Float32Array} inFrame - 160 samples input
	 * @param {Float32Array} outFrame - 160 samples output
	 */
	async processFrame(inFrame, outFrame) {
		const win = this.fft.window;

		this.rawFifo.copyWithin(0, HOP_LENGTH);
		this.rawFifo.set(inFrame, this.delaySamples);
		this.alignedFrame.set(this.rawFifo.subarray(0, HOP_LENGTH));

		this.windowedFrame.set(this.cHist, 0);
		this.windowedFrame.set(inFrame, PAD_LEFT);
		this.cHist.set(this.windowedFrame.subarray(HOP_LENGTH, WIN_LENGTH));
		for (let i = 0; i < WIN_LENGTH; i++) {
			this.windowedFrame[i] *= win[i];
		}
		this.windowedFrame.fill(0.0, WIN_LENGTH);

		this.fft.forwardComplex(this.windowedFrame, this.fftRe, this.fftIm);

		const writeSlot = (this.xFifoHead + this.xFifoCount) % this.xFifoCap;
		this.xFifoRe.set(this.fftRe, writeSlot * FREQ_BINS);
		this.xFifoIm.set(this.fftIm, writeSlot * FREQ_BINS);
		this.xFifoCount++;

		if (this.xFifoCount > this.lookaheadFrames) {
			const readOffset = this.xFifoHead * FREQ_BINS;
			this.delayedRe.set(this.xFifoRe.subarray(readOffset, readOffset + FREQ_BINS));
			this.delayedIm.set(this.xFifoIm.subarray(readOffset, readOffset + FREQ_BINS));
			this.xFifoHead = (this.xFifoHead + 1) % this.xFifoCap;
			this.xFifoCount--;
		} else {
			this.delayedRe.fill(0.0);
			this.delayedIm.fill(0.0);
		}

		if (!this.session) {
			for (let i = 0; i < HOP_LENGTH; i++) {
				outFrame[i] = Math.max(-1.0, Math.min(1.0, this.alignedFrame[i]));
			}
			this.framePos++;
			return;
		}

		const gainIn = this._computeInputGain(this.fftRe, this.fftIm);
		const lvWrite = (this.levelsHead + this.levelsCount) % this.xFifoCap;
		this.levelsFifo[lvWrite] = gainIn;
		this.levelsCount++;
		for (let k = 0; k < this.modelBins; k++) {
			this.specInBuf[2 * k] = this.fftRe[k] * gainIn;
			this.specInBuf[2 * k + 1] = this.fftIm[k] * gainIn;
		}

		const feeds = {
			spec: new ort.Tensor('float32', this.specInBuf, this.specShape),
			past: new ort.Tensor('float32', this.pastState, this.pastShape),
			h: new ort.Tensor('float32', this.hState, this.hShape),
			c: new ort.Tensor('float32', this.cState, this.cShape)
		};
		const results = await this.session.run(feeds);
		const outSpec = results.out.data;
		this.pastState.set(results.past_out.data);
		this.hState.set(results.h_out.data);
		this.cState.set(results.c_out.data);

		const gainOut = this.levelsFifo[this.levelsHead];
		this.levelsHead = (this.levelsHead + 1) % this.xFifoCap;
		this.levelsCount--;
		const invGainOut = 1.0 / Math.max(gainOut, 1e-8);

		for (let k = 0; k < this.modelBins; k++) {
			const outRe = outSpec[2 * k];
			const outIm = outSpec[2 * k + 1];
			if (!Number.isFinite(outRe) || !Number.isFinite(outIm)) {
				throw new Error('Mezon-NS produced a non-finite spectrum');
			}
			this.deltaRe[k] = outRe * invGainOut - this.delayedRe[k];
			this.deltaIm[k] = outIm * invGainOut - this.delayedIm[k];
		}
		for (let k = this.modelBins; k < FREQ_BINS; k++) {
			this.deltaRe[k] = 0.0;
			this.deltaIm[k] = 0.0;
		}

		if (this.framePos >= this.lookaheadFrames) {
			this.fft.inverseComplex(this.deltaRe, this.deltaIm, this.synthFrame);
			for (let i = 0; i < WIN_LENGTH; i++) {
				this.olaDelta[i] += this.synthFrame[i] * win[i];
			}

			const baseWet = this.attenuationLimitDb > 0.0 ? 1.0 - Math.pow(10.0, -this.attenuationLimitDb / 20.0) : 1.0;
			const intensity = this.suppressionIntensity > 0.0 ? this.suppressionIntensity : 1.0;
			const wet = Math.max(0.0, Math.min(1.0, baseWet * intensity));

			for (let i = 0; i < HOP_LENGTH; i++) {
				const s = this.alignedFrame[i] + wet * (this.olaDelta[i] * this.wolaNormFactors[i]);
				if (!Number.isFinite(s)) {
					throw new Error('Mezon-NS produced non-finite audio');
				}
				outFrame[i] = Math.max(-1.0, Math.min(1.0, s));
			}

			this.olaDelta.copyWithin(0, HOP_LENGTH);
			this.olaDelta.fill(0.0, WIN_LENGTH - HOP_LENGTH);
		} else {
			for (let i = 0; i < HOP_LENGTH; i++) {
				outFrame[i] = Math.max(-1.0, Math.min(1.0, this.alignedFrame[i]));
			}
		}

		this.framePos++;
	}

	/**
	 * Process a full AudioBuffer or Float32Array offline (for file previews)
	 */
	async processAudioBuffer(inputSamples) {
		const totalSamples = inputSamples.length;
		const flushHops = Math.ceil(PAD_LEFT / HOP_LENGTH) + this.lookaheadFrames;
		const padRem = (HOP_LENGTH - (totalSamples % HOP_LENGTH)) % HOP_LENGTH;
		const totalHops = (totalSamples + padRem) / HOP_LENGTH + flushHops;

		const fullOut = new Float32Array(totalHops * HOP_LENGTH);
		const inChunk = new Float32Array(HOP_LENGTH);
		const outChunk = new Float32Array(HOP_LENGTH);

		this.reset();
		for (let hIdx = 0; hIdx < totalHops; hIdx++) {
			inChunk.fill(0.0);
			const srcStart = hIdx * HOP_LENGTH;
			if (srcStart < totalSamples) {
				const len = Math.min(HOP_LENGTH, totalSamples - srcStart);
				inChunk.set(inputSamples.subarray(srcStart, srcStart + len));
			}
			await this.processFrame(inChunk, outChunk);
			fullOut.set(outChunk, hIdx * HOP_LENGTH);
		}

		return fullOut.subarray(this.delaySamples, this.delaySamples + totalSamples).slice();
	}
}
