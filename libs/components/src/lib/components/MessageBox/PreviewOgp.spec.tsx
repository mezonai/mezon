/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { buildClanQrShareUrl, buildProfileQrUrl } from '@mezon/utils';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import PreviewOgp from './PreviewOgp';

let mockPublicWelcomeChannelId: string | null = null;
let mockCurrentChannelId = 'channel';
let mockLocation = { pathname: '/chat/clans/1/channels/channel', search: '' };
const mockLink = { url: '', index: 0, channel_id: 'channel' };
const mockJoin = jest.fn(async (_id: string): Promise<{ join_pending?: boolean; clan_id?: string; channel_id?: string }> => ({ join_pending: true }));
const mockGetInvite = jest.fn(
	async (
		_inviteId: string
	): Promise<{ clan_id: string; channel_id?: string; channel_label?: string; clan_name: string; member_count: number; clan_logo: string }> => ({
		clan_id: 'clan',
		clan_name: 'New Clan',
		member_count: 12,
		clan_logo: 'https://cdn.mezon.ai/clan.png'
	})
);
const mockSetData = jest.fn();
const mockClearOgpData = jest.fn();
const mockFetchClans = jest.fn((args: unknown) => ({ type: 'fetchClans', args }));
const mockChatInviteUtils = jest.requireActual('../../../../../utils/src/lib/utils/chatInviteData') as {
	acceptedInvitePath: (invite: unknown, accepted: unknown, publicWelcomeChannelId?: string | null) => string;
};
const mockResolveAcceptedInvitePath = jest.fn((args: { invite: unknown; accepted: unknown }) => ({
	unwrap: async () => mockChatInviteUtils.acceptedInvitePath(args.invite, args.accepted, mockPublicWelcomeChannelId)
}));
const mockNavigate = jest.fn();
const mockInviteProfile = jest.fn<(...args: unknown[]) => { id: string; display_name: string; avatar_url: string } | undefined>();
const mockDispatch = (action: unknown) => action;
const mockTranslate = (key: string, opts?: { count: number }) => (opts?.count ? `${opts.count} members` : key);

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockJoin }) }), { virtual: true });
jest.mock('../../../../../store/src/lib/invite/linkInviteApi', () => ({
	fetchLinkInviteById: (inviteId: string) => mockGetInvite(inviteId)
}));
const mockEnsureCdnSignature = jest.fn(async () => '1791271179-mock%3D');

