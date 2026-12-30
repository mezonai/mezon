import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { createElement } from 'react';
import { ReactionCallHandler } from './ReactionCallHandler';
import { soundReactionsService } from './soundReactionsService';

type RenderResult = {
	root: {
		findAllByType: (type: string) => Array<{ props: Record<string, unknown> }>;
	};
	unmount: () => void;
};
const { act, create } = jest.requireActual<{ act: (fn: () => void) => void; create: (el: ReactElement) => RenderResult }>('react-test-renderer');
const socketStub: { onvoicereactionmessage: (msg: { channel_id: string; sender_id: string; emojis: string[] }) => void } = {
	onvoicereactionmessage: () => undefined
};
let mockMembersById: Record<
	string,
	{ clan_nick?: string; clan_avatar?: string; user?: { display_name?: string; username?: string; avatar_url?: string } } | undefined
> = {
	u1: { clan_nick: 'Alice' }
};
const mockStoreDispatch = jest.fn(async () => undefined);
const mockGetStoreAsync = jest.fn(async () => ({ getState: () => ({}), dispatch: mockStoreDispatch }));
const allCallEffectsOn = { showRaisedHands: true, raiseHandSound: true, showEmojiReactions: true, reactionSound: true };
let mockCallEffects = { ...allCallEffectsOn };
let mockVoiceInfo = { channelId: 'c1', clanId: 'clan-1' };
let mockCurrentClanId = 'clan-1';
const mockSelectMemberByIdAndClanId = jest.fn((_state: unknown, _clanId: string, uid: string) => mockMembersById[uid] ?? null);

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}), dispatch: mockStoreDispatch }),
		getStoreAsync: () => mockGetStoreAsync(),
		selectClanMemberPointEntities: () => ({ u1: { user: { id: 'u1' } } }),
		selectCurrentClanId: () => mockCurrentClanId,
		selectMemberByIdAndClanId: (state: unknown, clanId: string, uid: string) => mockSelectMemberByIdAndClanId(state, clanId, uid),
		selectMemberClanByUserId: (_state: unknown, uid: string) => mockMembersById[uid] ?? null,
		selectVoiceCallEffects: () => mockCallEffects,
		selectVoiceInfo: () => mockVoiceInfo,
		usersClanActions: {
			fetchClanUserById: (payload: unknown) => ({ type: 'usersClan/fetchClanUserById', payload })
		}
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ useMezon: () => ({ clientRef: { current: socketStub } }) }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {}, MzIcons24: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		getSrcEmoji: (id: string) => `https://cdn.mezon.ai/emojis/${id}.webp`,
		isMezonMediaUrl: jest.requireActual<{ isMezonMediaUrl: (u?: string) => boolean }>('../../../../../../../utils/src/lib/utils/urlSanitization')
			.isMezonMediaUrl,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);
jest.mock('../../../ProfileBadges', () => ({
	ProNameBadge: (props: Record<string, unknown>) => createElement('name-badge', props),
	UserAvatarFrame: ({ userId, children }: { userId?: string; children: ReactNode }) => createElement('avatar-frame', { userId }, children)
}));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../../LiveComments', () => ({
	isStreamCommentToken: jest.requireActual<{ isStreamCommentToken: (t?: string) => boolean }>('../../../LiveComments/liveCommentSender')
		.isStreamCommentToken,
	subscribeVoiceReaction: jest.requireActual<{ subscribeVoiceReaction: unknown }>('../../../LiveComments/voiceReactionFanout')
		.subscribeVoiceReaction
}));

