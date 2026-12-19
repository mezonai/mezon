/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { DiscoverProvider } from '../../context/DiscoverContext';
import { JoinClanModal } from './ClanInviteModals';

type Invite = { clan_id?: string; expiry_time_seconds?: number };
const mockGetLinkInvite = jest.fn<(inviteId: string) => Promise<Invite>>();

jest.mock('mezon-js', () => ({
	Client: jest.fn().mockImplementation(() => ({ getLinkInvite: mockGetLinkInvite }))
}));
jest.mock('@mezon/store', () => ({ parseHashtags: () => [] }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, SpinningIcon: () => null, MzIcons20: {}, MzIcons24: {} }), { virtual: true });
jest.mock('../../constants/constants', () => ({}));
jest.mock('react-router-dom', () => ({
	useLocation: () => ({ pathname: '/clans/clan-1' }),
	useSearchParams: () => [new URLSearchParams(), jest.fn()]
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-qr-code', () => ({ value }: { value: string }) => <svg data-testid="qr" data-url={value} />);

const modal = (open = true, inviteId = 'invite-1', clanId = 'clan-1') => (
	<DiscoverProvider>
		<JoinClanModal open={open} clan={{ clan_id: clanId, invite_id: inviteId }} onClose={jest.fn()} />
	</DiscoverProvider>
);

const expectJoinOptionsHidden = () => {
	expect(screen.queryByTestId('qr')).toBeNull();
	expect(screen.queryByRole('button', { name: 'joinNow' })).toBeNull();
};

afterEach(() => {
	mockGetLinkInvite.mockReset();
	jest.restoreAllMocks();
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
		expect((await screen.findByTestId('qr')).getAttribute('data-url')).toBe(url);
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
			await screen.findByTestId('qr');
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
		await screen.findByTestId('qr');
	});

	it.each([
		{ lifetime: 30_000, expiry: 0 },
		{ lifetime: 5_000, expiry: 1_800_000_005 }
	])('reuses a successful check for $lifetime ms without extending it on reopen', async ({ lifetime, expiry }) => {
		const start = 1_800_000_000_000;
		const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
		mockGetLinkInvite.mockResolvedValueOnce({ clan_id: 'clan-1', expiry_time_seconds: expiry }).mockRejectedValueOnce(new Error('Network error'));
		const { rerender } = render(modal());
		await screen.findByTestId('qr');
		rerender(modal(false));
		clock.mockReturnValue(start + lifetime - 1);
		rerender(modal());
		expect(screen.getByTestId('qr')).toBeTruthy();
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
		await screen.findByTestId('qr');
		rerender(modal(true, inviteId, clanId));
		expectJoinOptionsHidden();
		expect(mockGetLinkInvite).toHaveBeenLastCalledWith(inviteId);
		await screen.findByRole('alert');
		expectJoinOptionsHidden();
	});
});
