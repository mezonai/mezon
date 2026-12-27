export type ScreenShareMode = 'text' | 'video';
export type ScreenShareAdaptiveTier = 'low' | 'mid' | 'high';

type ScreenShareAdaptiveProfile = {
	degradationPreference: RTCDegradationPreference;
	maxFramerate: number;
	scaleResolutionDownBy: number;
};

const SCREEN_ADAPT_HOLD_MS = 10_000;
const SCREEN_ADAPT_REQUIRED_SAMPLES = 2;
const SCREEN_LOW_ENTER_KBPS = 550;
const SCREEN_LOW_EXIT_KBPS = 680;
const SCREEN_MID_ENTER_KBPS = 1100;
const SCREEN_HIGH_ENTER_KBPS = 1400;

export const SCREEN_SHARE_PROFILES = {
	text: { frameRate: 5, contentHint: 'detail', degradationPreference: 'maintain-resolution', scalabilityMode: 'L1T1' },
	video: { frameRate: 30, contentHint: 'motion', degradationPreference: 'maintain-framerate', scalabilityMode: 'L1T3' }
} as const;

export const isAdaptiveScreenShareMode = (mode: ScreenShareMode): boolean => mode === 'text';

export const SCREEN_SHARE_ADAPTIVE_TIERS: Record<ScreenShareMode, Record<ScreenShareAdaptiveTier, ScreenShareAdaptiveProfile>> = {
	text: {
		high: { degradationPreference: 'maintain-resolution', maxFramerate: 5, scaleResolutionDownBy: 1 },
		mid: { degradationPreference: 'balanced', maxFramerate: 5, scaleResolutionDownBy: 1 },
		low: { degradationPreference: 'balanced', maxFramerate: 5, scaleResolutionDownBy: 1.5 }
	},
	// Video mode relies on WebRTC's native maintain-framerate + L1T3 adaptation; changing sender parameters restarts the encoder at full size.
	video: {
		high: { degradationPreference: 'maintain-framerate', maxFramerate: 30, scaleResolutionDownBy: 1 },
		mid: { degradationPreference: 'maintain-framerate', maxFramerate: 30, scaleResolutionDownBy: 1 },
		low: { degradationPreference: 'maintain-framerate', maxFramerate: 30, scaleResolutionDownBy: 1 }
	}
};

export const mungeVideoSectionBitrate = (
	section: string,
	minKbps: number,
	startKbps: number,
	maxKbps: number,
	codecs: readonly string[] = ['VP8']
): string => {
	const normalizedCodecs = codecs.map((codec) => codec.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean);
	if (normalizedCodecs.length === 0) return section;
	const pts = new Set<string>();
	const rtpmapMatchRe = new RegExp(`^a=rtpmap:(\\d+) (?:${normalizedCodecs.join('|')})\\/`, 'gim');
	for (const m of section.matchAll(rtpmapMatchRe)) {
		pts.add(m[1]);
	}
	let out = section;
	for (const pt of pts) {
		const fmtpRe = new RegExp(`^a=fmtp:${pt} ([^\\r\\n]*)`, 'm');
		const extras = `x-google-min-bitrate=${minKbps};x-google-start-bitrate=${startKbps};x-google-max-bitrate=${maxKbps}`;
		if (fmtpRe.test(out)) {
			out = out.replace(fmtpRe, (_line, rest: string) => {
				const cleaned = rest.replace(/;?\s*x-google-(?:min|start|max)-bitrate=\d+/gi, '').replace(/^;|;$/g, '');
				return `a=fmtp:${pt} ${cleaned ? `${cleaned};` : ''}${extras}`;
			});
		} else {
			const rtpmapRe = new RegExp(`^(a=rtpmap:${pt} [^\\r\\n]*)`, 'm');
			out = out.replace(rtpmapRe, `$1\r\na=fmtp:${pt} ${extras}`);
		}
	}
	return out;
};

export const getScreenShareConstraints = (mode: ScreenShareMode): MediaTrackConstraints => ({
	width: { ideal: 1920 },
	height: { ideal: 1080 },
	frameRate: { ideal: SCREEN_SHARE_PROFILES[mode].frameRate, max: SCREEN_SHARE_PROFILES[mode].frameRate }
});

