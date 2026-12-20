/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { buildClanQrShareUrl, buildProfileQrUrl } from '@mezon/utils';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import PreviewOgp from './PreviewOgp';

const mockLink = { url: '', index: 0, channel_id: 'channel' };
const mockJoin = jest.fn(async (_id: string) => ({ join_pending: true }));
const mockGetInvite = jest.fn((_args: { inviteId: string }) => ({
	meta: { requestStatus: 'fulfilled' },
	payload: { clan_id: 'clan', clan_name: 'New Clan', member_count: 12, clan_logo: 'https://cdn.mezon.ai/clan.png' }
}));
const mockSetData = jest.fn();
const mockInviteProfile = jest.fn<(...args: unknown[]) => { id: string; display_name: string; avatar_url: string } | undefined>();
const mockDispatch = (action: unknown) => action;
const mockFetchBanner = jest.fn();
const mockTranslate = (key: string, opts?: { count: number }) => (opts?.count ? `${opts.count} members` : key);

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockJoin }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		selectOgpPreview: () => mockLink,
		selectInviteProfile: (...args: unknown[]) => mockInviteProfile(...args),
		selectCurrentChannelId: () => mockLink.channel_id,
		selectCurrentDmId: () => '',
		useAppDispatch: () => mockDispatch,
		inviteActions: { getLinkInvite: (args: { inviteId: string }) => mockGetInvite(args) },
		referencesActions: { setOgpData: (data: unknown) => mockSetData(data), clearOgpData: jest.fn() }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/chatInviteData'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/urlSanitization'),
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
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: mockTranslate })
}));
jest.mock('react-toastify', () => ({ toast: { info: jest.fn() } }));
jest.mock('../../hooks', () => ({ useFetchClanBanner: () => ({ fetchClanBannerById: mockFetchBanner }) }));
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
		expect(mockGetInvite).toHaveBeenCalledWith({ inviteId });
		expect(mockSetData).toHaveBeenCalledWith(expect.objectContaining({ url: mockLink.url, clan_id: 'clan', member_count: 12 }));
		fireEvent.click(screen.getByText('join'));
		expect(await screen.findByText('requestSent')).toBeTruthy();
		expect(mockJoin).toHaveBeenCalledWith(inviteId);
	});
});
