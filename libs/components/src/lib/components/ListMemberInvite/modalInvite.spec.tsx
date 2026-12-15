/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ModalInvite from './modalInvite';

const mockClan = { id: '123', clan_name: 'Mezon Community', logo: '/clan.png', total_members: 128 };
const mockCreateInvite = jest.fn(async () => ({ invite_link: 'abc-123' }));
const mockDispatch = () => ({ unwrap: async () => ({ channel_id: 'welcome' }) });

jest.mock('.', () => () => null);
jest.mock('@mezon/core', () => ({ useInvite: () => ({ createLinkInviteUser: mockCreateInvite }), useEscapeKeyClose: () => undefined }), {
	virtual: true
});
jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		getStore: () => ({ getState: () => ({}) }),
		selectCurrentClan: () => mockClan,
		selectCurrentClanId: () => mockClan.id,
		selectMembersClanCount: () => 0,
		fetchSystemMessageByClanId: jest.fn(),
		referencesActions: { setOgpData: jest.fn() }
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('react-i18next', () => {
	const t = (key: string, opts?: { count?: number }) => (opts?.count ? `${opts.count} members` : key);
	return { useTranslation: () => ({ t }) };
});
jest.mock('@mezon/assets', () => ({ mezonAppIcon: '/mezon.png' }), { virtual: true });
jest.mock('@mezon/themes', () => ({ useTheme: () => ({ currentTheme: 'dark' }) }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Button: 'button', MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock('@mezon/utils', () => ({ createImgproxyUrl: (url: string) => url, generateE2eId: (id: string) => id }), { virtual: true });
jest.mock('../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children: ReactNode }) => children,
	ProNameBadge: () => <span>PRO</span>
}));
jest.mock('../SettingAccount/DottedQrCode', () => ({
	DottedQrCode: ({ value, label }: { value: string; label: string }) => <svg aria-label={label} data-value={value} />
}));

describe('Clan invite QR', () => {
	afterEach(() => {
		cleanup();
		mockCreateInvite.mockClear();
	});

	it('uses the existing invite link and displays the clan image and Mezon logo separately', async () => {
		render(<ModalInvite open onClose={jest.fn()} />);
		const openQr = screen.getByRole<HTMLButtonElement>('button', { name: 'buttons.copyQR' });
		expect(openQr.disabled).toBe(true);
		const url = `${window.location.origin}/invite/abc-123`;
		await screen.findByDisplayValue(url);
		fireEvent.click(openQr);

		expect(screen.getByRole('heading').textContent).toBe(mockClan.clan_name);
		expect(screen.getByText('128 members')).toBeTruthy();
		expect(screen.queryByText('PRO')).toBeNull();
		expect(screen.getByAltText(mockClan.clan_name).getAttribute('src')).toBe(mockClan.logo);
		expect(screen.getByAltText('Mezon').getAttribute('src')).toBe('/mezon.png');
		expect(screen.getByLabelText('invitation:modal.clanInvite').getAttribute('data-value')).toBe(url);

		fireEvent.click(screen.getByLabelText('qrProfile.close'));
		expect(screen.getByDisplayValue(url)).toBeTruthy();
		expect(mockCreateInvite).toHaveBeenCalledTimes(1);
	});

	it('keeps private room invitations separate from the clan QR', () => {
		render(<ModalInvite open onClose={jest.fn()} isInviteExternalCalling privateRoomLink="private-room" />);
		expect(screen.getByDisplayValue('private-room')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'buttons.copyQR' })).toBeNull();
		expect(mockCreateInvite).not.toHaveBeenCalled();
	});
});
