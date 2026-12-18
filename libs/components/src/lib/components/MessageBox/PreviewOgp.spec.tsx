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
const mockDispatch = (action: unknown) => action;
const mockFetchBanner = jest.fn();
const mockTranslate = (key: string, opts?: { count: number }) => (opts?.count ? `${opts.count} members` : key);

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockJoin }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		selectOgpPreview: () => mockLink,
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
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: mockTranslate })
}));
jest.mock('react-toastify', () => ({ toast: { info: jest.fn() } }));
jest.mock('../../hooks', () => ({ useFetchClanBanner: () => ({ fetchClanBannerById: mockFetchBanner }) }));
jest.mock('../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children: ReactNode }) => children,
	ProNameBadge: () => null
}));
jest.mock('../SettingAccount/DottedQrCode', () => ({
	DottedQrCode: ({ value, label }: { value: string; label: string }) => <svg aria-label={label} data-value={value} />
}));

describe('QR previews in the message composer', () => {
	afterEach(() => {
		cleanup();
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
