/** @jest-environment jsdom */
import { afterEach, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import FirstJoinPopup from './index';

const mockInviteUser = jest.fn(async (_id: string) => ({ channel_id: '42', clan_id: '123' }));
const mockGetLinkInvite = jest.fn(async (_id: string) => ({ clan_id: '123', channel_id: '42', channel_label: '' }));
const mockNavigate = jest.fn();
const mockFetch = jest.fn<() => Promise<unknown>>();
Object.defineProperty(globalThis, 'fetch', { value: mockFetch, writable: true });

jest.mock('@mezon/core', () => ({ useInvite: () => ({ inviteUser: mockInviteUser, getLinkInvite: mockGetLinkInvite }) }), { virtual: true });
jest.mock('@mezon/store', () => ({ clansActions: { fetchClans: jest.fn() }, useAppDispatch: () => jest.fn() }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Image: () => null, MezonIcon: () => null, MzIcons16: {} }), { virtual: true });
jest.mock('@mezon/utils', () => jest.requireActual('../../../../../utils/src/lib/utils/chatInviteData'), { virtual: true });
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
	cleanup();
	jest.clearAllMocks();
	mockFetch.mockReset();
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

it.each([
	['https://mzlk.me', 'Azm04Wkz'],
	['https://s.mezon.ai', 'my-clan_1']
])('resolves the short link %s/%s and joins with the target invite ID', async (origin, code) => {
	mockFetch.mockResolvedValue({
		ok: true,
		json: async () => ({ code, target_url: 'https://mezon.ai/invite/1234567890123456789', expires_at: 0 })
	});
	join(`${origin}/${code}`);
	await waitFor(() => expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789'));
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/42'));
	expect(mockFetch).toHaveBeenCalledTimes(1);
	expect(mockFetch).toHaveBeenCalledWith(`${origin}/v1/resolve/${code}`, expect.anything());
});

it.each([
	[
		'unknown code 404',
		() => mockFetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: 'not_found', message: 'not found' }) })
	],
	[
		'foreign target',
		() =>
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ code: 'Azm04Wkz', target_url: 'https://evil.example.org/invite/1234567890123456789' })
			})
	],
	['network error', () => mockFetch.mockRejectedValue(new Error('network'))]
])('rejects a short link on %s', async (_name, setup) => {
	setup();
	join('https://mzlk.me/Azm04Wkz');
	expect(await screen.findByText('firstJoinPopup.invitationInvalid')).toBeTruthy();
	expect(mockInviteUser).not.toHaveBeenCalled();
});

it.each([
	['the box is closed', () => fireEvent.click(screen.getByText('firstJoinPopup.createYourOwnClan'))],
	['the text is changed', () => fireEvent.change(screen.getByRole('textbox'), { target: { value: 'other' } })]
])('does not join when the lookup ends after %s', async (_name, giveUp) => {
	let answer: (value: unknown) => void = () => undefined;
	mockFetch.mockReturnValue(new Promise((resolve) => (answer = resolve)));
	join('https://mzlk.me/Azm04Wkz');
	giveUp();
	await act(async () => answer({ ok: true, json: async () => ({ target_url: 'https://mezon.ai/invite/1234567890123456789' }) }));
	expect(mockInviteUser).not.toHaveBeenCalled();
	expect(screen.queryByText('firstJoinPopup.invitationInvalid')).toBeNull();
});

it('joins once when the button is pressed twice during the lookup', async () => {
	const answers: ((value: unknown) => void)[] = [];
	mockFetch.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
	join('https://mzlk.me/Azm04Wkz');
	fireEvent.click(screen.getByRole('button'));
	await act(async () =>
		answers.forEach((answer) => answer({ ok: true, json: async () => ({ target_url: 'https://mezon.ai/invite/1234567890123456789' }) }))
	);
	expect(mockInviteUser).toHaveBeenCalledTimes(1);
});

it.each([
	'https://mzlk.me.example.org/Azm04Wkz',
	'https://mzlk.me@example.org/Azm04Wkz',
	'https://user@mzlk.me/Azm04Wkz',
	'https://:password@mzlk.me/Azm04Wkz',
	'https://mzlk.me/Azm04Wkz/extra'
])('rejects %s without fetching', (url) => {
	join(url);
	expect(screen.getByText('firstJoinPopup.invitationInvalid')).toBeTruthy();
	expect(mockFetch).not.toHaveBeenCalled();
	expect(mockInviteUser).not.toHaveBeenCalled();
});

it('does not fetch for a long invite link', async () => {
	join('https://mezon.ai/invite/1234567890123456789');
	expect(mockFetch).not.toHaveBeenCalled();
	expect(mockInviteUser).toHaveBeenCalledWith('1234567890123456789');
	await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/chat/clans/123/channels/42'));
});
