/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type * as NodeUtil from 'node:util';
import type { ReactNode } from 'react';
import InvitesChannel from '../ChannelSetting/Component/InvitesChannel';
import { buildDottedQrDataUrl } from '../SettingAccount/DottedQrCode';
import QrProfile from '../SettingAccount/QrProfile';
import ModalInvite from './modalInvite';

if (!globalThis.TextEncoder) {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
}

type MockInviteResponse = {
	invite_link?: string;
	id?: string;
	short_url?: string;
	expiry_time_seconds?: number;
};

const mockWriteText = jest.fn(async (_url: string) => undefined);
const mockLoadPngBlob = jest.fn<(url: string) => Promise<Blob | null>>();
const mockProfile = { user: { id: '123', username: 'alice', display_name: 'Alice' }, short_url: '' };
const mockClan = { id: '123', clan_name: 'Mezon Community', logo: '/clan.png' };
const mockCreateInvite = jest.fn<() => Promise<MockInviteResponse>>(async () => ({ invite_link: 'abc-123' }));
const mockDispatch = jest.fn();
const mockSetOgpData = jest.fn();
let mockMembersCount = 128;
let mockListMemberInviteProps: {
	url?: string;
	inviteOgp?: unknown;
	includeClanMembers?: boolean;
	inviteQrBlob?: () => Promise<Blob | null>;
} | null = null;

jest.mock(
	'.',
	() =>
		function MockListMemberInvite(props: {
			url?: string;
			inviteOgp?: unknown;
			includeClanMembers?: boolean;
			inviteQrBlob?: () => Promise<Blob | null>;
		}) {
			mockListMemberInviteProps = props;
			return null;
		}
);
jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userProfile: mockProfile }),
		useInvite: () => ({ createLinkInviteUser: mockCreateInvite }),
		useEscapeKeyClose: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		getStore: () => ({ getState: () => ({}) }),
		selectCurrentClan: () => mockClan,
		selectCurrentClanId: () => mockClan.id,
		selectMembersClanCount: () => mockMembersCount,
		referencesActions: { setOgpData: (...args: unknown[]) => mockSetOgpData(...args) }
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('react-i18next', () => {
	const t = (key: string, opts?: { count?: number; target?: string; time?: string }) => {
		if (opts?.count) return `${opts.count} members`;
		if (opts?.target !== undefined) return `${key}:${opts.target}`;
		if (opts?.time !== undefined) return `${key}:${opts.time}`;
		return key;
	};
	return { useTranslation: () => ({ t, i18n: { language: 'en-US' } }) };
});
jest.mock('@mezon/assets', () => ({ mezonAppIcon: '/mezon.png' }), { virtual: true });
jest.mock('@mezon/themes', () => ({ useTheme: () => ({ currentTheme: 'dark' }) }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Button: 'button', MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/chatInviteData'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/urlSanitization'),
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		loadPngBlob: (url: string) => mockLoadPngBlob(url)
	}),
	{ virtual: true }
);
jest.mock('../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children: ReactNode }) => children,
	ProNameBadge: () => <span>PRO</span>
}));
const mockQr = jest.fn(({ value, label }: { value: string; label: string }) => <svg aria-label={label} data-value={value} />);
jest.mock('../SettingAccount/DottedQrCode', () => ({
	DottedQrCode: (props: { value: string; label: string }) => mockQr(props),
	buildDottedQrDataUrl: jest.requireActual<{ buildDottedQrDataUrl: typeof buildDottedQrDataUrl }>('../SettingAccount/DottedQrCode')
		.buildDottedQrDataUrl
}));

