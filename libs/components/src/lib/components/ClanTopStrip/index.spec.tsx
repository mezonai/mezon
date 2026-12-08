/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ACTIVITY_STRIP_STORAGE_KEY, getActivityStripCollapsed, setActivityStripCollapsed } from '../ChannelTopbar/activityStripState';
import ClanTopStrip from './index';

jest.mock('react-router-dom', () => ({
	Link: ({ to, children, ...rest }: { to: string; children?: ReactNode; [k: string]: unknown }) => (
		<a href={to} {...rest}>
			{children}
		</a>
	)
}));

const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockOpenEventModal = jest.fn();
let mockPathMatch = { isMemberPath: false, isSettingPath: false, isGuidePath: false };
let mockIsAdmin = true;
let mockOnboarding = true;

jest.mock('react-redux', () => ({
	useSelector: (selector: (s: unknown) => unknown) => selector({})
}));

jest.mock('react-modal-hook', () => ({
	useModal: () => [mockOpenEventModal, jest.fn()]
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: Record<string, unknown>) => (typeof opts?.['defaultValue'] === 'string' ? opts['defaultValue'] : key)
	})
}));

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {} }), { virtual: true });

jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: { administrator: 'administrator' },
		generateE2eId: (id: string) => id,
		isRealClanId: (id?: string) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		toChannelPage: (channelId: string, clanId: string) => `/chat/clans/${clanId}/channels/${channelId}`,
		useAppNavigation: () => ({ navigate: mockNavigate }),
		useEventManagementQuantity: () => ({ numberEventManagement: 2, numberEventUpcoming: 1 }),
		usePathMatch: () => mockPathMatch,
		usePermissionChecker: () => [mockIsAdmin]
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelsActions: { setCurrentChannelId: jest.fn((p) => ({ type: 'channels/setCurrentChannelId', payload: p })) },
		clansActions: { setClanShowNumEvent: jest.fn((p) => ({ type: 'clans/setClanShowNumEvent', payload: p })) },
		eventManagementActions: { showModalEvent: jest.fn((p) => ({ type: 'event/showModalEvent', payload: p })) },
		threadsActions: { setIsShowCreateThread: jest.fn((p) => ({ type: 'threads/setIsShowCreateThread', payload: p })) },
		topicsActions: { setIsShowCreateTopic: jest.fn((p) => ({ type: 'topics/setIsShowCreateTopic', payload: p })) },
		selectCurrentClanId: () => '2128524965744480256',
		selectCurrentChannelId: () => '2128526106230263808',
		selectCurrentChannelClanId: () => '2128524965744480256',
		selectCurrentChannelChannelId: () => '2128526106230263808',
		selectCurrentChannelType: () => 1,
		selectCurrentClanIsOnboarding: () => mockOnboarding,
		selectEventLoading: () => 'loaded',
		selectIsShowChatStream: () => false,
		selectIsShowCreateThread: () => false,
		selectIsShowCreateTopic: () => false,
		selectMissionDone: () => 3,
		selectMissionSum: () => 5,
		selectVoiceFullScreen: () => false,
		selectVoiceInfo: () => null,
		selectVoiceJoined: () => false,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (s: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock('../ChannelList/EventChannelModal', () => () => null);

describe('ClanTopStrip & activityStripState', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockPathMatch = { isMemberPath: false, isSettingPath: false, isGuidePath: false };
		mockIsAdmin = true;
		mockOnboarding = true;
		localStorage.clear();
	});

	it('renders Chat, Events with upcoming badge, Channels for admin, Members, and Onboarding Guide', () => {
		render(<ClanTopStrip />);

		expect(screen.getByTestId('clan-top-strip')).toBeTruthy();
		expect(screen.getByTestId('clan-strip-tab-chat').getAttribute('aria-current')).toBe('page');
		expect(screen.getByTestId('clan-strip-tab-events').textContent).toContain('1');
		expect(screen.getByTestId('clan-strip-tab-channels')).toBeTruthy();
		expect(screen.getByTestId('clan-strip-tab-members')).toBeTruthy();
		expect(screen.getByTestId('clan-strip-tab-guide').textContent).toContain('3/5');

		fireEvent.click(screen.getByTestId('clan-strip-tab-events'));
		expect(mockOpenEventModal).toHaveBeenCalledTimes(1);
	});

	it('hides Channels tab for non-admin users and navigates back to last channel from Members route', () => {
		mockIsAdmin = false;
		mockPathMatch = { isMemberPath: true, isSettingPath: false, isGuidePath: false };

		render(<ClanTopStrip />);

		expect(screen.queryByTestId('clan-strip-tab-channels')).toBeNull();
		expect(screen.getByTestId('clan-strip-tab-members').getAttribute('aria-current')).toBe('page');

		fireEvent.click(screen.getByTestId('clan-strip-tab-chat'));
		expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/2128524965744480256/channels/2128526106230263808');
	});

	it('persists activity strip collapsed toggle in localStorage', () => {
		expect(getActivityStripCollapsed()).toBe(false);
		setActivityStripCollapsed(true);
		expect(localStorage.getItem(ACTIVITY_STRIP_STORAGE_KEY)).toBe('1');
		expect(getActivityStripCollapsed()).toBe(true);
		setActivityStripCollapsed(false);
		expect(getActivityStripCollapsed()).toBe(false);
	});
});
