import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { ProNameBadge } from './ProfileBadges';

type SpanInstance = { type: string; props: Record<string, unknown>; children: unknown[] };
type TestRenderer = {
	root: {
		findAllByType: (type: string) => SpanInstance[];
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { create } = jest.requireActual<{
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

type MockState = {
	proUsers: Record<string, boolean>;
	showProBadge: Record<string, boolean | undefined>;
	frames: Record<string, number | undefined>;
	theme: string;
};

let mockState: MockState = {
	proUsers: {},
	showProBadge: {},
	frames: {},
	theme: 'dark'
};

const mockSelectIsProUser = jest.fn((state: MockState, userId?: string) => Boolean(userId && state.proUsers[userId]));
const mockSelectShowsProBadge = jest.fn((state: MockState, userId?: string) =>
	Boolean(userId && state.proUsers[userId] && state.showProBadge[userId] === true)
);
const mockSelectUserDecorationFrame = jest.fn((state: MockState, userId?: string) => (userId ? state.frames[userId] : undefined));

jest.mock(
	'@mezon/store',
	() => ({
		selectIsProUser: (state: MockState, userId?: string) => mockSelectIsProUser(state, userId),
		selectShowsProBadge: (state: MockState, userId?: string) => mockSelectShowsProBadge(state, userId),
		selectTheme: (state: MockState) => state.theme,
		selectUserDecorationFrame: (state: MockState, userId?: string) => mockSelectUserDecorationFrame(state, userId),
		useAppSelector: (selector: (state: MockState) => unknown) => selector(mockState)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: ({ icon, className }: { icon: { id: string; size: number }; className?: string }) => (
			<svg data-icon-id={icon.id} data-icon-size={icon.size} className={className} />
		),
		MzIcons24: { mzProFill: { id: 'pro-fill', size: 24 } },
		MzIcons32: { mzProFill: { id: 'pro-fill', size: 32 } }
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

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: MockState) => unknown) => selector(mockState)
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('rc-tooltip', () => ({
	__esModule: true,
	default: ({ children }: { children: ReactNode }) => children
}));

describe('ProNameBadge', () => {
	beforeEach(() => {
		mockSelectIsProUser.mockClear();
		mockSelectShowsProBadge.mockClear();
		mockSelectUserDecorationFrame.mockClear();
		mockState = {
			proUsers: { 'pro-user': true },
			showProBadge: {},
			frames: {},
			theme: 'dark'
		};
	});

	it('renders nothing for non-Pro users', () => {
		const renderer = create(<ProNameBadge userId="free-user" />);
		expect(renderer.toJSON()).toBeNull();
		renderer.unmount();
	});

	it('renders nothing when anonymous is true even for Pro users', () => {
		const renderer = create(<ProNameBadge userId="pro-user" anonymous />);
		expect(renderer.toJSON()).toBeNull();
		renderer.unmount();
	});

	it('hides PRO pill by default for Pro users until showProBadge is explicitly enabled', () => {
		const hiddenRenderer = create(<ProNameBadge userId="pro-user" />);
		expect(hiddenRenderer.toJSON()).toBeNull();
		hiddenRenderer.unmount();

		mockState.showProBadge['pro-user'] = true;
		const renderer = create(<ProNameBadge userId="pro-user" />);
		const spans = renderer.root.findAllByType('span');
		const pill = spans.find((span) => span.props['aria-label'] === 'badges.mezonPro');
		expect(pill).toBeDefined();
		expect(pill?.props.style).toEqual(
			expect.objectContaining({
				color: 'var(--mz-accent, #6d28d9)'
			})
		);
		const icon = renderer.root.findAllByType('svg')[0];
		expect(icon).toBeDefined();
		expect(icon?.props['data-pro-mark']).toBe('mezon-orbital');
		expect(icon?.props.width).toBe(36);
		expect(icon?.props.height).toBe(16);
		renderer.unmount();
	});

	it('does not subscribe to selectUserDecorationFrame', () => {
		mockState.frames['pro-user'] = 3;
		mockState.showProBadge['pro-user'] = true;
		const renderer = create(<ProNameBadge userId="pro-user" />);
		expect(mockSelectUserDecorationFrame).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('hides PRO pill when Pro user has showProBadge set to false', () => {
		mockState.showProBadge['pro-user'] = false;
		const renderer = create(<ProNameBadge userId="pro-user" />);
		expect(renderer.toJSON()).toBeNull();
		renderer.unmount();
	});

	it('uses explicit isPro prop without querying selectIsProUser or selectShowsProBadge', () => {
		const proRenderer = create(<ProNameBadge userId="free-user" isPro />);
		expect(mockSelectIsProUser).not.toHaveBeenCalled();
		expect(mockSelectShowsProBadge).not.toHaveBeenCalled();
		expect(mockSelectUserDecorationFrame).not.toHaveBeenCalled();
		expect(proRenderer.root.findAllByType('span').find((span) => span.props['aria-label'] === 'badges.mezonPro')).toBeDefined();
		proRenderer.unmount();

		const freeRenderer = create(<ProNameBadge userId="pro-user" isPro={false} />);
		expect(freeRenderer.toJSON()).toBeNull();
		expect(mockSelectIsProUser).not.toHaveBeenCalled();
		expect(mockSelectShowsProBadge).not.toHaveBeenCalled();
		freeRenderer.unmount();

		const anonRenderer = create(<ProNameBadge userId="pro-user" isPro anonymous />);
		expect(anonRenderer.toJSON()).toBeNull();
		expect(mockSelectIsProUser).not.toHaveBeenCalled();
		anonRenderer.unmount();
	});
});