describe('Profile and clan QR sharing', () => {
	beforeEach(() => {
		Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mockWriteText } });
	});

	const copyLink = async (expected: string) => {
		expect(screen.queryByLabelText('qrProfile.customizeLogo')).toBeNull();
		expect(document.querySelector('input[type=file]')).toBeNull();
		expect(screen.getByTitle('qrProfile.copyImage')).toBeTruthy();
		expect(screen.getByTitle('qrProfile.download')).toBeTruthy();
		fireEvent.click(screen.getByTitle('qrProfile.copyLink'));
		await screen.findByText('qrProfile.copiedLink');
		expect(mockWriteText).toHaveBeenLastCalledWith(expected);
	};

	afterEach(() => {
		cleanup();
		mockProfile.short_url = '';
		mockCreateInvite.mockClear();
		mockWriteText.mockClear();
		mockLoadPngBlob.mockReset();
		Reflect.deleteProperty(window, 'isSecureContext');
		Reflect.deleteProperty(navigator, 'clipboard');
		mockDispatch.mockClear();
		mockSetOgpData.mockClear();
		mockListMemberInviteProps = null;
		mockMembersCount = 128;
	});

	it('copies the profile QR URL without offering logo customization', async () => {
		render(<QrProfile onClose={jest.fn()} />);
		const url = screen.getByLabelText('qr_profile').getAttribute('data-value') as string;
		expect(url).toMatch(/^https:\/\/mezon\.ai\/chat\/alice\?data=/);
		await copyLink(url);
	});

	it.each(['https://s.mezon.ai/AbC', 'https://mzlk.me/AbC'])('uses mzlk.me only for the profile QR given %s', async (url) => {
		mockProfile.short_url = url;
		render(<QrProfile onClose={jest.fn()} />);
		expect(screen.getByLabelText('qr_profile').getAttribute('data-value')).toBe('https://mzlk.me/AbC');
		await copyLink('https://s.mezon.ai/AbC');
	});

	it.each(['https://s.mezon.ai/Clan42', 'https://mzlk.me/Clan42'])('uses mzlk.me only for the clan QR given %s', async (url) => {
		const shortUrl = 'https://s.mezon.ai/Clan42';
		mockCreateInvite.mockResolvedValueOnce({ invite_link: '123', short_url: url });
		render(<ModalInvite open onClose={jest.fn()} />);
		await screen.findByDisplayValue(shortUrl);
		expect(mockListMemberInviteProps?.url).toBe(shortUrl);
		fireEvent.click(screen.getByRole('button', { name: 'buttons.copy' }));
		await screen.findByText('buttons.copied');
		expect(mockWriteText).toHaveBeenCalledWith(shortUrl);
		mockWriteText.mockClear();
		fireEvent.click(screen.getByRole('button', { name: 'buttons.copyQR' }));
		expect(screen.getByLabelText('invitation:modal.clanInvite').getAttribute('data-value')).toBe('https://mzlk.me/Clan42');
		await copyLink(shortUrl);
	});

	it('uses the existing invite link and displays the clan image and Mezon logo separately', async () => {
		mockCreateInvite.mockResolvedValueOnce({ invite_link: '1234567890123456789' });
		render(<ModalInvite open onClose={jest.fn()} />);
		const openQr = screen.getByRole<HTMLButtonElement>('button', { name: 'buttons.copyQR' });
		expect(openQr.disabled).toBe(true);
		const url = `${window.location.origin}/invite/1234567890123456789`;
		await screen.findByDisplayValue(url);
		fireEvent.click(openQr);

		expect(screen.getByRole('heading').textContent).toBe(mockClan.clan_name);
		expect(screen.getByText('128 members')).toBeTruthy();
		expect(screen.queryByText('PRO')).toBeNull();
		expect(screen.getByAltText(mockClan.clan_name).getAttribute('src')).toBe(mockClan.logo);
		expect(screen.getByAltText('Mezon').getAttribute('src')).toBe('/mezon.png');
		expect(screen.getByLabelText('invitation:modal.clanInvite').getAttribute('data-value')).toBe(url);

		await copyLink(`${url}?qr=1`);
		fireEvent.click(screen.getByLabelText('qrProfile.close'));
		expect(screen.getByDisplayValue(url)).toBeTruthy();
		expect(mockCreateInvite).toHaveBeenCalledTimes(1);
		expect(mockCreateInvite).toHaveBeenCalledWith('123', '0', 10);
	});

	it('keeps private room invitations separate from the clan QR', () => {
		render(<ModalInvite open onClose={jest.fn()} isInviteExternalCalling privateRoomLink="private-room" />);
		expect(screen.getByDisplayValue('private-room')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'buttons.copyQR' })).toBeNull();
		expect(mockCreateInvite).not.toHaveBeenCalled();
	});

	it('builds a standalone SVG data URL with hyphenated stroke attributes and a white quiet zone', () => {
		const dataUrl = buildDottedQrDataUrl('https://mzlk.me/Room1', { size: 512, margin: 4, level: 'M' });
		expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
		const svg = decodeURIComponent(dataUrl.slice('data:image/svg+xml;charset=utf-8,'.length));
		expect(svg).toContain('width="512" height="512"');
		expect(svg).toContain('stroke-width="1.05"');
		expect(svg).toContain('stroke-linecap="round"');
		expect(svg).toContain('stroke-width="1"');
		expect(svg).toContain('x="-4" y="-4"');
		expect(svg).toContain('fill="#fff"');
		expect(svg).not.toContain('strokeWidth');
		expect(svg).not.toContain('strokeLinecap');
		expect(svg).not.toContain('aria-label');
	});

	it('keeps Copy Link box, converts short link to mzlk.me, caches resolved QR blob, and evicts null for retry in sendInviteAsQr mode', async () => {
		const qrBlob = new Blob(['qr-png'], { type: 'image/png' });
		render(<ModalInvite open onClose={jest.fn()} isInviteExternalCalling privateRoomLink="https://s.mezon.ai/Room1" sendInviteAsQr />);

		expect(screen.getByDisplayValue('https://s.mezon.ai/Room1')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'buttons.copy' }));
		await screen.findByText('buttons.copied');
		expect(mockWriteText).toHaveBeenCalledWith('https://s.mezon.ai/Room1');
		expect(mockCreateInvite).not.toHaveBeenCalled();

		const getQrBlob = mockListMemberInviteProps?.inviteQrBlob;
		expect(typeof getQrBlob).toBe('function');

		// First attempt fails (returns null) -> cache must evict so next call retries.
		mockLoadPngBlob.mockResolvedValueOnce(null);
		expect(await getQrBlob?.()).toBeNull();
		expect(mockLoadPngBlob).toHaveBeenCalledTimes(1);
		expect(mockLoadPngBlob).toHaveBeenLastCalledWith(buildDottedQrDataUrl('https://mzlk.me/Room1', { size: 512, margin: 4, level: 'M' }));

		// Second attempt succeeds -> subsequent call must reuse cached promise.
		mockLoadPngBlob.mockResolvedValueOnce(qrBlob);
		expect(await getQrBlob?.()).toBe(qrBlob);
		expect(await getQrBlob?.()).toBe(qrBlob);
		expect(mockLoadPngBlob).toHaveBeenCalledTimes(2);
	});

	it('creates a private channel invite using short_url, skips welcome lookup and global OGP, and displays exact expiry', async () => {
		const expiryTimeSeconds = 1766000123;
		const expectedFormattedTime = new Date(expiryTimeSeconds * 1000).toLocaleString('en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		});
		mockCreateInvite.mockResolvedValueOnce({
			invite_link: 'priv-code',
			short_url: 'https://mezon.ai/s/priv',
			expiry_time_seconds: expiryTimeSeconds
		});

		render(<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: '123', channelId: 'priv-99', name: 'secret-ops' }} />);

		expect(screen.getByText('modal.title:#secret-ops')).toBeTruthy();
		await screen.findByDisplayValue('https://mezon.ai/s/priv');
		expect(mockCreateInvite).toHaveBeenCalledWith('123', 'priv-99', 10);
		expect(mockSetOgpData).not.toHaveBeenCalled();
		expect(mockListMemberInviteProps?.url).toBe('https://mezon.ai/s/priv');
		expect(mockListMemberInviteProps?.inviteOgp).toEqual({
			url: `${window.location.origin}/invite/priv-code`,
			image: mockClan.logo,
			banner: '',
			member_count: 128,
			clan_id: '123',
			is_community: undefined,
			type: 'invite',
			title: mockClan.clan_name,
			index: 0
		});
		expect(screen.getByText(`modal.expiresAt:${expectedFormattedTime}`)).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: 'buttons.copyQR' }));
		expect(screen.getByLabelText('invitation:modal.clanInvite').getAttribute('data-value')).toBe('https://mezon.ai/s/priv');
		expect(screen.getByText(`invitation:modal.expiresAt:${expectedFormattedTime}`)).toBeTruthy();
		await copyLink('https://mezon.ai/s/priv');
	});

	it('falls back to encoded canonical invite link when short_url is unsafe or empty', async () => {
		mockCreateInvite.mockResolvedValueOnce({
			id: 'code/with?space',
			short_url: 'javascript:alert(1)'
		});

		render(<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: '123', channelId: 'priv-99', name: 'secret-ops' }} />);

		const expectedUrl = `${window.location.origin}/invite/code%2Fwith%3Fspace`;
		await screen.findByDisplayValue(expectedUrl);
		expect(mockListMemberInviteProps?.url).toBe(expectedUrl);
	});

	it('shows error, disables actions, and prevents stale links on rejection, race, or clan mismatch', async () => {
		let resolveSlow: ((value: MockInviteResponse) => void) | undefined;
		mockCreateInvite.mockImplementationOnce(
			() =>
				new Promise<MockInviteResponse>((resolve) => {
					resolveSlow = resolve;
				})
		);

		const { rerender } = render(
			<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: '123', channelId: 'priv-1', name: 'first-secret' }} />
		);

		mockCreateInvite.mockRejectedValueOnce(new Error('denied'));
		rerender(<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: '123', channelId: 'priv-2', name: 'second-secret' }} />);

		await screen.findByRole('alert');
		expect(screen.getByRole('alert').textContent).toBe('errors.createInviteLink');
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'buttons.copy' }).disabled).toBe(true);
		expect(screen.getByRole<HTMLButtonElement>('button', { name: 'buttons.copyQR' }).disabled).toBe(true);
		expect(mockListMemberInviteProps?.url).toBe('');
		expect(mockListMemberInviteProps?.inviteOgp).toBeNull();

		resolveSlow?.({ invite_link: 'stale-code', short_url: 'https://mezon.ai/s/stale' });
		await Promise.resolve();
		expect(screen.queryByDisplayValue('https://mezon.ai/s/stale')).toBeNull();
		expect(mockListMemberInviteProps?.url).toBe('');

		mockCreateInvite.mockClear();
		rerender(
			<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: 'other-clan', channelId: 'priv-2', name: 'second-secret' }} />
		);
		expect(screen.getByRole('alert').textContent).toBe('errors.createInviteLink');
		expect(mockCreateInvite).not.toHaveBeenCalled();
	});

	it('always passes channel 0 for generic clan invite without welcome channel lookup and omits expiry timestamp', async () => {
		render(<ModalInvite open onClose={jest.fn()} />);

		const url = `${window.location.origin}/invite/abc-123`;
		await screen.findByDisplayValue(url);
		expect(mockCreateInvite).toHaveBeenCalledWith('123', '0', 10);
		expect(mockListMemberInviteProps?.includeClanMembers).toBe(false);
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockSetOgpData).toHaveBeenCalledWith(expect.objectContaining({ clan_id: '123', channel_id: '0' }));
		expect(screen.queryByText(/modal\.expiresAt/)).toBeNull();
	});

	it('sends the roster total as the member count', async () => {
		mockMembersCount = 127;
		render(<ModalInvite open onClose={jest.fn()} />);

		await screen.findByDisplayValue(`${window.location.origin}/invite/abc-123`);
		expect(mockSetOgpData).toHaveBeenCalledWith(expect.objectContaining({ member_count: 127 }));
		expect(mockListMemberInviteProps?.inviteOgp).toEqual(expect.objectContaining({ member_count: 127 }));
	});

	it('keeps clan and private-channel invites isolated even when preparedInvite is mismatched or channelId is invalid', async () => {
		// Clan invite ignores a private-channel preparedInvite and still fetches channel 0.
		mockCreateInvite.mockResolvedValueOnce({ invite_link: 'clan-only' });
		const { rerender, unmount } = render(
			<ModalInvite
				open
				onClose={jest.fn()}
				preparedInvite={{ clanId: '123', targetChannelId: 'priv-99', shareUrl: 'https://mezon.ai/invite/priv-leak' }}
			/>
		);
		await screen.findByDisplayValue(`${window.location.origin}/invite/clan-only`);
		expect(mockCreateInvite).toHaveBeenCalledWith('123', '0', 10);
		expect(mockListMemberInviteProps?.includeClanMembers).toBe(false);

		// Private channel invite ignores a clan preparedInvite and fetches the private channel ID.
		mockCreateInvite.mockClear();
		mockCreateInvite.mockResolvedValueOnce({
			invite_link: 'priv-only',
			short_url: 'https://mezon.ai/s/priv-only',
			expiry_time_seconds: 1766000123
		});
		rerender(
			<ModalInvite
				open
				onClose={jest.fn()}
				privateChannelTarget={{ clanId: '123', channelId: 'priv-99', name: 'secret-ops' }}
				preparedInvite={{ clanId: '123', targetChannelId: null, shareUrl: 'https://mezon.ai/invite/clan-leak' }}
			/>
		);
		await screen.findByDisplayValue('https://mezon.ai/s/priv-only');
		expect(mockCreateInvite).toHaveBeenCalledWith('123', 'priv-99', 10);
		expect(mockListMemberInviteProps?.includeClanMembers).toBe(true);

		// Private channel invite with channelId '0' fails closed instead of falling back to clan invite.
		mockCreateInvite.mockClear();
		rerender(<ModalInvite open onClose={jest.fn()} privateChannelTarget={{ clanId: '123', channelId: '0', name: 'invalid' }} />);
		expect(screen.getByRole('alert').textContent).toBe('errors.createInviteLink');
		expect(mockCreateInvite).not.toHaveBeenCalled();

		// Fresh modal mount with errored/empty preparedInvite ignores it and creates a fresh invite.
		unmount();
		mockCreateInvite.mockClear();
		mockCreateInvite.mockResolvedValueOnce({
			invite_link: 'priv-refetched',
			short_url: 'https://mezon.ai/s/priv-refetched',
			expiry_time_seconds: 1766000456
		});
		render(
			<ModalInvite
				open
				onClose={jest.fn()}
				privateChannelTarget={{ clanId: '123', channelId: 'priv-99', name: 'secret-ops' }}
				preparedInvite={{ clanId: '123', targetChannelId: 'priv-99', error: 'errors.createInviteLink' }}
			/>
		);
		await screen.findByDisplayValue('https://mezon.ai/s/priv-refetched');
		expect(mockCreateInvite).toHaveBeenCalledWith('123', 'priv-99', 10);
	});
});

