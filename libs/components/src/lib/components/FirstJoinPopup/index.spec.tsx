/** @jest-environment jsdom */
import { afterEach, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FirstJoinPopup from './index';

let mockPublicWelcomeChannelId: string | null = null;
const mockInviteUser = jest.fn(async (_id: string) => ({ channel_id: '42', clan_id: '123' }));
const mockGetLinkInvite = jest.fn(async (_id: string) => ({ clan_id: '123', channel_id: '42', channel_label: '' }));
const mockNavigate = jest.fn();
const mockChatInviteUtils = jest.requireActual('../../../../../utils/src/lib/utils/chatInviteData') as {
	acceptedInvitePath: (invite: unknown, accepted: unknown, publicWelcomeChannelId?: string | null) => string;
};
const mockResolveAcceptedInvitePath = jest.fn((args: { invite: unknown; accepted: unknown }) => ({
	unwrap: async () => mockChatInviteUtils.acceptedInvitePath(args.invite, args.accepted, mockPublicWelcomeChannelId)
}));

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockInviteUser, getLinkInvite: mockGetLinkInvite }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		resolveAcceptedInvitePath: (args: { invite: unknown; accepted: unknown }) => mockResolveAcceptedInvitePath(args),
		useAppDispatch: () => (action: unknown) => action
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		Image: () => null,
		MezonIcon: ({ onClick, className }: { onClick?: () => void; className?: string }) => (
			<button type="button" aria-label="close" className={className} onClick={onClick} />
		),
		MzIcons16: {}
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => jest.requireActual('../../../../../utils/src/lib/utils/chatInviteData'), { virtual: true });
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
	cleanup();
	mockPublicWelcomeChannelId = null;
	jest.clearAllMocks();
});

function join(url: string) {
	render(<FirstJoinPopup openCreateClanModal={jest.fn()} />);
	fireEvent.change(screen.getByRole('textbox'), { target: { value: url } });
	fireEvent.click(screen.getByRole('button', { name: 'firstJoinPopup.joinClan' }));
}

it.each(['', '?qr=1'])('joins with the bare invite ID for a clan link ending in "%s"', async (suffix) => {
	join(`https://mezon.ai/invite/1234567890123456789${suffix}`);
	expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/42'));
});

it('navigates to public welcome channel when joining returns channel_id "0" and welcome channel is public', async () => {
	mockPublicWelcomeChannelId = '99';
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '123' });
	join('https://mezon.ai/invite/1234567890123456789');
	expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/99'));
	expect(mockGetLinkInvite).not.toHaveBeenCalled();
});

it('navigates to member-safety when joining returns channel_id "0" and welcome channel is private or missing', async () => {
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '123' });
	join('https://mezon.ai/invite/1234567890123456789');
	expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/member-safety'));
	expect(mockGetLinkInvite).not.toHaveBeenCalled();
});

it('resolves legacy public-channel invites through the clan welcome-channel rule', async () => {
	mockPublicWelcomeChannelId = '99';
	mockGetLinkInvite.mockResolvedValueOnce({ clan_id: '123', channel_id: '42', channel_label: 'general' });
	join('https://mezon.ai/invite/1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/99'));

	jest.clearAllMocks();
	mockPublicWelcomeChannelId = null;
	mockGetLinkInvite.mockResolvedValueOnce({ clan_id: '123', channel_id: '42', channel_label: 'general' });
	join('https://mezon.ai/invite/1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/member-safety'));
});

it('does not navigate when clan_id is "0"', async () => {
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '0' });
	join('https://mezon.ai/invite/1234567890123456789');
	await waitFor(() => expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789'));
	expect(mockNavigate).not.toHaveBeenCalled();
});

it('rejects a lookalike invite host', () => {
	join('https://mezon.ai.example.org/invite/1234567890123456789?qr=1');
	expect(screen.getByText('firstJoinPopup.invitationInvalid')).toBeTruthy();
	expect(mockInviteUser).not.toHaveBeenCalled();
});

it('ignores duplicate submit clicks while join request is still in flight', async () => {
	let resolveInvite: (value: { channel_id: string; clan_id: string }) => void = () => undefined;
	mockInviteUser.mockImplementationOnce(
		() =>
			new Promise<{ channel_id: string; clan_id: string }>((resolve) => {
				resolveInvite = resolve;
			})
	);

	render(<FirstJoinPopup openCreateClanModal={jest.fn()} />);
	fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://mezon.ai/invite/1234567890123456789' } });
	const submitButton = screen.getByRole('button', { name: 'firstJoinPopup.joinClan' });
	fireEvent.click(submitButton);
	fireEvent.click(submitButton);

	expect(mockInviteUser).toHaveBeenCalledTimes(1);

	resolveInvite({ channel_id: '0', clan_id: '123' });
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/member-safety'));
});

it('does not navigate when closed while resolveAcceptedInvitePath is pending', async () => {
	let resolvePath: (path: string) => void = () => undefined;
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '123' });
	mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
		unwrap: () =>
			new Promise<string>((resolve) => {
				resolvePath = resolve;
			})
	}));

	render(<FirstJoinPopup openCreateClanModal={jest.fn()} />);
	fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://mezon.ai/invite/1234567890123456789' } });
	fireEvent.click(screen.getByRole('button', { name: 'firstJoinPopup.joinClan' }));

	await waitFor(() => expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1));
	fireEvent.click(screen.getByRole('button', { name: 'close' }));
	await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());

	resolvePath('/chat/clans/123/channels/99');
	await Promise.resolve();
	await Promise.resolve();
	expect(mockNavigate).not.toHaveBeenCalled();
});

it('still navigates when unmounted while resolveAcceptedInvitePath is pending', async () => {
	let resolvePath: (path: string) => void = () => undefined;
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '123' });
	mockResolveAcceptedInvitePath.mockImplementationOnce(() => ({
		unwrap: () =>
			new Promise<string>((resolve) => {
				resolvePath = resolve;
			})
	}));

	const { unmount } = render(<FirstJoinPopup openCreateClanModal={jest.fn()} />);
	fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://mezon.ai/invite/1234567890123456789' } });
	fireEvent.click(screen.getByRole('button', { name: 'firstJoinPopup.joinClan' }));

	await waitFor(() => expect(mockResolveAcceptedInvitePath).toHaveBeenCalledTimes(1));
	unmount();

	resolvePath('/chat/clans/123/channels/99');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/99'));
});
