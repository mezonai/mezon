/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { copyImageToClipboard, downloadBlob, loadPngBlob } from '@mezon/utils';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Ref } from 'react';
import { toast } from 'react-toastify';
import { DiscoverProvider } from '../../context/DiscoverContext';
import { JoinClanModal, ShareClanModal } from './ClanInviteModals';
import * as communityUtils from './communityUtils';

type Invite = { clan_id?: string; expiry_time_seconds?: number };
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
jest.mock('@mezon/utils', () => ({ copyImageToClipboard: jest.fn(), loadPngBlob: jest.fn(), downloadBlob: jest.fn() }), { virtual: true });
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
	const url = 'https://mezon.ai/clans/mezon-clan';

	it('shows the clan QR code and short URL without social sharing links', () => {
		render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);
		expect(screen.getByRole('img').getAttribute('data-url')).toBe(url);
		expect(screen.getByText(url)).toBeTruthy();
		for (const name of ['shareModal.copyQr', 'shareModal.downloadQr', 'shareModal.copyLink']) {
			const button = screen.getByRole('button', { name });
			expect(button.getAttribute('title')).toBe(name);
			expect(button.textContent).toBe('');
		}
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('updates both the QR and the link when switching to a clan without a short URL or invite', () => {
		const { rerender } = render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);
		rerender(<ShareClanModal open clan={{ clan_id: 'clan-2' }} onClose={jest.fn()} />);
		expect(screen.getByText('https://mezon.ai/clans/clan-2')).toBeTruthy();
		expect(screen.getByRole('img').getAttribute('data-url')).toBe('https://mezon.ai/clans/clan-2');
	});

	it('copies the displayed QR as an image and the clan link as text with separate success messages', async () => {
		jest.mocked(copyImageToClipboard).mockResolvedValueOnce(true);
		const copyText = jest.spyOn(communityUtils, 'copyText').mockResolvedValueOnce(true);
		render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);

		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyQr' }));
		expect(copyImageToClipboard).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent(url)));
		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('shareModal.qrCopied'));
		expect(copyText).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyLink' }));
		expect(copyText).toHaveBeenCalledWith(url);
		await waitFor(() => expect(toast.success).toHaveBeenCalledWith('linkCopied'));
	});

	it('downloads the same QR as a PNG without needing clipboard access', async () => {
		const png = new Blob(['qr'], { type: 'image/png' });
		jest.mocked(loadPngBlob).mockResolvedValueOnce(png);
		render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.downloadQr' }));
		expect(loadPngBlob).toHaveBeenCalledWith(expect.stringContaining(encodeURIComponent(url)));
		await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(png, 'mezon-mezon-clan-qr.png'));
		expect(copyImageToClipboard).not.toHaveBeenCalled();
	});

	it('reports PNG conversion failures without starting a download', async () => {
		jest.mocked(loadPngBlob).mockResolvedValueOnce(null);
		render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.downloadQr' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('shareModal.qrDownloadFailed'));
		expect(downloadBlob).not.toHaveBeenCalled();
	});

	it('reports clipboard failures without showing a success message', async () => {
		jest.mocked(copyImageToClipboard).mockResolvedValueOnce(false);
		jest.spyOn(communityUtils, 'copyText').mockResolvedValueOnce(false);
		render(<ShareClanModal open clan={clan} onClose={jest.fn()} />);

		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyQr' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('shareModal.qrCopyFailed'));
		fireEvent.click(screen.getByRole('button', { name: 'shareModal.copyLink' }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith('copyFailed'));
		expect(toast.success).not.toHaveBeenCalled();
	});
});

describe('JoinClanModal', () => {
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