describe('ReactionCallHandler sound URL validation', () => {
	const origAudio = global.Audio;
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;
	let audioSpy: jest.Mock;

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		audioSpy = jest.fn(() => ({ volume: 1, play: jest.fn(async () => undefined), pause: jest.fn(), currentTime: 0, onended: null }));
		global.Audio = audioSpy as unknown as typeof Audio;
		global.requestAnimationFrame = jest.fn(() => 1);
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		global.Audio = origAudio;
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
	});

	it('plays allowed Mezon CDN sound URLs and blocks external or non-https URLs', () => {
		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler />);
		});
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
		});
		expect(audioSpy).toHaveBeenCalledTimes(1);
		expect(audioSpy).toHaveBeenCalledWith('https://cdn.mezon.ai/sounds/1.mp3');
		audioSpy.mockClear();
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://evil.example/x.mp3'] });
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:http://cdn.mezon.ai/x.mp3'] });
		});
		expect(audioSpy).not.toHaveBeenCalled();
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		act(() => {
			rendered.unmount();
		});
	});
});

describe('ReactionCallHandler channelId override', () => {
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
		jest.useRealTimers();
	});

	it('reacts to the passed channelId prop and ignores the voice channel', async () => {
		jest.useFakeTimers();
		let rafCallback: FrameRequestCallback | undefined;
		global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
			rafCallback = cb;
			return 1;
		}) as unknown as typeof requestAnimationFrame;

		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['emoji-voice'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		expect(rendered.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['emoji-stream'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});
		expect(mockGetStoreAsync).toHaveBeenCalledTimes(1);
		const images = rendered.root.findAllByType('img');
		expect(images).toHaveLength(1);
		expect(images[0].props.src).toBe('https://cdn.mezon.ai/emojis/emoji-stream.webp');

		act(() => {
			jest.clearAllTimers();
			rendered.unmount();
		});
	});
});

describe('ReactionCallHandler emojiOnly mode', () => {
	const origAudio = global.Audio;
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;
	let audioSpy: jest.Mock;
	let audioInstance: { volume: number; play: jest.Mock; pause: jest.Mock; currentTime: number; onended: null };

	beforeEach(() => {
		mockGetStoreAsync.mockClear();
		soundReactionsService.clearAllSound();
		audioInstance = { volume: 1, play: jest.fn(async () => undefined), pause: jest.fn(), currentTime: 0, onended: null };
		audioSpy = jest.fn(() => audioInstance);
		global.Audio = audioSpy as unknown as typeof Audio;
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		soundReactionsService.clearAllSound();
		global.Audio = origAudio;
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
		jest.useRealTimers();
	});

	it('does not pause voice audio or clear soundReactionsService when an emojiOnly handler unmounts', () => {
		global.requestAnimationFrame = jest.fn(() => 1);
		let voiceRendered!: RenderResult;
		let streamRendered!: RenderResult;
		act(() => {
			voiceRendered = create(<ReactionCallHandler />);
			streamRendered = create(<ReactionCallHandler channelId="stream-1" emojiOnly />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
		});

		expect(audioSpy).toHaveBeenCalledTimes(1);
		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(true);

		act(() => {
			streamRendered.unmount();
		});

		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(true);
		expect(audioInstance.pause).not.toHaveBeenCalled();

		act(() => {
			voiceRendered.unmount();
		});

		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(false);
		expect(audioInstance.pause).toHaveBeenCalledTimes(1);
	});

	it('ignores non-emoji tokens and renders no audio element in emojiOnly mode while still displaying emojis', async () => {
		jest.useFakeTimers();
		let rafCallback: FrameRequestCallback | undefined;
		global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
			rafCallback = cb;
			return 1;
		}) as unknown as typeof requestAnimationFrame;

		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" emojiOnly />);
		});

		expect(rendered.root.findAllByType('audio')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['sound:https://cdn.mezon.ai/sounds/1.mp3'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['raising-up:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['raising-down:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['rec-on:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['rec-off:u1'] });
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['comment:hello'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});

		expect(audioSpy).not.toHaveBeenCalled();
		expect(soundReactionsService.getCurrentValue().size).toBe(0);
		expect(mockGetStoreAsync).not.toHaveBeenCalled();
		expect(rendered.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u1', emojis: ['emoji-stream'] });
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});

		const images = rendered.root.findAllByType('img');
		expect(images).toHaveLength(1);
		expect(images[0].props.src).toBe('https://cdn.mezon.ai/emojis/emoji-stream.webp');

		act(() => {
			jest.clearAllTimers();
			rendered.unmount();
		});
	});
});

