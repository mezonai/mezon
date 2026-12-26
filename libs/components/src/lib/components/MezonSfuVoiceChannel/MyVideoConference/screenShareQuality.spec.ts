import { describe, expect, it, jest } from '@jest/globals';
import {
	SfuScreenShareAdaptation,
	applyScreenShareEncoding,
	extractScreenShareBandwidthKbps,
	getScreenShareConstraints,
	updateScreenShareQuality
} from './screenShareQuality';

const createMedia = () => {
	let constraints = getScreenShareConstraints('text');
	let parameters = {
		transactionId: 'negotiated-transaction',
		codecs: [{ mimeType: 'video/VP9' }],
		encodings: [{ rid: 'screen', active: true, maxFramerate: 5 }]
	};
	const track = {
		readyState: 'live',
		contentHint: 'detail',
		getConstraints: () => constraints,
		applyConstraints: jest.fn(async (next: MediaTrackConstraints) => {
			constraints = next;
		}),
		stop: jest.fn()
	};
	const sender = {
		getParameters: () => JSON.parse(JSON.stringify(parameters)),
		setParameters: jest.fn(async (next: typeof parameters) => {
			parameters = next;
		}),
		replaceTrack: jest.fn()
	};
	const changeMode = (mode: 'text' | 'video') =>
		updateScreenShareQuality(track as unknown as MediaStreamTrack, sender as unknown as RTCRtpSender, mode);
	return { track, sender, changeMode };
};

describe('screen share quality changes', () => {
	it('switches a live share to video and back without replacing or stopping its track', async () => {
		const { track, sender, changeMode } = createMedia();
		await changeMode('video');
		expect(track.getConstraints().frameRate).toEqual({ ideal: 30, max: 30 });
		expect(track.contentHint).toBe('motion');
		expect(sender.getParameters()).toMatchObject({
			transactionId: 'negotiated-transaction',
			codecs: [{ mimeType: 'video/VP9' }],
			degradationPreference: 'maintain-framerate',
			encodings: [{ rid: 'screen', active: true, maxFramerate: 30, maxBitrate: 5_000_000, scalabilityMode: 'L1T3' }]
		});
		await changeMode('text');
		expect(track.getConstraints().frameRate).toEqual({ ideal: 5, max: 5 });
		expect(track.contentHint).toBe('detail');
		expect(sender.getParameters()).toMatchObject({
			degradationPreference: 'maintain-resolution',
			encodings: [{ maxFramerate: 5, scalabilityMode: 'L1T1' }]
		});
		expect(track.stop).not.toHaveBeenCalled();
		expect(sender.replaceTrack).not.toHaveBeenCalled();
	});

	it('leaves the encoder and content hint unchanged if capture rejects the mode', async () => {
		const { track, sender, changeMode } = createMedia();
		track.applyConstraints.mockRejectedValueOnce(new Error('Capture rejected'));
		await expect(changeMode('video')).rejects.toThrow('Capture rejected');
		expect(sender.setParameters).not.toHaveBeenCalled();
		expect(track.contentHint).toBe('detail');
		expect(track.getConstraints().frameRate).toEqual({ ideal: 5, max: 5 });
	});

	it('restores the previous capture constraints when encoder reconfiguration fails', async () => {
		const { track, sender, changeMode } = createMedia();
		sender.setParameters.mockRejectedValueOnce(new Error('Encoder rejected'));
		await expect(changeMode('video')).rejects.toThrow('Encoder rejected');
		expect(track.getConstraints()).toEqual(getScreenShareConstraints('text'));
		expect(track.contentHint).toBe('detail');
		expect(track.stop).not.toHaveBeenCalled();
		await changeMode('video');
		expect(track.contentHint).toBe('motion');
	});

	it('does not try to restore capture when the user stops sharing during a mode change', async () => {
		const { track, sender, changeMode } = createMedia();
		sender.setParameters.mockImplementationOnce(async () => {
			track.readyState = 'ended';
			throw new Error('Share ended');
		});
		await expect(changeMode('video')).rejects.toThrow('Share ended');
		expect(track.applyConstraints).toHaveBeenCalledTimes(1);
		expect(track.stop).not.toHaveBeenCalled();
	});
});

