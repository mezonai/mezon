import { describe, expect, it, jest } from '@jest/globals';
import {
	SfuScreenShareAdaptation,
	applyScreenShareEncoding,
	extractScreenShareBandwidthKbps,
	getScreenShareConstraints,
	isAdaptiveScreenShareMode,
	mungeVideoSectionBitrate,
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

	it('applies low, mid, and high encoding profiles for text mode and keeps native video settings across tiers', async () => {
		expect(isAdaptiveScreenShareMode('text')).toBe(true);
		expect(isAdaptiveScreenShareMode('video')).toBe(false);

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
		for (const tier of ['high', 'mid', 'low'] as const) {
			await applyScreenShareEncoding(videoSender as unknown as RTCRtpSender, 'video', tier);
			expect(videoSender.getParameters()).toMatchObject({
				degradationPreference: 'maintain-framerate',
				encodings: [{ maxFramerate: 30, scaleResolutionDownBy: 1, scalabilityMode: 'L1T3' }]
			});
		}
	});

	it('requires two consecutive qualifying samples, enforces 10s hold, avoids steady-link oscillation, and resets cleanly', () => {
		const adapt = new SfuScreenShareAdaptation();
		expect(adapt.tier).toBe('high');

		expect(adapt.nextTier(null, 1000)).toBe('high');
		expect(adapt.nextTier(0, 1000)).toBe('high');

		// Single sample does not flip the tier; steady 720 kbps link with isolated dip stays at mid.
		expect(adapt.nextTier(900, 1000)).toBe('high');
		expect(adapt.nextTier(900, 6000)).toBe('mid');
		expect(adapt.tier).toBe('high');
		adapt.commit('mid', 6000);

		expect(adapt.nextTier(400, 17_000)).toBe('mid');
		expect(adapt.nextTier(720, 22_000)).toBe('mid');
		expect(adapt.nextTier(400, 27_000)).toBe('mid');
		expect(adapt.nextTier(720, 32_000)).toBe('mid');

		// Two consecutive qualifying samples transition to low once hold has elapsed.
		expect(adapt.nextTier(400, 36_000)).toBe('mid');
		expect(adapt.nextTier(400, 41_000)).toBe('low');
		adapt.commit('low', 41_000);

		// Recovery from low -> mid requires both 2 consecutive samples and the 10s hold after commit.
		expect(adapt.nextTier(679, 45_000)).toBe('low');
		expect(adapt.nextTier(720, 46_000)).toBe('low');
		expect(adapt.nextTier(720, 50_000)).toBe('low');
		expect(adapt.nextTier(720, 52_000)).toBe('mid');
		adapt.commit('mid', 52_000);

		expect(adapt.nextTier(1399, 63_000)).toBe('mid');
		expect(adapt.nextTier(1400, 68_000)).toBe('mid');
		expect(adapt.nextTier(1400, 73_000)).toBe('high');
		adapt.commit('high', 73_000);

		// Conservative combination across [900 ('mid'), 400 ('low')] selects 'mid'; [400, 400] selects 'low'.
		expect(adapt.nextTier(900, 84_000)).toBe('high');
		expect(adapt.nextTier(400, 89_000)).toBe('mid');
		adapt.commit('mid', 89_000);

		expect(adapt.nextTier(400, 100_000)).toBe('mid');
		expect(adapt.nextTier(400, 105_000)).toBe('low');
		adapt.commit('low', 105_000);

		// Null or 0 sample clears any pending progression, and reset restores high.
		expect(adapt.nextTier(720, 116_000)).toBe('low');
		expect(adapt.nextTier(null, 117_000)).toBe('low');
		expect(adapt.nextTier(720, 121_000)).toBe('low');
		adapt.reset();
		expect(adapt.tier).toBe('high');
		expect(adapt.nextTier(900, 122_000)).toBe('high');
		expect(adapt.nextTier(900, 127_000)).toBe('mid');
	});

	it('munges VP9 screen SDP bitrate lines cleanly without breaking CRLF or missing fmtp', () => {
		const sdpWithFmtp = [
			'm=video 9 UDP/TLS/RTP/SAVPF 96 98',
			'a=mid:2',
			'a=rtpmap:96 VP8/90000',
			'a=fmtp:96 x-google-min-bitrate=400;x-google-start-bitrate=1000',
			'a=rtpmap:98 VP9/90000',
			'a=fmtp:98 profile-id=0',
			'a=rtcp-fb:98 nack'
		].join('\r\n');

		const mungedWithFmtp = mungeVideoSectionBitrate(sdpWithFmtp, 200, 800, 5000, ['VP9', 'VP8']);
		expect(mungedWithFmtp).toContain('a=fmtp:98 profile-id=0;x-google-min-bitrate=200;x-google-start-bitrate=800;x-google-max-bitrate=5000\r\n');
		expect(mungedWithFmtp).toContain('a=fmtp:96 x-google-min-bitrate=200;x-google-start-bitrate=800;x-google-max-bitrate=5000\r\n');
		expect(mungedWithFmtp).not.toMatch(/\r[^\n]/);

		const sdpWithoutFmtp = ['m=video 9 UDP/TLS/RTP/SAVPF 98', 'a=mid:2', 'a=rtpmap:98 VP9/90000', 'a=rtcp-fb:98 nack'].join('\r\n');
		const mungedWithoutFmtp = mungeVideoSectionBitrate(sdpWithoutFmtp, 200, 800, 5000, ['VP9']);
		expect(mungedWithoutFmtp).toContain(
			'a=rtpmap:98 VP9/90000\r\na=fmtp:98 x-google-min-bitrate=200;x-google-start-bitrate=800;x-google-max-bitrate=5000\r\na=rtcp-fb:98 nack'
		);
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
