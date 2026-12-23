/** @jest-environment jsdom */
import { afterEach, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FirstJoinPopup from './index';

const mockInviteUser = jest.fn(async (_id: string) => ({ channel_id: '42', clan_id: '123' }));
const mockGetLinkInvite = jest.fn(async (_id: string) => ({ clan_id: '123', channel_id: '42', channel_label: '' }));
const mockNavigate = jest.fn();

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockInviteUser, getLinkInvite: mockGetLinkInvite }) }), { virtual: true });
jest.mock('@mezon/store', () => ({ clansActions: { fetchClans: jest.fn() }, useAppDispatch: () => jest.fn() }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Image: () => null, MezonIcon: () => null, MzIcons16: {} }), { virtual: true });
jest.mock('@mezon/utils', () => jest.requireActual('../../../../../utils/src/lib/utils/chatInviteData'), { virtual: true });
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
	cleanup();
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

it('navigates to member-safety when joining returns channel_id "0"', async () => {
	mockInviteUser.mockResolvedValueOnce({ channel_id: '0', clan_id: '123' });
	join('https://mezon.ai/invite/1234567890123456789');
	expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/member-safety'));
	expect(mockGetLinkInvite).not.toHaveBeenCalled();
});

it('navigates to member-safety when joining a legacy public-channel invite', async () => {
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
