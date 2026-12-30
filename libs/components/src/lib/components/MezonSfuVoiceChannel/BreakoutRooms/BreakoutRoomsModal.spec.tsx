/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import { BreakoutRoomsModal } from './BreakoutRoomsModal';

const mockUseEnsureClanMembers = jest.fn();
let mockVoiceClan: { entities?: { entities?: Record<string, unknown> }; profileCache?: Record<string, unknown> } | undefined;
let mockVoiceRooms: Record<
	string,
	Record<string, { ids: string[]; entities?: Record<string, { user_id: string; user_name?: string; user_avatar?: string }> }>
> = {};

jest.mock(
	'@mezon/core',
	() => ({
		useEnsureClanMembers: (...args: unknown[]) => mockUseEnsureClanMembers(...args)
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		API_FAILED_PRECONDITION: 9,
		BREAKOUT_MENU_PADDING: 16,
		BreakoutRule: { Automatic: 1, Manual: 2, SelfSelect: 3 },
		MAX_BREAKOUT_ROOMS: 10,
		breakoutInviteesFromAssignments: () => [],
		breakoutMenuHeight: () => 46,
		buildManualAssignments: () => [],
		canCreateRoomCount: () => true,
		canOpenBreakout: () => true,
		canOpenSelectedRooms: () => true,
		deleteLastRoom: (rooms: unknown[]) => ({ rooms, deleted: false }),
		effectiveBreakoutRule: () => 2,
		isEligibleIdleVoiceChannel: () => false,
		pickNextUnusedIdleChannel: () => null,
		placeBreakoutMenu: () => ({ up: false, maxHeight: 200 }),
		placeUnassignedParticipants: (rooms: unknown[]) => rooms,
		rebindRoomsToIdlePrefix: (rooms: unknown[]) => rooms,
		redistributeAutomatic: (rooms: unknown[]) => rooms,
		selectBreakoutPending: () => false,
		selectChannelsByClanId: () => [{ id: 'room-1', channel_id: 'room-1', channel_label: 'Room 1', type: 10 }],
		selectChannelsEntitiesByClanId: () => ({ 'room-1': { id: 'room-1', channel_label: 'Room 1' } }),
		selectClanMemberByClanId: (_state: unknown, clanId: string) => (clanId === 'voice-clan' ? mockVoiceClan : undefined),
		selectClanMemberPointEntities: () => ({}),
		selectHostedBreakoutByChannelId: () => ({
			breakoutId: 'bo-1',
			clanId: 'voice-clan',
			parentChannelId: 'main-voice',
			roomIds: ['room-1'],
			invitees: ['u-cached', 'u-voice-only', 'u-missing', 'u-in-call']
		}),
		selectListVoiceMemberByClan: () => mockVoiceRooms,
		selectVoiceJoined: () => true,
		sortAndLabelIdleChannels: (list: unknown[]) => list,
		toastActions: { addToast: jest.fn() },
		toggleParticipantRoom: (rooms: unknown[]) => rooms,
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		voiceActions: { openBreakoutRooms: jest.fn(), closeBreakoutRooms: jest.fn() }
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { keyDown: 'keydown' } }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_MEZON_VOICE: 10 } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../../ProfileBadges', () => ({ ProNameBadge: () => null }));

describe('BreakoutRoomsModal member resolution', () => {
	beforeEach(() => {
		mockUseEnsureClanMembers.mockReset();
		mockVoiceClan = {
			entities: { entities: {} },
			profileCache: {
				'u-cached': {
					id: 'u-cached',
					clan_nick: 'Cached Nick',
					user: { id: 'u-cached', display_name: 'Cached User', username: 'cached' }
				}
			}
		};
		mockVoiceRooms = {
			'voice-clan': {
				'room-1': { ids: ['u-cached', 'u-missing', 'u-in-call'] }
			}
		};
	});

	afterEach(() => {
		cleanup();
	});

	it('reads the call clan members including profileCache and looks up only unnamed hosted breakout ids', () => {
		render(
			<BreakoutRoomsModal
				clanId="voice-clan"
				parentChannelId="main-voice"
				currentUserId="host-1"
				callParticipants={[{ userId: 'u-in-call', displayName: 'Still In Call' }]}
				onClose={jest.fn()}
			/>
		);

		expect(screen.getByText('Cached Nick')).toBeTruthy();
		expect(screen.getByText('Still In Call')).toBeTruthy();
		expect(mockUseEnsureClanMembers).toHaveBeenCalledWith('voice-clan', ['u-missing'], true);
	});

	it('prefers known clan member over stale voice member name and falls back to voice member name when unknown', () => {
		mockVoiceRooms = {
			'voice-clan': {
				'room-1': {
					ids: ['u-cached', 'u-voice-only', 'u-missing'],
					entities: {
						'u-cached': { user_id: 'u-cached', user_name: 'Stale Voice Name', user_avatar: 'https://cdn/stale.png' },
						'u-voice-only': { user_id: 'u-voice-only', user_name: 'Server Voice Name', user_avatar: 'https://cdn/server.png' }
					}
				}
			}
		};
		mockVoiceClan = {
			entities: { entities: {} },
			profileCache: {
				'u-cached': {
					id: 'u-cached',
					clan_nick: 'Fresh Cached Nick',
					user: { id: 'u-cached', display_name: 'Cached User', username: 'cached' }
				}
			}
		};

		render(
			<BreakoutRoomsModal clanId="voice-clan" parentChannelId="main-voice" currentUserId="host-1" callParticipants={[]} onClose={jest.fn()} />
		);

		expect(screen.getByText('Fresh Cached Nick')).toBeTruthy();
		expect(screen.queryByText('Stale Voice Name')).toBeNull();
		expect(screen.getByText('Server Voice Name')).toBeTruthy();
		expect(mockUseEnsureClanMembers).toHaveBeenCalledWith('voice-clan', ['u-missing'], true);
	});
});
