import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ComponentProps, ReactElement } from 'react';
import ModalUserProfile from './index';

type InputProps = {
	placeholder?: string;
	value?: string;
	onChange?: (e: { target: { value: string } }) => void;
	onKeyPress?: (e: { key: string }) => void;
	'data-e2e'?: string;
};

type RenderResult = {
	root: {
		findAll: (predicate: (node: { type: unknown; props: Record<string, unknown> }) => boolean) => Array<{
			type: unknown;
			props: InputProps & Record<string, unknown>;
		}>;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

let mockClanId = '2130074160758525952';
let mockRosterCapped = true;
let mockFriendsById: Record<string, { state: number } | undefined> = {};
const mockCreateDirectMessageWithUser = jest.fn(async () => ({ channel_id: 'dm-1', type: 3 }));
const mockSendInviteMessage = jest.fn(async () => undefined);
const mockNavigate = jest.fn();
const mockOnClose = jest.fn();
const mockUseEnsureClanMember = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		getTagById: () => undefined,
		useAppNavigation: () => ({ toDmGroupPageFromMainApp: (id: string) => `/chat/direct/message/${id}/3`, navigate: mockNavigate }),
		useAuth: () => ({ userId: 'me-1' }),
		useDirect: () => ({ createDirectMessageWithUser: mockCreateDirectMessageWithUser }),
		useEnsureClanMember: (...args: unknown[]) => mockUseEnsureClanMember(...args),
		useEscapeKeyClose: jest.fn(),
		useFormatDate: () => ({ timeFormatted: '' }),
		useMemberStatus: () => ({ status: 'online', user_status: '' }),
		useOnClickOutside: jest.fn(),
		useSendInviteMessage: () => ({ sendInviteMessage: mockSendInviteMessage }),
		useSettingFooter: () => ({ setIsShowSettingFooterStatus: jest.fn(), setIsShowSettingFooterInitTab: jest.fn() }),
		useUserById: () => undefined,
		useUserByUserId: () => undefined
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, OTHER_PENDING: 1, MY_PENDING: 2, BLOCK: 3 },
		decorationsActions: { fetchUnknownUserDecorations: jest.fn(() => ({ type: 'decorations/fetch' })) },
		selectAllAccount: () => ({ user: { id: 'me-1', username: 'me_user', display_name: 'Me' } }),
		selectClanRosterCapped: (_state: unknown, clanId: string) => (clanId === mockClanId ? mockRosterCapped : false),
		selectCurrentClanId: () => mockClanId,
		selectFriendById: (_state: unknown, id: string) => mockFriendsById[id],
		selectIsProUser: () => false,
		selectProfileBannerByUserId: () => undefined,
		selectStatusInVoice: () => undefined,
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: Record<string, unknown>) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzSpeaker: 'speaker' } }), { virtual: true });

jest.mock(
	'@mezon/utils',
	() => {
		const clanChannel = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/clanChannel');
		return {
			...clanChannel,
			EUserStatus: { ONLINE: 'online' },
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id
		};
	},
	{ virtual: true }
);

jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_DM: 4 } }), { virtual: true });
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: Record<string, unknown>) => (opts?.username ? `${key}:${String(opts.username)}` : key)
	})
}));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: Record<string, unknown>) => unknown) => selector({}) }));
const mockLocation = { pathname: '/chat/clans/1/channels/2' };
jest.mock('react-router-dom', () => ({ useLocation: () => mockLocation, useNavigate: () => mockNavigate }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));
jest.mock('../ProfileBadges', () => ({
	ProNameBadge: ({ userId, anonymous }: { userId?: string; anonymous?: boolean }) => (
		<div data-testid="name-badge" data-userid={anonymous ? '' : userId} />
	),
	UserProfileClanBadges: ({ userId }: { userId?: string }) => <div data-testid="profile-clan-badges" data-userid={userId} />
}));
jest.mock('../SettingProfile/AverageColor', () => ({ getColorAverageFromURL: async () => '' }));
jest.mock('./AvatarProfile', () => () => null);
jest.mock('./RoleUserProfile', () => () => null);
jest.mock('./StatusProfile', () => () => null);
jest.mock('./StatusProfile/groupIconBanner', () => () => null);
jest.mock('./UserDescription', () => () => null);
jest.mock('./pendingFriend', () => () => null);

const buildMessage = (overrides: Partial<IMessageWithUser> = {}): IMessageWithUser =>
	({
		id: 'msg-1',
		sender_id: 'author-1001',
		username: 'Bee Nick',
		clan_nick: 'Bee Nick',
		display_name: 'Bee Display',
		clan_avatar: 'https://cdn/clan-bee.png',
		avatar: 'https://cdn/bee.png',
		content: { t: 'hello' },
		user: null,
		...overrides
	}) as IMessageWithUser;