jest.mock(
	'@mezon/store',
	() => ({
		...jest.requireActual<object>('../../../../../store/src/lib/messages/ogpPreview'),
		clansActions: { fetchClans: (args: unknown) => mockFetchClans(args) },
		ensureCdnSignature: (...args: unknown[]) => mockEnsureCdnSignature(...(args as [])),
		getStore: () => ({ getState: () => ({}) }),
		selectOgpPreview: () => mockLink,
		selectInviteProfile: (...args: unknown[]) => mockInviteProfile(...args),
		selectCurrentChannelId: () => mockCurrentChannelId,
		selectCurrentDmId: () => '',
		useAppDispatch: () => mockDispatch,
		resolveAcceptedInvitePath: (args: { invite: unknown; accepted: unknown }) => mockResolveAcceptedInvitePath(args),
		referencesActions: { setOgpData: (data: unknown) => mockSetData(data), clearOgpData: () => mockClearOgpData() }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/chatInviteData'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/urlSanitization'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/cdnSignature'),
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		isTikTokLink: () => false,
		isYouTubeLink: () => false
	}),
	{ virtual: true }
);
jest.mock('@mezon/assets', () => ({ mezonAppIcon: '/mezon.png' }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({ useLocation: () => mockLocation, useNavigate: () => mockNavigate }));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: mockTranslate })
}));
jest.mock('react-toastify', () => ({ toast: { info: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('../ProfileBadges', () => ({
	UserAvatarFrame: ({ children, userId }: { children: ReactNode; userId?: string }) => <div data-frame={userId}>{children}</div>,
	ProNameBadge: ({ userId }: { userId: string }) => <span>badge-{userId}</span>
}));
jest.mock('../SettingAccount/DottedQrCode', () => ({
	DottedQrCode: ({ value, label }: { value: string; label: string }) => <svg aria-label={label} data-value={value} />
}));

describe('QR previews in the message composer', () => {
	afterEach(() => {
		cleanup();
		mockInviteProfile.mockReset();
		mockPublicWelcomeChannelId = null;
		mockLink.channel_id = 'channel';
		mockCurrentChannelId = 'channel';
		mockLocation = { pathname: '/chat/clans/1/channels/channel', search: '' };
		jest.clearAllMocks();
	});

	it('creates preview metadata immediately from the pasted profile URL', () => {
		const profile = { id: '123', name: 'Minh Anh', avatar: 'https://cdn.mezon.ai/anh.png' };
		mockLink.url = buildProfileQrUrl('https://mezon.ai', 'minh.anh', profile);
		render(<PreviewOgp />);
		expect(screen.getByText('@minh.anh')).toBeTruthy();
		expect(screen.getByLabelText('qr_profile').getAttribute('data-value')).toBe(mockLink.url);
		expect(mockSetData).toHaveBeenCalledWith({
			...mockLink,
			title: profile.name,
			image: profile.avatar,
			description: '@minh.anh',
			type: 'profile'
		});
	});

	it('does not load or send an external avatar or render an unverified badge or frame', () => {
		mockLink.url = buildProfileQrUrl('https://mezon.ai', 'alice', { id: 'other', name: 'Alice', avatar: 'https://external.test/pixel' });
		render(<PreviewOgp />);
		expect(mockInviteProfile).toHaveBeenCalledWith(expect.anything(), 'alice', 'other');
		expect(screen.queryByText('badge-other')).toBeNull();
		expect(document.querySelector('[data-frame]')).toBeNull();
		expect(screen.getAllByRole('img').map((img) => img.getAttribute('src'))).toEqual(['/mezon.png']);
		expect(mockSetData).toHaveBeenCalledWith(expect.objectContaining({ image: '' }));
	});

	it('uses the matching stored profile for the name, avatar, badge and frame', () => {
		mockLink.url = buildProfileQrUrl('https://mezon.ai', 'alice', { id: '42', name: 'Old name', avatar: '' });
		mockInviteProfile.mockReturnValue({ id: '42', display_name: 'Alice', avatar_url: 'https://profile.mezon.ai/alice.png' });
		render(<PreviewOgp />);
		expect(screen.getByText('badge-42')).toBeTruthy();
		expect(document.querySelector('[data-frame="42"]')).toBeTruthy();
		expect(screen.getByAltText('Alice').getAttribute('src')).toBe('https://profile.mezon.ai/alice.png');
	});

	it('uses the original clan link in the QR and the bare invite ID for lookup and join', async () => {
		const inviteId = '1234567890123456789';
		const url = `https://mezon.ai/invite/${inviteId}`;
		mockLink.url = buildClanQrShareUrl(url);
		render(<PreviewOgp />);
		expect((await screen.findByLabelText('modal.clanInvite')).getAttribute('data-value')).toBe(url);
		expect(screen.getByText('New Clan')).toBeTruthy();
		expect(screen.getByText('12 members')).toBeTruthy();
		expect(mockGetInvite).toHaveBeenCalledWith(inviteId);
		expect(mockSetData).toHaveBeenCalledWith(expect.objectContaining({ url: mockLink.url, clan_id: 'clan', member_count: 12 }));
		fireEvent.click(screen.getByText('join'));
		expect(await screen.findByText('requestSent')).toBeTruthy();
		expect(mockJoin).toHaveBeenCalledWith(inviteId);
	});

	it('navigates to public welcome channel when joining a clan invite with channel_id "0" and public welcome', async () => {
		mockPublicWelcomeChannelId = '99';
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '0' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan/channels/99'));
	});

	it('navigates to member-safety when joining a clan invite with channel_id "0" and no public welcome', async () => {
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '0' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan/member-safety'));
	});

	it('navigates to channel when joining a private channel invite', async () => {
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockGetInvite.mockResolvedValueOnce({
			clan_id: 'clan',
			channel_id: '77',
			channel_label: '',
			clan_name: 'New Clan',
			member_count: 12,
			clan_logo: 'https://cdn.mezon.ai/clan.png'
		});
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '77' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan/channels/77'));
	});

	it('resolves legacy public-channel invites through the clan welcome-channel rule', async () => {
		mockPublicWelcomeChannelId = '99';
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockGetInvite.mockResolvedValueOnce({
			clan_id: 'clan',
			channel_id: '77',
			channel_label: 'general',
			clan_name: 'New Clan',
			member_count: 12,
			clan_logo: 'https://cdn.mezon.ai/clan.png'
		});
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '77' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan/channels/99'));
	});

	it('navigates to member-safety when joining a legacy public-channel invite and welcome is private', async () => {
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockGetInvite.mockResolvedValueOnce({
			clan_id: 'clan',
			channel_id: '77',
			channel_label: 'general',
			clan_name: 'New Clan',
			member_count: 12,
			clan_logo: 'https://cdn.mezon.ai/clan.png'
		});
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '77' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/clan/member-safety'));
	});

	it('does not navigate when clan_id is "0"', async () => {
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockResolvedValueOnce({ clan_id: '0', channel_id: '0' });
		render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await screen.findByText('New Clan');
		await waitFor(() => expect(mockJoin).toHaveBeenCalledWith(inviteId));
		await Promise.resolve();
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it('does not navigate when unmounted while resolveAcceptedInvitePath is pending', async () => {
		let resolvePath: (path: string) => void = () => undefined;
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '0' });
		mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				})
		}));

		const { unmount } = render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await waitFor(() => expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1));

		unmount();
		await act(async () => {
			resolvePath('/chat/clans/clan/channels/99');
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockClearOgpData).not.toHaveBeenCalled();
	});

	it('does not navigate when switching to another chat while resolveAcceptedInvitePath is pending', async () => {
		let resolvePath: (path: string) => void = () => undefined;
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockResolvedValueOnce({ clan_id: 'clan', channel_id: '0' });
		mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
			unwrap: () =>
				new Promise<string>((resolve) => {
					resolvePath = resolve;
				})
		}));

		const { rerender } = render(<PreviewOgp contextId="channel" />);
		fireEvent.click(await screen.findByText('join'));
		await waitFor(() => expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1));

		mockCurrentChannelId = 'other-channel';
		mockLocation = { pathname: '/chat/clans/1/channels/other-channel', search: '' };
		rerender(<PreviewOgp contextId="other-channel" />);

		await act(async () => {
			resolvePath('/chat/clans/clan/channels/99');
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockClearOgpData).not.toHaveBeenCalled();
	});

	it('refreshes clans without navigating when unmounted while inviteUser is pending', async () => {
		let resolveJoin: (value: { clan_id: string; channel_id: string }) => void = () => undefined;
		const inviteId = '1234567890123456789';
		mockLink.url = `https://mezon.ai/invite/${inviteId}`;
		mockJoin.mockImplementationOnce(
			() =>
				new Promise<{ clan_id: string; channel_id: string }>((resolve) => {
					resolveJoin = resolve;
				})
		);

		const { unmount } = render(<PreviewOgp />);
		fireEvent.click(await screen.findByText('join'));
		await waitFor(() => expect(mockJoin).toHaveBeenCalledWith(inviteId));

		unmount();
		await act(async () => {
			resolveJoin({ clan_id: 'clan', channel_id: '0' });
			await Promise.resolve();
			await Promise.resolve();
		});

		await waitFor(() => expect(mockFetchClans).toHaveBeenCalledWith({ noCache: true }));
		expect(mockResolveAcceptedInvitePath).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
	});
});
