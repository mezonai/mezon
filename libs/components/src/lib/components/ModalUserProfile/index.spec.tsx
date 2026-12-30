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
let mockCurrentDm: { id: string; type: number; user_ids: string[] } | undefined;
const mockSetStatusMenu = jest.fn();
const mockCreateDirectMessageWithUser = jest.fn(async () => ({ channel_id: 'dm-1', type: 3 }));
const mockSendInviteMessage = jest.fn(async () => undefined);
const mockNavigate = jest.fn();
const mockOnClose = jest.fn();
const mockUseEnsureClanMember = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		getTagById: () => undefined,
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
		selectAllAccount: () => ({ user: { id: 'me-1', username: 'me_user', display_name: 'Me', avatar_url: 'me.png' } }),
		selectClanRosterCapped: (_state: unknown, clanId: string) => (clanId === mockClanId ? mockRosterCapped : false),
		selectCloseMenu: () => mockCloseMenu,
		selectCurrentClanId: () => mockClanId,
		selectCurrentDM: () => mockCurrentDm,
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

const hasTextNode = (rendered: RenderResult, text: string) =>
	rendered.root.findAll((node) => node.type === 'div' && node.props.children === text).length > 0;

describe('ModalUserProfile', () => {
	beforeEach(() => {
		mockClanId = '2130074160758525952';
		mockRosterCapped = true;
		mockFriendsById = {};
		mockCurrentDm = undefined;
		mockLocation.pathname = '/chat/clans/1/channels/2';
		mockCloseMenu = false;
		mockSetStatusMenu.mockClear();
		mockCreateDirectMessageWithUser.mockClear();
		mockSendInviteMessage.mockClear();
		mockNavigate.mockClear();
		mockOnClose.mockClear();
		mockUseEnsureClanMember.mockClear();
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

	it('scrolls the profile details inside the card and never shrinks the cover or the avatar', async () => {
		const { root } = await renderModal();
		const [card] = root.findAll((node) => node.type === 'div' && String(node.props.className).startsWith('mz-profile-card'));
		const [, avatar, details] = (card.props.children as Array<{ props: { className: string } }>).map((child) => child.props.className.split(' '));

		expect(String(card.props.className).split(' ')).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-h-0']));
		expect(avatar).toContain('shrink-0');
		expect(details).toEqual(expect.arrayContaining(['min-h-0', 'overflow-y-auto']));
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