export const applyScreenShareEncoding = async (sender: RTCRtpSender, mode: ScreenShareMode, tier: ScreenShareAdaptiveTier = 'high') => {
	const adaptive = SCREEN_SHARE_ADAPTIVE_TIERS[mode][tier];
	const parameters = sender.getParameters();
	if (!parameters.encodings?.length) parameters.encodings = [{}];
	parameters.degradationPreference = adaptive.degradationPreference;
	const encoding = parameters.encodings[0] as RTCRtpEncodingParameters & { scalabilityMode?: string };
	encoding.scalabilityMode = SCREEN_SHARE_PROFILES[mode].scalabilityMode;
	encoding.maxFramerate = adaptive.maxFramerate;
	encoding.maxBitrate = 5_000_000;
	encoding.scaleResolutionDownBy = adaptive.scaleResolutionDownBy;
	encoding.priority = 'high';
	encoding.networkPriority = 'high';
	await sender.setParameters(parameters);
};

export const updateScreenShareQuality = async (
	track: MediaStreamTrack,
	sender: RTCRtpSender,
	mode: ScreenShareMode,
	tier: ScreenShareAdaptiveTier = 'high'
) => {
	const previousConstraints = track.getConstraints();
	const previousHint = track.contentHint;
	await track.applyConstraints(getScreenShareConstraints(mode));
	try {
		track.contentHint = SCREEN_SHARE_PROFILES[mode].contentHint;
		await applyScreenShareEncoding(sender, mode, tier);
	} catch (error) {
		track.contentHint = previousHint;
		if (track.readyState === 'live') await track.applyConstraints(previousConstraints);
		throw error;
	}
};

type ScreenStatReportEntry = {
	id?: string;
	type?: string;
	kind?: string;
	mediaType?: string;
	mid?: string;
	contentType?: string;
	active?: boolean;
	targetBitrate?: number;
	transportId?: string;
	codecId?: string;
	mimeType?: string;
	selectedCandidatePairId?: string;
	nominated?: boolean;
	state?: string;
	availableOutgoingBitrate?: number;
};

export const extractScreenShareBandwidthKbps = (
	report: RTCStatsReport,
	options: { screenMid?: string; subtractOtherVideo?: boolean } = {}
): number | null => {
	const screenMid = options.screenMid ?? '2';
	const subtractOtherVideo = options.subtractOtherVideo ?? false;
	const codecMimeById = new Map<string, string>();
	const transportPairById = new Map<string, string>();
	const selectedPairIds = new Set<string>();
	const candidatePairs: Array<{ id?: string; nominated?: boolean; state?: string; availableOutgoingBitrate: number }> = [];
	const videoOutbounds: Array<{
		isScreen: boolean;
		active?: boolean;
		transportId?: string;
		codecId?: string;
		targetBitrate?: number;
	}> = [];

	report.forEach((rawStat) => {
		const stat = rawStat as ScreenStatReportEntry;
		if (stat.type === 'codec' && typeof stat.id === 'string' && typeof stat.mimeType === 'string') {
			codecMimeById.set(stat.id, stat.mimeType.toLowerCase());
			return;
		}
		if (stat.type === 'transport' && typeof stat.selectedCandidatePairId === 'string') {
			selectedPairIds.add(stat.selectedCandidatePairId);
			if (typeof stat.id === 'string') transportPairById.set(stat.id, stat.selectedCandidatePairId);
			return;
		}
		if (stat.type === 'candidate-pair' && typeof stat.availableOutgoingBitrate === 'number' && Number.isFinite(stat.availableOutgoingBitrate)) {
			if (stat.availableOutgoingBitrate > 0) {
				candidatePairs.push({
					id: stat.id,
					nominated: stat.nominated,
					state: stat.state,
					availableOutgoingBitrate: stat.availableOutgoingBitrate
				});
			}
			return;
		}
		if (stat.type === 'outbound-rtp' && (stat.kind || stat.mediaType) === 'video') {
			videoOutbounds.push({
				isScreen: stat.mid === screenMid || stat.contentType === 'screenshare',
				active: stat.active,
				transportId: stat.transportId,
				codecId: stat.codecId,
				targetBitrate: stat.targetBitrate
			});
		}
	});

	let screenTransportId: string | undefined;
	let screenTargetBps: number | null = null;
	const otherVideoOutbounds: Array<{ transportId?: string; targetBitrate: number }> = [];

	for (const outbound of videoOutbounds) {
		if (outbound.codecId && codecMimeById.get(outbound.codecId) === 'video/rtx') continue;
		const targetBitrate = outbound.targetBitrate;
		const validTarget = typeof targetBitrate === 'number' && Number.isFinite(targetBitrate) && targetBitrate > 0;
		if (outbound.isScreen) {
			if (!screenTransportId && typeof outbound.transportId === 'string') screenTransportId = outbound.transportId;
			if (validTarget && (screenTargetBps === null || targetBitrate > screenTargetBps)) {
				screenTargetBps = targetBitrate;
			}
		} else if (outbound.active !== false && validTarget) {
			otherVideoOutbounds.push({ transportId: outbound.transportId, targetBitrate });
		}
	}

	const preferredPairId = screenTransportId ? transportPairById.get(screenTransportId) : undefined;
	let availableOutgoingBps: number | null = null;
	if (preferredPairId) {
		const matched = candidatePairs.find((pair) => pair.id === preferredPairId);
		if (matched) availableOutgoingBps = matched.availableOutgoingBitrate;
	}
	if (availableOutgoingBps === null && selectedPairIds.size > 0) {
		const matched = candidatePairs.find((pair) => typeof pair.id === 'string' && selectedPairIds.has(pair.id));
		if (matched) availableOutgoingBps = matched.availableOutgoingBitrate;
	}
	if (availableOutgoingBps === null) {
		const matched = candidatePairs.find((pair) => pair.nominated === true || pair.state === 'succeeded');
		if (matched) availableOutgoingBps = matched.availableOutgoingBitrate;
	}

	if (availableOutgoingBps !== null) {
		let otherVideoBps = 0;
		if (subtractOtherVideo) {
			for (const outbound of otherVideoOutbounds) {
				if (!screenTransportId || !outbound.transportId || outbound.transportId === screenTransportId) {
					otherVideoBps += outbound.targetBitrate;
				}
			}
		}
		const remainingBps = subtractOtherVideo ? Math.max(1, availableOutgoingBps - otherVideoBps) : availableOutgoingBps;
		return remainingBps / 1000;
	}

	return screenTargetBps !== null ? screenTargetBps / 1000 : null;
};

