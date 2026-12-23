/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { copyImageToClipboard, downloadBlob, loadPngBlob } from '@mezon/utils';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Ref } from 'react';
import { toast } from 'react-toastify';
import { DiscoverProvider } from '../../context/DiscoverContext';
import { JoinClanModal, ShareClanModal } from './ClanInviteModals';
import * as communityUtils from './communityUtils';

type Invite = { clan_id?: string; expiry_time_seconds?: number; short_url?: string };
const mockGetLinkInvite = jest.fn<(inviteId: string) => Promise<Invite>>();

jest.mock(
	'mezon-js',
	() => ({
		Client: jest.fn().mockImplementation(() => ({ getLinkInvite: mockGetLinkInvite }))
	}),
	{ virtual: true }
);
jest.mock('@mezon/store', () => ({ parseHashtags: () => [] }), { virtual: true });
jest.mock(
	'@mezon/components',
	() => ({
		DottedQrCode: ({ value, svgRef, label }: { value: string; svgRef?: Ref<SVGSVGElement>; label: string }) => (
			<svg role="img" aria-label={label} ref={svgRef} data-url={value} />
		)
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, SpinningIcon: () => null, MzIcons16: {}, MzIcons20: {}, MzIcons24: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/urlSanitization'),
		copyImageToClipboard: jest.fn(),
		loadPngBlob: jest.fn(),
		downloadBlob: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../../constants/constants', () => ({ NAVIGATION_LINKS: { HOME: { url: 'https://mezon.ai' } } }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('react-router-dom', () => ({
	useLocation: () => ({ pathname: '/clans/clan-1' }),
	useSearchParams: () => [new URLSearchParams(), jest.fn()]
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const modal = (open = true, inviteId = 'invite-1', clanId = 'clan-1') => (
	<DiscoverProvider>
		<JoinClanModal
			open={open}
			clan={{ clan_id: clanId, invite_id: inviteId, clan_name: 'Mezon Clan', short_url: 'mezon-clan' }}
			onClose={jest.fn()}
		/>
	</DiscoverProvider>
);

const expectJoinOptionsHidden = () => {
	expect(screen.queryByRole('img')).toBeNull();
	expect(screen.queryByRole('button', { name: 'joinNow' })).toBeNull();
};

afterEach(() => {
	mockGetLinkInvite.mockReset();
	jest.clearAllMocks();
	jest.restoreAllMocks();
});

describe('ShareClanModal', () => {
	const clan = { clan_id: 'clan-1', clan_name: 'Mezon Clan', short_url: 'mezon-clan', invite_id: 'invite-1' };
	const shortUrl = 'https://s.mezon.ai/AbC';
	const qrUrl = 'https://mzlk.me/AbC';
	const inviteUrl = 'https://mezon.ai/invite/invite-1';
	const shareModal = (target: communityUtils.DiscoverClan = clan, open = true) => (
		<DiscoverProvider>
			<ShareClanModal open={open} clan={target} onClose={jest.fn()} />
		</DiscoverProvider>
	);
	const revealShareUrl = async (url: string, expectedQrUrl = url) => {
		expect((await screen.findByRole('img')).getAttribute('data-url')).toBe(expectedQrUrl);
		expect(screen.queryByText(url)).toBeNull();
		expect(screen.queryByRole('button', { name: 'shareModal.copyLink' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.showLink' }));
		expect(screen.getByText(url)).toBeTruthy();
	};

	beforeEach(() => {
		mockGetLinkInvite.mockResolvedValue({ clan_id: clan.clan_id, short_url: shortUrl });
	});

	it('loads the short invite URL on open and shows the scan hint and QR actions first', async () => {
		const { rerender } = render(shareModal(clan, false));
		expect(mockGetLinkInvite).not.toHaveBeenCalled();
		rerender(shareModal());
		expect(mockGetLinkInvite).toHaveBeenCalledWith(clan.invite_id);
		expect(screen.queryByRole('img')).toBeNull();
		expect(screen.queryByRole('button', { name: 'shareModal.copyLink' })).toBeNull();
		await screen.findByText('shareModal.scanHint');
		for (const name of ['shareModal.copyQr', 'shareModal.downloadQr']) {
			const button = screen.getByRole('button', { name });
			expect(button.getAttribute('title')).toBe(name);
			expect(button.textContent).toBe('');
		}
		expect(screen.queryByRole('link')).toBeNull();
		await revealShareUrl(shortUrl, qrUrl);
	});

	it('reveals the link without copying it, hides it again and resets on reopen', async () => {
		const copyText = jest.spyOn(communityUtils, 'copyText').mockResolvedValue(true);
		const { rerender } = render(shareModal());
		const toggle = await screen.findByRole('button', { name: 'shareModal.showLink' });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await revealShareUrl(shortUrl, qrUrl);
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByRole('button', { name: 'shareModal.copyLink' })).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.hideLink' }));
		await revealShareUrl(shortUrl, qrUrl);
		expect(copyText).not.toHaveBeenCalled();
		rerender(shareModal(clan, false));
		rerender(shareModal());
		expect(screen.getByRole('img').getAttribute('data-url')).toBe(qrUrl);
		expect(screen.queryByText(shortUrl)).toBeNull();
		expect(screen.queryByRole('button', { name: 'shareModal.copyLink' })).toBeNull();
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(1);
	});

	it.each([
		{ clan_id: clan.clan_id },
		{ clan_id: clan.clan_id, short_url: 'mezon-clan' },
		{ clan_id: clan.clan_id, short_url: 'https://user@s.mezon.ai/AbC' },
		{ clan_id: 'another-clan', short_url: shortUrl },
		{ clan_id: clan.clan_id, short_url: shortUrl, expiry_time_seconds: 1 }
	])('falls back to the invite ID when the short URL is missing or unusable: %j', async (invite) => {
		mockGetLinkInvite.mockResolvedValueOnce(invite);
		render(shareModal());
		await revealShareUrl(inviteUrl);
	});

	it('copies the regular invite link when the lookup fails and retries on reopen', async () => {
		mockGetLinkInvite.mockRejectedValueOnce({ status: 500 });
		const copyText = jest.spyOn(communityUtils, 'copyText').mockResolvedValueOnce(true);
		const { rerender } = render(shareModal());
		await revealShareUrl(inviteUrl);
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyLink' }));
		expect(copyText).toHaveBeenCalledWith(inviteUrl);
		rerender(shareModal(clan, false));
		rerender(shareModal());
		await revealShareUrl(shortUrl, qrUrl);
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(2);
	});

	it('uses the clan page without a lookup only when there is no invite ID', async () => {
		const { rerender } = render(shareModal({ ...clan, invite_id: '0' }));
		await revealShareUrl('https://mezon.ai/clans/mezon-clan');
		rerender(shareModal({ clan_id: 'clan-2' }));
		await revealShareUrl('https://mezon.ai/clans/clan-2');
		expect(mockGetLinkInvite).not.toHaveBeenCalled();
	});

	it('uses the same short QR for Join and Share, keeping the full link for Join Now', async () => {
		const open = jest.spyOn(window, 'open').mockReturnValue(null);
		const { rerender } = render(modal());
		expect((await screen.findByRole('img')).getAttribute('data-url')).toBe(qrUrl);
		fireEvent.click(screen.getByRole('button', { name: 'joinNow' }));
		expect(open).toHaveBeenCalledWith(inviteUrl, '_blank', 'noopener,noreferrer');
		rerender(shareModal());
		await revealShareUrl(shortUrl, qrUrl);
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(1);

		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: clan.clan_id, short_url: 'https://s.mezon.ai/new' });
		rerender(shareModal({ ...clan, invite_id: 'invite-2' }));
		expect(screen.queryByRole('img')).toBeNull();
		await revealShareUrl('https://s.mezon.ai/new', 'https://mzlk.me/new');
		expect(mockGetLinkInvite).toHaveBeenLastCalledWith('invite-2');
	});

	it.each([shortUrl, qrUrl])('copies the QR with mzlk.me and the text with s.mezon.ai given %s', async (url) => {
		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: clan.clan_id, short_url: url });
		jest.mocked(copyImageToClipboard).mockResolvedValueOnce(true);
		const copyText = jest.spyOn(communityUtils, 'copyText').mockResolvedValueOnce(true);
		render(shareModal());

		fireEvent.click(await screen.findByRole('button', { name: 'shareModal.copyQr' }));
		expect(copyImageToClipboard).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent(qrUrl)));
		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('shareModal.qrCopied'));
		await revealShareUrl(shortUrl, qrUrl);
		expect(copyText).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyLink' }));
		expect(copyText).toHaveBeenCalledWith(shortUrl);
		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('linkCopied'));
	});

	it('downloads the same QR as a PNG without needing clipboard access', async () => {
		const png = new Blob(['qr'], { type: 'image/png' });
		jest.mocked(loadPngBlob).mockResolvedValueOnce(png);
		render(shareModal());
		fireEvent.click(await screen.findByRole('button', { name: 'shareModal.downloadQr' }));
		expect(loadPngBlob).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent(qrUrl)));
		await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(png, 'mezon-mezon-clan-qr.png'));
		expect(copyImageToClipboard).not.toHaveBeenCalled();
	});

	it('reports PNG conversion failures without starting a download', async () => {
		jest.mocked(loadPngBlob).mockResolvedValueOnce(null);
		render(shareModal());
		fireEvent.click(await screen.findByRole('button', { name: 'shareModal.downloadQr' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('shareModal.qrDownloadFailed'));
		expect(downloadBlob).not.toHaveBeenCalled();
	});

	it('reports clipboard failures without showing a success message', async () => {
		jest.mocked(copyImageToClipboard).mockResolvedValueOnce(false);
		jest.spyOn(communityUtils, 'copyText').mockResolvedValueOnce(false);
		render(shareModal());

		fireEvent.click(await screen.findByRole('button', { name: 'shareModal.copyQr' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('shareModal.qrCopyFailed'));
		await revealShareUrl(shortUrl, qrUrl);
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyLink' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('copyFailed'));
		expect(toast.success).not.toHaveBeenCalled();
	});
});

describe('JoinClanModal', () => {
	it('keeps the full invite URL for the QR when the short link is invalid', async () => {
		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: 'clan-1', short_url: 'https://user@s.mezon.ai/AbC' });
		render(modal());
		expect((await screen.findByRole('img')).getAttribute('data-url')).toBe('https://mezon.ai/invite/invite-1');
	});

	it('hides both join options while loading and after HTTP 500, then enables them on a successful retry', async () => {
		const open = jest.spyOn(window, 'open').mockReturnValue(null);
		mockGetLinkInvite.mockRejectedValueOnce({ status: 500 }).mockResolvedValueOnce({ clan_id: 'clan-1' });
		const { rerender } = render(modal(false));
		expect(mockGetLinkInvite).not.toHaveBeenCalled();
		rerender(modal());
		expect(screen.getByRole('status').textContent).toBe('common:loadingInvite');
		expectJoinOptionsHidden();
		expect((await screen.findByRole('alert')).textContent).toBe('joinModal.loadFailed');
		expectJoinOptionsHidden();
		expect(mockGetLinkInvite).toHaveBeenCalledWith('invite-1');

		fireEvent.click(screen.getByRole('button', { name: 'error.retry' }));
		const url = 'https://mezon.ai/invite/invite-1';
		expect(screen.getByRole('dialog', { name: 'joinClan' })).toBeTruthy();
		expect(screen.getByText('Mezon Clan')).toBeTruthy();
		expect((await screen.findByRole('img', { name: 'joinModal.scanQr – Mezon Clan' })).getAttribute('data-url')).toBe(url);
		expect(screen.getByText('joinModal.scanHint')).toBeTruthy();
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(2);
		fireEvent.click(screen.getByRole('button', { name: 'joinNow' }));
		expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
	});

	it.each(['', '0'])('does not request a missing invite ID "%s"', (id) => {
		render(modal(true, id));
		expect(screen.getByRole('alert').textContent).toBe('detail.noInvite');
		expect(screen.queryByRole('button', { name: 'error.retry' })).toBeNull();
		expect(mockGetLinkInvite).not.toHaveBeenCalled();
		expectJoinOptionsHidden();
	});

	it.each([{}, { clan_id: '0' }, { clan_id: 'another-clan' }, { clan_id: 'clan-1', expiry_time_seconds: 1 }])(
		'does not cache an invalid invite %j',
		async (invite) => {
			mockGetLinkInvite.mockResolvedValueOnce(invite).mockResolvedValueOnce({ clan_id: 'clan-1' });
			const { rerender } = render(modal());
			await screen.findByRole('alert');
			expectJoinOptionsHidden();
			rerender(modal(false));
			rerender(modal());
			await screen.findByRole('img');
			expect(mockGetLinkInvite).toHaveBeenCalledTimes(2);
		}
	);

	it('shares an in-flight request when the dialog is closed and reopened', async () => {
		let resolveInvite!: (invite: Invite) => void;
		mockGetLinkInvite.mockReturnValueOnce(
			new Promise((resolve) => {
				resolveInvite = resolve;
			})
		);
		const { rerender } = render(modal());
		rerender(modal(false));
		rerender(modal());
		expectJoinOptionsHidden();
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(1);
		resolveInvite({ clan_id: 'clan-1' });
		await screen.findByRole('img');
	});

	it.each([
		{ lifetime: 30_000, expiry: 0 },
		{ lifetime: 5_000, expiry: 1_800_000_005 }
	])('reuses a successful check for $lifetime ms without extending it on reopen', async ({ lifetime, expiry }) => {
		const start = 1_800_000_000_000;
		const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: 'clan-1', expiry_time_seconds: expiry }).mockRejectedValueOnce(new Error('Network error'));
		const { rerender } = render(modal());
		await screen.findByRole('img');
		rerender(modal(false));
		clock.mockReturnValue(start + lifetime - 1);
		rerender(modal());
		expect(screen.getByRole('img')).toBeTruthy();
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(1);
		rerender(modal(false));
		clock.mockReturnValue(start + lifetime);
		rerender(modal());
		expectJoinOptionsHidden();
		await screen.findByRole('alert');
		expect(mockGetLinkInvite).toHaveBeenCalledTimes(2);
		expectJoinOptionsHidden();
	});

	it.each([
		['invite-2', 'clan-1'],
		['invite-1', 'clan-2']
	])('does not reuse a verified QR when switching to %s for %s', async (inviteId, clanId) => {
		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: 'clan-1' }).mockRejectedValueOnce({ status: 500 });
		const { rerender } = render(modal());
		await screen.findByRole('img');
		rerender(modal(true, inviteId, clanId));
		expectJoinOptionsHidden();
		expect(mockGetLinkInvite).toHaveBeenLastCalledWith(inviteId);
		await screen.findByRole('alert');
		expectJoinOptionsHidden();
	});
});
