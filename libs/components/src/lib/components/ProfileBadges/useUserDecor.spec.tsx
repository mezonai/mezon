import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { defaultAvatarFrameForUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import { UserAvatarFrame } from './UserAvatarFrame';
import { useIsProUser, useShowsProBadge, useUserDecor, type UserDecor, type UserDecorOptions } from './useUserDecor';

type ImgInstance = { type: string; props: Record<string, unknown> };
type TestRenderer = {
	root: {
		findAllByType: (type: string) => ImgInstance[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

type MockState = {
	proUsers: Record<string, boolean>;
	showProBadge?: Record<string, boolean | undefined>;
	frames: Record<string, number | undefined>;
};

let mockState: MockState = {
	proUsers: {},
	showProBadge: {},
	frames: {}
};

const mockSelectUserDecorationFrame = jest.fn((state: MockState, userId?: string) => (userId ? state.frames[userId] : undefined));

jest.mock(
	'@mezon/store',
	() => ({
		selectIsProUser: (state: MockState, userId?: string) => Boolean(userId && state.proUsers[userId]),
		selectShowsProBadge: (state: MockState, userId?: string) =>
			Boolean(userId && state.proUsers[userId] && state.showProBadge?.[userId] === true),
		selectUserDecorationFrame: (state: MockState, userId?: string) => mockSelectUserDecorationFrame(state, userId),
		useAppSelector: (selector: (state: MockState) => unknown) => selector(mockState)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => {
		const frames = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/avatarFrames');
		return {
			...frames,
			NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
			SYSTEM_SENDER_ID: '0'
		};
	},
	{ virtual: true }
);

function renderUseUserDecor(userId?: string, opts?: UserDecorOptions): UserDecor {
	let captured!: UserDecor;
	const Harness = () => {
		captured = useUserDecor(userId, opts);
		return null;
	};
	const renderer = create(<Harness />);
	renderer.unmount();
	return captured;
}

function renderUseIsProUser(userId?: string, opts?: UserDecorOptions): boolean {
	let captured = false;
	const Harness = () => {
		captured = useIsProUser(userId, opts);
		return null;
	};
	const renderer = create(<Harness />);
	renderer.unmount();
	return captured;
}

function renderUseShowsProBadge(userId?: string, opts?: UserDecorOptions): boolean {
	let captured = false;
	const Harness = () => {
		captured = useShowsProBadge(userId, opts);
		return null;
	};
	const renderer = create(<Harness />);
	renderer.unmount();
	return captured;
}

describe('useUserDecor', () => {
	beforeEach(() => {
		mockSelectUserDecorationFrame.mockClear();
		mockState = {
			proUsers: {
				'pro-user': true,
				anonymous: true,
				'0': true
			},
			frames: {}
		};
	});

	it('returns not pro and no frame for non-Pro users', () => {
		mockState.frames['free-user'] = 3;
		expect(renderUseUserDecor('free-user')).toEqual({ isPro: false, frameId: undefined });
	});

	it('returns deterministic auto frame for Pro users with frame 0 or undefined', () => {
		const expected = defaultAvatarFrameForUser('pro-user');
		expect(renderUseUserDecor('pro-user')).toEqual({ isPro: true, frameId: expected });
		mockState.frames['pro-user'] = 0;
		expect(renderUseUserDecor('pro-user')).toEqual({ isPro: true, frameId: expected });
	});

	it('returns catalog frame for Pro users with explicit frame id', () => {
		mockState.frames['pro-user'] = 3;
		expect(renderUseUserDecor('pro-user')).toEqual({ isPro: true, frameId: 'fest_1' });
	});

	it('returns pro true with undefined frame when Pro user hides frame (-1)', () => {
		mockState.frames['pro-user'] = -1;
		expect(renderUseUserDecor('pro-user')).toEqual({ isPro: true, frameId: undefined });
	});

	it('returns not pro for anonymous option, anonymous id, system id, and empty id', () => {
		mockState.frames['pro-user'] = 3;
		expect(renderUseUserDecor('pro-user', { anonymous: true })).toEqual({ isPro: false, frameId: undefined });
		expect(renderUseUserDecor('anonymous')).toEqual({ isPro: false, frameId: undefined });
		expect(renderUseUserDecor('0')).toEqual({ isPro: false, frameId: undefined });
		expect(renderUseUserDecor('')).toEqual({ isPro: false, frameId: undefined });
		expect(renderUseUserDecor(undefined)).toEqual({ isPro: false, frameId: undefined });
	});

	it('skips voice agent id configured in NX_VOICE_AGENT_ID', () => {
		const prevVoiceAgentId = process.env.NX_VOICE_AGENT_ID;
		process.env.NX_VOICE_AGENT_ID = 'voice-agent-1';
		mockState.proUsers['voice-agent-1'] = true;
		mockState.frames['voice-agent-1'] = 3;
		try {
			expect(renderUseUserDecor('voice-agent-1')).toEqual({ isPro: false, frameId: undefined });
		} finally {
			if (prevVoiceAgentId === undefined) {
				delete process.env.NX_VOICE_AGENT_ID;
			} else {
				process.env.NX_VOICE_AGENT_ID = prevVoiceAgentId;
			}
		}
	});
});

describe('useIsProUser', () => {
	beforeEach(() => {
		mockSelectUserDecorationFrame.mockClear();
		mockState = {
			proUsers: {
				'pro-user': true,
				anonymous: true,
				'0': true
			},
			frames: {
				'pro-user': 3
			}
		};
	});

	it('returns true for Pro users and false for non-Pro users without subscribing to frame selector', () => {
		expect(renderUseIsProUser('pro-user')).toBe(true);
		expect(renderUseIsProUser('free-user')).toBe(false);
		expect(mockSelectUserDecorationFrame).not.toHaveBeenCalled();
	});

	it('returns false for anonymous, system, empty, and voice agent ids', () => {
		const prevVoiceAgentId = process.env.NX_VOICE_AGENT_ID;
		process.env.NX_VOICE_AGENT_ID = 'voice-agent-1';
		mockState.proUsers['voice-agent-1'] = true;
		try {
			expect(renderUseIsProUser('pro-user', { anonymous: true })).toBe(false);
			expect(renderUseIsProUser('anonymous')).toBe(false);
			expect(renderUseIsProUser('0')).toBe(false);
			expect(renderUseIsProUser('')).toBe(false);
			expect(renderUseIsProUser(undefined)).toBe(false);
			expect(renderUseIsProUser('voice-agent-1')).toBe(false);
		} finally {
			if (prevVoiceAgentId === undefined) {
				delete process.env.NX_VOICE_AGENT_ID;
			} else {
				process.env.NX_VOICE_AGENT_ID = prevVoiceAgentId;
			}
		}
	});
});

describe('UserAvatarFrame', () => {
	beforeEach(() => {
		mockState = {
			proUsers: { 'pro-user': true },
			frames: { 'pro-user': 3 }
		};
	});

	it('renders children unchanged without frame overlay for non-Pro users', () => {
		const renderer = create(
			<UserAvatarFrame userId="free-user">
				<span>avatar</span>
			</UserAvatarFrame>
		);
		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		expect(renderer.toJSON()).toEqual({ type: 'span', props: {}, children: ['avatar'] });
		renderer.unmount();
	});

	it('renders static png frame overlay for Pro users', () => {
		const renderer = create(
			<UserAvatarFrame userId="pro-user">
				<span>avatar</span>
			</UserAvatarFrame>
		);
		const imgs = renderer.root.findAllByType('img');
		expect(imgs).toHaveLength(1);
		expect(imgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/fest_1.png');
		renderer.unmount();
	});

	it('renders children unchanged when hidden (-1) or anonymous', () => {
		const anonRenderer = create(
			<UserAvatarFrame userId="pro-user" anonymous>
				<span>avatar</span>
			</UserAvatarFrame>
		);
		expect(anonRenderer.root.findAllByType('img')).toHaveLength(0);
		anonRenderer.unmount();

		mockState.frames['pro-user'] = -1;
		const hiddenRenderer = create(
			<UserAvatarFrame userId="pro-user">
				<span>avatar</span>
			</UserAvatarFrame>
		);
		expect(hiddenRenderer.root.findAllByType('img')).toHaveLength(0);
		hiddenRenderer.unmount();
	});
});

describe('useShowsProBadge', () => {
	beforeEach(() => {
		mockState = {
			proUsers: { 'pro-user': true },
			showProBadge: { 'pro-user': false },
			frames: { 'pro-user': 3 }
		};
	});

	it('hides badge by default and when false while keeping useUserDecor Pro frame intact', () => {
		mockState.showProBadge = {};
		expect(renderUseShowsProBadge('pro-user')).toBe(false);
		expect(renderUseIsProUser('pro-user')).toBe(true);
		expect(renderUseUserDecor('pro-user')).toEqual({ isPro: true, frameId: 'fest_1' });

		mockState.showProBadge = { 'pro-user': false };
		expect(renderUseShowsProBadge('pro-user')).toBe(false);

		mockState.showProBadge = { 'pro-user': true };
		expect(renderUseShowsProBadge('pro-user')).toBe(true);
		expect(renderUseShowsProBadge('pro-user', { anonymous: true })).toBe(false);
		expect(renderUseShowsProBadge('free-user')).toBe(false);
	});
});