const TIER_RANK: Record<ScreenShareAdaptiveTier, number> = {
	low: 0,
	mid: 1,
	high: 2
};

const evaluateTier = (currentTier: ScreenShareAdaptiveTier, effectiveKbps: number): ScreenShareAdaptiveTier => {
	if (currentTier === 'low') {
		return effectiveKbps >= SCREEN_LOW_EXIT_KBPS ? 'mid' : 'low';
	}
	if (currentTier === 'high') {
		if (effectiveKbps < SCREEN_LOW_ENTER_KBPS) return 'low';
		if (effectiveKbps < SCREEN_MID_ENTER_KBPS) return 'mid';
		return 'high';
	}
	if (effectiveKbps < SCREEN_LOW_ENTER_KBPS) return 'low';
	if (effectiveKbps >= SCREEN_HIGH_ENTER_KBPS) return 'high';
	return 'mid';
};

export class SfuScreenShareAdaptation {
	private currentTier: ScreenShareAdaptiveTier = 'high';
	private lastChangedAtMs: number | null = null;
	private pendingDirection: 'down' | 'up' | null = null;
	private pendingTier: ScreenShareAdaptiveTier | null = null;
	private pendingSamples = 0;

	get tier(): ScreenShareAdaptiveTier {
		return this.currentTier;
	}

	nextTier(effectiveKbps: number | null, nowMs: number): ScreenShareAdaptiveTier {
		if (effectiveKbps === null || !Number.isFinite(effectiveKbps) || effectiveKbps <= 0) {
			this.clearPending();
			return this.currentTier;
		}
		const desired = evaluateTier(this.currentTier, effectiveKbps);
		if (desired === this.currentTier) {
			this.clearPending();
			return this.currentTier;
		}

		const direction: 'down' | 'up' = TIER_RANK[desired] < TIER_RANK[this.currentTier] ? 'down' : 'up';
		if (this.pendingDirection === direction && this.pendingTier !== null) {
			this.pendingSamples += 1;
			if (direction === 'down') {
				this.pendingTier = TIER_RANK[desired] > TIER_RANK[this.pendingTier] ? desired : this.pendingTier;
			} else {
				this.pendingTier = TIER_RANK[desired] < TIER_RANK[this.pendingTier] ? desired : this.pendingTier;
			}
		} else {
			this.pendingDirection = direction;
			this.pendingTier = desired;
			this.pendingSamples = 1;
		}

		const holdElapsed = this.lastChangedAtMs === null || nowMs - this.lastChangedAtMs >= SCREEN_ADAPT_HOLD_MS;
		if (this.pendingSamples >= SCREEN_ADAPT_REQUIRED_SAMPLES && holdElapsed) {
			return this.pendingTier;
		}
		return this.currentTier;
	}

	commit(tier: ScreenShareAdaptiveTier, nowMs: number): void {
		this.currentTier = tier;
		this.lastChangedAtMs = nowMs;
		this.clearPending();
	}

	reset(): void {
		this.currentTier = 'high';
		this.lastChangedAtMs = null;
		this.clearPending();
	}

	private clearPending(): void {
		this.pendingDirection = null;
		this.pendingTier = null;
		this.pendingSamples = 0;
	}
}
