import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ComponentProps, ReactElement } from 'react';
import ModalUserProfile from './index';

type InputProps = {
	placeholder?: string;
	value?: string;
	onChange?: (e: { target: { value: string } }) => void;
	onKeyPress?: (e: { key: string }) => void;
	onClick?: () => Promise<void>;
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
let mockCloseMenu = false;
let mockMyPicture = 'me.png';
let mockCurrentDm: { id: string; type: number; user_ids: string[] } | undefined;
const mockSetStatusMenu = jest.fn();
const mockCreateDirectMessageWithUser = jest.fn(async () => ({ channel_id: 'dm-1', type: 3 }));
const mockSendInviteMessage = jest.fn(async () => undefined);
const mockNavigate = jest.fn();
const mockOnClose = jest.fn();
const mockUseEnsureClanMember = jest.fn();
const colleague = { id: 'colleague-1', username: 'colleague', display_name: 'Colleague', avatar_url: 'colleague.png' };
let mockKnownUser: typeof colleague | undefined;
let mockPeer: typeof colleague | undefined;
let mockMember: { id: string; clan_avatar?: string; user: typeof colleague & { create_time_seconds?: number } } | undefined;

jest.mock(
	'@mezon/core',
	() => ({
		getTagById: () => undefined,
		selectShownUser: jest.requireActual<Record<string, unknown>>('../../../../../core/src/lib/chat/hooks/useUserById').selectShownUser,
		useAppNavigation: () => ({
			toDmGroupPageFromMainApp: (id: string, type: number) => `/chat/direct/message/${id}/${type}`,
			navigate: mockNavigate
		}),
		useAuth: () => ({ userId: 'me-1' }),
		useDirect: () => ({ createDirectMessageWithUser: mockCreateDirectMessageWithUser }),
		useEnsureClanMember: (...args: unknown[]) => mockUseEnsureClanMember(...args),
		useEscapeKeyClose: jest.fn(),
		useFormatDate: () => ({ timeFormatted: '' }),
		useMemberStatus: () => ({ status: 'online', user_status: '' }),
		useMenu: () => ({ setStatusMenu: mockSetStatusMenu }),
		useOnClickOutside: jest.fn(),
		useSendInviteMessage: () => ({ sendInviteMessage: mockSendInviteMessage }),
		useSettingFooter: () => ({ setIsShowSettingFooterStatus: jest.fn(), setIsShowSettingFooterInitTab: jest.fn() }),
		useUserById: () => mockMember
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, OTHER_PENDING: 1, MY_PENDING: 2, BLOCK: 3 },
		decorationsActions: { fetchUnknownUserDecorations: jest.fn(() => ({ type: 'decorations/fetch' })) },
		selectAllAccount: () => ({ user: { id: 'me-1', username: 'me_user', display_name: 'Me', avatar_url: mockMyPicture } }),
		selectClanRosterCapped: (_state: unknown, clanId: string) => (clanId === mockClanId ? mockRosterCapped : false),
		selectClanMemberInLoadedClans: () => undefined,
		selectCloseMenu: () => mockCloseMenu,
		selectCurrentClanId: () => mockClanId,
		selectCurrentDM: () => mockCurrentDm,
		selectDirectPeer: () => mockPeer,
		selectDmGroupCurrentId: () => 'dm-1',
		selectFriendById: (_state: unknown, id: string) => mockFriendsById[id],
		selectIsProUser: () => false,
		selectKnownUser: (_state: unknown, id: string) => (id === mockKnownUser?.id ? mockKnownUser : undefined),
		selectMemberDMByUserId: () => undefined,
		selectMemberGroupByUserId: () => mockMember,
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

jest.mock('mezon-js', () => ({ ChannelStreamMode: { STREAM_MODE_DM: 4 }, ChannelType: { CHANNEL_TYPE_DM: 3 } }), { virtual: true });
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
jest.mock('./PersonalRemindersSection', () => () => null);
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

const findMyDocuments = (rendered: RenderResult) =>
	rendered.root.findAll((node) => node.type === 'button' && node.props['data-e2e'] === 'short_profile.button.my_documents');

const shownLine = (rendered: RenderResult, line: string) =>
	rendered.root.findAll((node) => node.type === 'p' && node.props['data-e2e'] === `short_profile.${line}`)[0].props.children;

const shownPicture = (rendered: RenderResult) => rendered.root.findAll((node) => 'frameUserId' in node.props)[0].props.avatar;

const hasTextNode = (rendered: RenderResult, text: string) =>
	rendered.root.findAll((node) => node.type === 'div' && node.props.children === text).length > 0;

describe('ModalUserProfile', () => {
	beforeEach(() => {
		mockClanId = '2130074160758525952';
		mockRosterCapped = true;
		mockFriendsById = {};
		mockCurrentDm = undefined;
		mockKnownUser = undefined;
		mockPeer = undefined;
		mockMember = undefined;
		mockLocation.pathname = '/chat/clans/1/channels/2';
		mockCloseMenu = false;
		mockSetStatusMenu.mockClear();
		mockCreateDirectMessageWithUser.mockClear();
		mockSendInviteMessage.mockClear();
		mockNavigate.mockClear();
		mockOnClose.mockClear();
		mockUseEnsureClanMember.mockClear();
	});

	it.each([
		{ known: { ...colleague, join_time_seconds: 5 }, peer: undefined, title: 'Colleague' },
		{ known: { ...colleague, display_name: 'Old name', avatar_url: 'old.png' }, peer: colleague, title: 'Colleague' },
		{ known: undefined, peer: { ...colleague, display_name: '' }, title: 'colleague' }
	])('lets a direct message write to somebody outside it whom the app knows, and names them in a clan (%o)', async ({ known, peer, title }) => {
		mockKnownUser = known;
		mockPeer = peer;
		const { username, avatar_url } = colleague;
		const rendered = await renderModal({ userID: 'colleague-1', message: undefined, isDM: true });
		expect(rendered.root.findAll((node) => node.props.title === 'labels.memberSince')).toHaveLength(0);
		await act(async () => findMessageInputs(rendered)[0].props.onChange?.({ target: { value: 'hi' } }));
		await act(async () => findMessageInputs(rendered)[0].props.onKeyPress?.({ key: 'Enter' }));
		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledWith('colleague-1', title, username, avatar_url);
		rendered.unmount();
		const inClan = await renderModal({ userID: 'colleague-1', message: undefined });
		expect(findMessageInputs(inClan)).toHaveLength(0);
		expect([shownLine(inClan, 'display_name'), shownLine(inClan, 'username')]).toEqual([title, username]);
		expect(inClan.root.findAll((node) => node.props.avatar === avatar_url).length).toBeGreaterThan(0);
		inClan.unmount();
	});

	it.each([
		{ display_name: '', noInformation: 1 },
		{ display_name: 'Nameless', noInformation: 0 }
	])('claims nothing about a chat partner without a username (%o)', async ({ display_name, noInformation }) => {
		mockPeer = { ...colleague, username: '', display_name };
		for (const isDM of [true, false]) {
			const rendered = await renderModal({ userID: 'colleague-1', message: undefined, isDM });
			expect(findMessageInputs(rendered)).toHaveLength(0);
			expect(hasTextNode(rendered, 'labels.userNotFound')).toBe(false);
			expect(rendered.root.findAll((node) => node.props.avatar === 'colleague.png').length > 0).toBe(!noInformation);
			expect(rendered.root.findAll((node) => node.props['data-e2e'] === 'short_profile.no_information')).toHaveLength(noInformation);
			rendered.unmount();
		}
	});

	it('shows my new name in a direct message although its lists still have the old one', async () => {
		const user = { ...colleague, id: 'me-1', display_name: 'Old me' };
		mockPeer = user;
		mockMember = { id: 'me-1', user };
		const rendered = await renderModal({ userID: 'me-1', isDM: true });
		expect(shownLine(rendered, 'display_name')).toBe('Me');
		expect(shownPicture(rendered)).toBe('me.png');
		rendered.unmount();
		mockMyPicture = '';
		const removed = await renderModal({ userID: 'me-1', isDM: true });
		expect(shownPicture(removed)).toBeFalsy();
		removed.unmount();
		mockMyPicture = 'me.png';
	});

	it.each([
		{ username: '', display_name: '', avatar_url: '' },
		{ username: 'colleague', display_name: 'Old name', avatar_url: 'old.png' }
	])('shows in a direct message the person the app knows, with the date of the chat (%o)', async (old) => {
		mockPeer = { ...colleague, join_time_seconds: 0 } as typeof colleague;
		mockMember = { id: 'colleague-1', clan_avatar: 'clan.png', user: { id: 'colleague-1', ...old, create_time_seconds: 5 } };
		const rendered = await renderModal({ userID: 'colleague-1', message: undefined, isDM: true });
		expect([shownLine(rendered, 'display_name'), shownLine(rendered, 'username')]).toEqual(['Colleague', 'colleague']);
		expect(shownPicture(rendered)).toBe('colleague.png');
		expect(findMessageInputs(rendered)).toHaveLength(1);
		expect(rendered.root.findAll((node) => node.props.title === 'labels.memberSince').length).toBeGreaterThan(0);
		rendered.unmount();
	});

	it('keeps the name and picture of the member list when the direct chat has none yet', async () => {
		mockPeer = { ...colleague, display_name: '', avatar_url: '' };
		mockMember = { id: 'colleague-1', user: colleague };
		const rendered = await renderModal({ userID: 'colleague-1', message: undefined, isDM: true });
		expect([shownLine(rendered, 'display_name'), shownPicture(rendered)]).toEqual(['Colleague', 'colleague.png']);
		mockPeer = { ...colleague, avatar_url: '' };
		const named = await renderModal({ userID: 'colleague-1', message: undefined, isDM: true });
		expect(shownPicture(named)).toBe('colleague.png');
		named.unmount();
		rendered.unmount();
	});

	it('shows no old picture of a clan member who removed theirs', async () => {
		mockPeer = colleague;
		mockMember = { id: 'colleague-1', clan_avatar: '', user: { ...colleague, avatar_url: '' } };
		const rendered = await renderModal({ userID: 'colleague-1', message: undefined });
		expect(shownPicture(rendered)).toBeFalsy();
		rendered.unmount();
	});

	it.each([{ isFooterProfile: true, userID: '' }, { userID: 'me-1' }])('opens My Documents without sending a message (%o)', async (props) => {
		const rendered = await renderModal(props);
		expect(findMessageInputs(rendered)).toHaveLength(0);
		expect(mockCreateDirectMessageWithUser).not.toHaveBeenCalled();
		await act(async () => findMyDocuments(rendered)[0].props.onClick?.());

		expect(mockCreateDirectMessageWithUser).toHaveBeenCalledWith('me-1', 'Me', 'me_user', 'me.png');
		expect(mockSendInviteMessage).not.toHaveBeenCalled();
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm-1/3');
		expect(mockOnClose).toHaveBeenCalledTimes(1);
		expect(mockSetStatusMenu).not.toHaveBeenCalled();
		rendered.unmount();
	});

	it('hides My Documents in the open self-chat, including the right panel and footer', async () => {
		mockCurrentDm = { id: 'dm-1', type: 3, user_ids: ['me-1'] };
		mockLocation.pathname = '/chat/direct/message/dm-1/3';
		for (const props of [{ showPopupLeft: true }, { isFooterProfile: true }]) {
			const rendered = await renderModal({ userID: 'me-1', isDM: true, ...props });
			expect(findMyDocuments(rendered)).toHaveLength(0);
			expect(findMessageInputs(rendered)).toHaveLength(0);
			rendered.unmount();
		}
	});

	it('keeps My Documents available from another DM and closes the mobile menu on success', async () => {
		mockCloseMenu = true;
		mockCurrentDm = { id: 'dm-2', type: 3, user_ids: ['me-1', 'peer'] };
		mockLocation.pathname = '/chat/direct/message/dm-2/3';
		const rendered = await renderModal({ isFooterProfile: true, userID: 'me-1', isDM: true });
		await act(async () => findMyDocuments(rendered)[0].props.onClick?.());
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm-1/3');
		expect(mockSetStatusMenu).toHaveBeenCalledWith(false);
		rendered.unmount();
	});

	it('leaves My Documents available to retry when opening the DM fails', async () => {
		mockCloseMenu = true;
		mockCreateDirectMessageWithUser.mockRejectedValueOnce(new Error('Failed to open DM'));
		const rendered = await renderModal({ userID: 'me-1' });
		await act(async () => findMyDocuments(rendered)[0].props.onClick?.());
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockSetStatusMenu).not.toHaveBeenCalled();
		expect(mockOnClose).not.toHaveBeenCalled();
		expect(findMyDocuments(rendered)[0].props.disabled).toBe(false);
		rendered.unmount();
	});

	it('renders the message box when roster is capped and sends DM without passing a message-derived username', async () => {
		const rendered = await renderModal();
		expect(findMyDocuments(rendered)).toHaveLength(0);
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
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm-1/3');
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