const renderModal = async (props: Partial<ComponentProps<typeof ModalUserProfile>> = {}) => {
	let rendered!: RenderResult;
	await act(async () => {
		rendered = create(
			<ModalUserProfile
				userID="author-1001"
				message={buildMessage()}
				isDM={false}
				checkAnonymous={false}
				isUserRemoved={false}
				onClose={mockOnClose}
				{...props}
			/>
		);
	});
	return rendered;
};

const findMessageInputs = (rendered: RenderResult) =>
	rendered.root.findAll((node) => node.type === 'input' && node.props['data-e2e'] === 'short_profile.input.send_message');

const hasTextNode = (rendered: RenderResult, text: string) =>
	rendered.root.findAll((node) => node.type === 'div' && node.props.children === text).length > 0;

describe('ModalUserProfile roster-missed message author fallback', () => {
	beforeEach(() => {
		mockClanId = '2130074160758525952';
		mockRosterCapped = true;
		mockFriendsById = {};
		mockCreateDirectMessageWithUser.mockClear();
		mockSendInviteMessage.mockClear();
		mockNavigate.mockClear();
		mockOnClose.mockClear();
	});

	it('renders the message box when roster is capped and sends DM without passing a message-derived username', async () => {
		const rendered = await renderModal();
		const inputs = findMessageInputs(rendered);
		expect(inputs).toHaveLength(1);
		expect(inputs[0].props.placeholder).toBe('placeholders.messageUser:Bee Nick');

		await act(async () => {
			inputs[0].props.onChange?.({ target: { value: 'hello there' } });
		});

		const updatedInputs = findMessageInputs(rendered);
		await act(async () => {
			updatedInputs[0].props.onKeyPress?.({ key: 'Enter' });
		});

		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledTimes(1);
		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledWith('author-1001', 'Bee Nick', undefined, 'https://cdn/clan-bee.png');
		expect(mockSendInviteMessage).toHaveBeenCalledWith('hello there', 'dm-1', 4);
		rendered.unmount();
	});

	it('does not render the message box or userNotFound when roster is uncapped', async () => {
		mockRosterCapped = false;
		const rendered = await renderModal();
		expect(findMessageInputs(rendered)).toHaveLength(0);
		expect(hasTextNode(rendered, 'labels.userNotFound')).toBe(false);
		rendered.unmount();
	});

	it('does not render the message box for DM popovers or reply targets even when roster is capped', async () => {
		const dmRendered = await renderModal({ isDM: true });
		expect(findMessageInputs(dmRendered)).toHaveLength(0);
		dmRendered.unmount();

		const replyRendered = await renderModal({
			userID: 'reply-target-2',
			message: buildMessage({
				sender_id: 'author-1001',
				references: [{ message_sender_id: 'reply-target-2', message_sender_username: 'ReplyUser', has_attachment: false }]
			})
		});
		expect(findMessageInputs(replyRendered)).toHaveLength(0);
		replyRendered.unmount();
	});

	it('does not render the message box or userNotFound when the roster-missed author is blocked', async () => {
		mockFriendsById = { 'author-1001': { state: 3 } };
		const rendered = await renderModal();
		expect(findMessageInputs(rendered)).toHaveLength(0);
		expect(hasTextNode(rendered, 'labels.userNotFound')).toBe(false);
		rendered.unmount();
	});

	it('renders one badge next to the name and the profile badges below it, unless the user is anonymous or removed', async () => {
		const normalRendered = await renderModal({ userID: 'me-1' });
		const badges = normalRendered.root.findAll((node) => node.props['data-testid'] === 'profile-clan-badges');
		expect(badges).toHaveLength(1);
		expect(badges[0].props['data-userid']).toBe('me-1');
		const nameBadges = (rendered: RenderResult) =>
			rendered.root.findAll((node) => node.props['data-testid'] === 'name-badge').map((node) => node.props['data-userid']);
		expect(nameBadges(normalRendered)).toEqual(['me-1']);
		normalRendered.unmount();

		const anonRendered = await renderModal({ checkAnonymous: true });
		expect(anonRendered.root.findAll((node) => node.props['data-testid'] === 'profile-clan-badges')).toHaveLength(0);
		expect(nameBadges(anonRendered)).toEqual(['']);
		anonRendered.unmount();

		const removedRendered = await renderModal({ isUserRemoved: true });
		expect(removedRendered.root.findAll((node) => node.props['data-testid'] === 'profile-clan-badges')).toHaveLength(0);
		expect(nameBadges(removedRendered)).toEqual(['']);
		removedRendered.unmount();
	});

	it('triggers useEnsureClanMember when viewing a clan user profile modal', async () => {
		mockUseEnsureClanMember.mockClear();
		const clanRendered = await renderModal({ userID: 'author-1001', isDM: false });
		expect(mockUseEnsureClanMember).toHaveBeenCalledWith(mockClanId, 'author-1001', true);
		clanRendered.unmount();

		mockUseEnsureClanMember.mockClear();
		const dmRendered = await renderModal({ userID: 'author-1001', isDM: true });
		expect(mockUseEnsureClanMember).toHaveBeenCalledWith(mockClanId, 'author-1001', false);
		dmRendered.unmount();
	});
});