describe('Private channel invite settings', () => {
	const target = { clanId: '123', channelId: '42', name: 'design' };
	afterEach(() => {
		cleanup();
		mockCreateInvite.mockClear();
	});
	it('uses the QR domain only for the code and reloads the invite on explicit refresh', async () => {
		const expiry = Math.floor(Date.now() / 1000) + 86400;
		const short = 'https://s.mezon.ai/t1';
		mockCreateInvite.mockResolvedValueOnce({ invite_link: '111', short_url: short, expiry_time_seconds: expiry });
		render(<InvitesChannel target={target} />);
		await screen.findByDisplayValue(short);
		expect(mockCreateInvite).toHaveBeenCalledWith('123', '42', 10);
		expect(screen.getByLabelText('invitation:modal.clanInvite', { selector: 'svg' }).getAttribute('data-value')).toBe('https://mzlk.me/t1');
		expect(screen.queryByRole('combobox')).toBeNull();
		fireEvent.click(screen.getByText('invitation:buttons.copyQR'));
		expect(screen.getAllByLabelText('invitation:modal.clanInvite', { selector: 'svg' }).map((qr) => qr.getAttribute('data-value'))).toEqual([
			'https://mzlk.me/t1',
			'https://mzlk.me/t1'
		]);
		expect(screen.getAllByText(/invitation:modal.expiresAt/)).toHaveLength(2);
		fireEvent.click(screen.getByLabelText('qrProfile.close'));
		fireEvent.click(screen.getByText('invitation:buttons.invite'));
		expect(mockListMemberInviteProps?.url).toBe(short);
		expect(mockCreateInvite).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByText('×'));
		let resolveRefresh: ((value: MockInviteResponse) => void) | undefined;
		mockCreateInvite.mockImplementationOnce(
			() =>
				new Promise<MockInviteResponse>((resolve) => {
					resolveRefresh = resolve;
				})
		);
		const refresh = screen.getByRole<HTMLButtonElement>('button', { name: 'common:refresh' });
		fireEvent.click(refresh);
		fireEvent.click(refresh);
		expect(refresh.disabled).toBe(true);
		expect(mockCreateInvite).toHaveBeenCalledTimes(2);
		expect(screen.queryByDisplayValue(short)).toBeNull();
		resolveRefresh?.({ invite_link: '222', short_url: 'https://mzlk.me/t2', expiry_time_seconds: expiry + 600 });
		await screen.findByDisplayValue('https://s.mezon.ai/t2');
		expect(screen.getByLabelText('invitation:modal.clanInvite', { selector: 'svg' }).getAttribute('data-value')).toBe('https://mzlk.me/t2');
	});
	it('does not expose an expired or denied link and allows retry', async () => {
		mockQr.mockClear();
		mockCreateInvite.mockResolvedValueOnce({ invite_link: 'old', expiry_time_seconds: Math.floor(Date.now() / 1000) - 10 });
		render(<InvitesChannel target={target} />);
		await screen.findByText('common:timeFormat.timeAgo.expired');
		expect(mockQr).not.toHaveBeenCalled();
		expect(screen.queryByRole('textbox')).toBeNull();
		mockCreateInvite.mockRejectedValueOnce(new Error('denied'));
		fireEvent.click(screen.getByText('common:refresh'));
		await screen.findByRole('alert');
		expect(screen.queryByRole('textbox')).toBeNull();
		fireEvent.click(screen.getByText('common:refresh'));
		await screen.findByDisplayValue(`${window.location.origin}/invite/abc-123`);
	});
});