describe('ReactionCallHandler call effect settings', () => {
	const origAudio = global.Audio;
	const origRaf = global.requestAnimationFrame;
	const origCancelRaf = global.cancelAnimationFrame;
	let audioSpy: jest.Mock;
	let audioInstance: { volume: number; play: jest.Mock; pause: jest.Mock; currentTime: number; onended: null };
	let rafCallback: FrameRequestCallback | undefined;
	const globalWithWindow = globalThis as { window?: unknown };
	const origWindow = globalWithWindow.window;

	const send = (emojis: string[]) => {
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u1', emojis });
		});
	};
	const flush = async () => {
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			rafCallback?.(0);
		});
	};
	const rerenderWith = (rendered: RenderResult & { update: (el: ReactElement) => void }, effects: typeof mockCallEffects, sinkId: string) => {
		mockCallEffects = effects;
		act(() => {
			rendered.update(<ReactionCallHandler sinkId={sinkId} />);
		});
	};
	const raisedHandNames = (rendered: RenderResult) =>
		(rendered.root as unknown as { findAll: (p: (n: { type: unknown; props: Record<string, unknown> }) => boolean) => unknown[] }).findAll(
			(node) => node.type === 'div' && node.props.children === 'Alice'
		);

	beforeEach(() => {
		jest.useFakeTimers();
		globalWithWindow.window = globalThis;
		mockMembersById = { u1: { clan_nick: 'Alice' } };
		mockVoiceInfo = { channelId: 'c1', clanId: 'clan-1' };
		mockCurrentClanId = 'clan-1';
		mockSelectMemberByIdAndClanId.mockClear();
		mockStoreDispatch.mockClear();
		mockGetStoreAsync.mockClear();
		soundReactionsService.clearAllSound();
		mockCallEffects = { ...allCallEffectsOn };
		audioInstance = { volume: 1, play: jest.fn(async () => undefined), pause: jest.fn(), currentTime: 0, onended: null };
		audioSpy = jest.fn(() => audioInstance);
		global.Audio = audioSpy as unknown as typeof Audio;
		global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
			rafCallback = cb;
			return 1;
		}) as unknown as typeof requestAnimationFrame;
		global.cancelAnimationFrame = jest.fn();
	});

	afterEach(() => {
		soundReactionsService.clearAllSound();
		mockCallEffects = { ...allCallEffectsOn };
		global.Audio = origAudio;
		global.requestAnimationFrame = origRaf;
		global.cancelAnimationFrame = origCancelRaf;
		jest.clearAllTimers();
		jest.useRealTimers();
		globalWithWindow.window = origWindow;
	});

	it('ignores emoji reactions, sound reactions and raised hands that the user turned off', async () => {
		mockCallEffects = { showRaisedHands: false, raiseHandSound: false, showEmojiReactions: false, reactionSound: false };
		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler />);
		});

		send(['emoji-voice']);
		send(['sound:https://cdn.mezon.ai/sounds/1.mp3']);
		send(['raising-up:u1']);
		await flush();

		expect(rendered.root.findAllByType('img')).toHaveLength(0);
		expect(audioSpy).not.toHaveBeenCalled();
		expect(soundReactionsService.getCurrentValue().size).toBe(0);
		expect(raisedHandNames(rendered)).toHaveLength(0);

		act(() => {
			rendered.unmount();
		});
	});

	it('keeps tracking raised hands while hidden so no stale hand shows when turned back on', () => {
		let rendered!: RenderResult & { update: (el: ReactElement) => void };
		mockCallEffects = { ...allCallEffectsOn, showRaisedHands: false };
		act(() => {
			rendered = create(<ReactionCallHandler />) as typeof rendered;
		});

		send(['raising-up:u1']);
		expect(raisedHandNames(rendered)).toHaveLength(0);
		rerenderWith(rendered, { ...allCallEffectsOn }, 'a');
		expect(raisedHandNames(rendered)).toHaveLength(1);

		rerenderWith(rendered, { ...allCallEffectsOn, showRaisedHands: false }, 'b');
		send(['raising-down:u1']);
		rerenderWith(rendered, { ...allCallEffectsOn }, 'c');
		expect(raisedHandNames(rendered)).toHaveLength(0);

		act(() => {
			rendered.unmount();
		});
	});

	it('shows the badge and the avatar frame of the person who raised a hand, readable on the white card', () => {
		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler />);
		});

		send(['raising-up:u1']);

		expect(rendered.root.findAllByType('name-badge').map((node) => node.props)).toEqual([{ userId: 'u1', className: 'ml-1', onDark: true }]);
		expect(rendered.root.findAllByType('avatar-frame').map((node) => node.props.userId)).toEqual(['u1']);
		act(() => {
			rendered.unmount();
		});
	});

	it('clears floating emojis and stops reaction sounds when they are turned off mid-call', async () => {
		let rendered!: RenderResult & { update: (el: ReactElement) => void };
		act(() => {
			rendered = create(<ReactionCallHandler />) as typeof rendered;
		});

		send(['emoji-voice']);
		await flush();
		send(['sound:https://cdn.mezon.ai/sounds/1.mp3']);
		expect(rendered.root.findAllByType('img')).toHaveLength(1);
		expect(soundReactionsService.getCurrentValue().has('u1')).toBe(true);

		rerenderWith(rendered, { ...allCallEffectsOn, showEmojiReactions: false, reactionSound: false }, 'a');

		expect(rendered.root.findAllByType('img')).toHaveLength(0);
		expect(audioInstance.pause).toHaveBeenCalled();
		expect(soundReactionsService.getCurrentValue().size).toBe(0);

		act(() => {
			rendered.unmount();
		});
	});

	it('fetches missing sender via fetchClanUserById and does not drop raising-up or emoji when sender remains absent', async () => {
		mockMembersById = {};
		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'c1', sender_id: 'u-missing', emojis: ['raising-up:u-missing'] });
		});
		await flush();

		expect(mockStoreDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'clan-1', userId: 'u-missing' }
		});
		const raisedPlaceholders = (
			rendered.root as unknown as { findAll: (p: (n: { type: unknown; props: Record<string, unknown> }) => boolean) => unknown[] }
		).findAll((node) => node.type === 'div' && node.props.children === '');
		expect(raisedPlaceholders.length).toBeGreaterThanOrEqual(1);

		mockStoreDispatch.mockClear();
		send(['emoji-missing']);
		await flush();
		expect(mockStoreDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'clan-1', userId: 'u1' }
		});
		expect(rendered.root.findAllByType('img')).toHaveLength(1);

		act(() => {
			rendered.unmount();
		});
	});

	it('uses explicit stream clanId rather than voiceInfo clanId when watching a stream in another clan', async () => {
		mockMembersById = {};
		mockVoiceInfo = { channelId: 'voice-chan', clanId: 'voice-clan' };
		mockCurrentClanId = 'current-clan';

		let rendered!: RenderResult;
		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" clanId="stream-clan" emojiOnly />);
		});

		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u-streamer', emojis: ['emoji-stream'] });
		});
		await flush();

		expect(mockSelectMemberByIdAndClanId).toHaveBeenCalledWith(expect.anything(), 'stream-clan', 'u-streamer');
		expect(mockStoreDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'stream-clan', userId: 'u-streamer' }
		});

		mockSelectMemberByIdAndClanId.mockClear();
		mockStoreDispatch.mockClear();
		act(() => {
			rendered.unmount();
		});

		act(() => {
			rendered = create(<ReactionCallHandler channelId="stream-1" emojiOnly />);
		});
		act(() => {
			socketStub.onvoicereactionmessage({ channel_id: 'stream-1', sender_id: 'u-streamer-2', emojis: ['emoji-stream'] });
		});
		await flush();

		expect(mockStoreDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'current-clan', userId: 'u-streamer-2' }
		});

		act(() => {
			rendered.unmount();
		});
	});
});