describe('adaptive screen share encoding', () => {
	const createSender = () => {
		let parameters = {
			transactionId: 'negotiated-transaction',
			codecs: [{ mimeType: 'video/VP9' }],
			encodings: [{ rid: 'screen', active: true }]
		};
		return {
			getParameters: () => JSON.parse(JSON.stringify(parameters)),
			setParameters: jest.fn(async (next: typeof parameters) => {
				parameters = next;
			})
		};
	};

	const createStatsReport = (entries: Array<Record<string, unknown>>): RTCStatsReport => {
		const map = new Map(entries.map((entry, index) => [String(entry.id ?? `stat-${index}`), entry]));
		return map as unknown as RTCStatsReport;
	};

	it('applies low, mid, and high encoding profiles for text and video modes', async () => {
		const textSender = createSender();
		await applyScreenShareEncoding(textSender as unknown as RTCRtpSender, 'text', 'mid');
		expect(textSender.getParameters()).toMatchObject({
			degradationPreference: 'balanced',
			encodings: [{ maxFramerate: 5, scaleResolutionDownBy: 1, scalabilityMode: 'L1T1' }]
		});
		await applyScreenShareEncoding(textSender as unknown as RTCRtpSender, 'text', 'low');
		expect(textSender.getParameters()).toMatchObject({
			degradationPreference: 'balanced',
			encodings: [{ maxFramerate: 5, scaleResolutionDownBy: 1.5, scalabilityMode: 'L1T1' }]
		});

		const videoSender = createSender();
		await applyScreenShareEncoding(videoSender as unknown as RTCRtpSender, 'video', 'mid');
		expect(videoSender.getParameters()).toMatchObject({
			degradationPreference: 'maintain-framerate',
			encodings: [{ maxFramerate: 20, scaleResolutionDownBy: 1.25, scalabilityMode: 'L1T3' }]
		});
		await applyScreenShareEncoding(videoSender as unknown as RTCRtpSender, 'video', 'low');
		expect(videoSender.getParameters()).toMatchObject({
			degradationPreference: 'balanced',
			encodings: [{ maxFramerate: 15, scaleResolutionDownBy: 1.5, scalabilityMode: 'L1T3' }]
		});
	});

	it('applies hysteresis, 3s hold, uncommitted check, and reset cleanly', () => {
		const adapt = new SfuScreenShareAdaptation();
		expect(adapt.tier).toBe('high');

		expect(adapt.nextTier(null, 1000)).toBe('high');
		expect(adapt.nextTier(0, 1000)).toBe('high');

		expect(adapt.nextTier(900, 1000)).toBe('mid');
		expect(adapt.tier).toBe('high');
		adapt.commit('mid', 1000);

		expect(adapt.nextTier(400, 2500)).toBe('mid');
		expect(adapt.nextTier(400, 4000)).toBe('low');
		adapt.commit('low', 4000);

		expect(adapt.nextTier(679, 8000)).toBe('low');
		expect(adapt.nextTier(680, 8000)).toBe('mid');
		adapt.commit('mid', 8000);

		expect(adapt.nextTier(1399, 12000)).toBe('mid');
		expect(adapt.nextTier(1400, 12000)).toBe('high');
		adapt.commit('high', 12000);

		expect(adapt.nextTier(400, 15000)).toBe('low');
		adapt.commit('low', 15000);
		adapt.reset();
		expect(adapt.tier).toBe('high');
		expect(adapt.nextTier(900, 15100)).toBe('mid');
	});

	it('extracts screen share bandwidth from candidate pair and falls back cleanly', () => {
		const bweReport = createStatsReport([
			{ id: 't0', type: 'transport', selectedCandidatePairId: 'cp-selected' },
			{ id: 'cp-other', type: 'candidate-pair', state: 'succeeded', availableOutgoingBitrate: 5_000_000 },
			{ id: 'cp-selected', type: 'candidate-pair', state: 'succeeded', availableOutgoingBitrate: 1_000_000 },
			{ id: 'out-cam', type: 'outbound-rtp', kind: 'video', mid: '1', active: true, targetBitrate: 300_000, transportId: 't0' },
			{ id: 'out-scr', type: 'outbound-rtp', kind: 'video', mid: '2', active: true, targetBitrate: 450_000, transportId: 't0' }
		]);
		expect(extractScreenShareBandwidthKbps(bweReport, { subtractOtherVideo: false })).toBe(1000);
		expect(extractScreenShareBandwidthKbps(bweReport, { subtractOtherVideo: true })).toBe(700);

		const saturatedReport = createStatsReport([
			{ id: 't0', type: 'transport', selectedCandidatePairId: 'cp-selected' },
			{ id: 'cp-selected', type: 'candidate-pair', nominated: true, availableOutgoingBitrate: 250_000 },
			{ id: 'out-cam', type: 'outbound-rtp', kind: 'video', mid: '1', active: true, targetBitrate: 300_000, transportId: 't0' },
			{ id: 'out-scr', type: 'outbound-rtp', kind: 'video', mid: '2', active: true, targetBitrate: 100_000, transportId: 't0' }
		]);
		const saturatedKbps = extractScreenShareBandwidthKbps(saturatedReport, { subtractOtherVideo: true });
		expect(saturatedKbps).not.toBeNull();
		if (saturatedKbps !== null) {
			expect(saturatedKbps).toBeGreaterThan(0);
			expect(saturatedKbps).toBeLessThan(1);
		}

		const firefoxFallbackReport = createStatsReport([
			{ id: 'out-scr', type: 'outbound-rtp', kind: 'video', mid: '2', active: true, targetBitrate: 420_000 }
		]);
		expect(extractScreenShareBandwidthKbps(firefoxFallbackReport, { subtractOtherVideo: true })).toBe(420);
	});
});
