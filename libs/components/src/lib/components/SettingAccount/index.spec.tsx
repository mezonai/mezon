/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, waitFor } from '@testing-library/react';
import { ModalProvider } from 'react-modal-hook';
import SettingAccount from './index';

let mockAvatarUrl = 'https://cdn.example.com/avatar.png';
let mockBannerUrl: string | undefined;
const mockGetColorAverageFromURL = jest.fn<(url: string) => Promise<string>>();

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({
			userProfile: {
				email: 'user@example.com',
				banner: mockBannerUrl,
				user: {
					id: 'u1',
					username: 'tester',
					display_name: 'Tester',
					avatar_url: mockAvatarUrl,
					banner: mockBannerUrl
				}
			}
		})
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: () => 'idle' }));
jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => jest.fn(),
		selectRegisteringStatus: () => 'idle',
		accountActions: { setPasswordSetted: jest.fn() },
		authActions: { registrationPassword: jest.fn() }
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons24: { mzQr: 'mzQr' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));
jest.mock('../SettingProfile/AverageColor', () => ({
	getColorAverageFromURL: (url: string) => mockGetColorAverageFromURL(url)
}));
jest.mock('./QrProfile', () => () => null);
jest.mock('./SettingEmail', () => () => null);
jest.mock('./SettingPassword', () => () => null);
jest.mock('./SettingPhone', () => () => null);

describe('SettingAccount banner glass fallback', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockAvatarUrl = 'https://cdn.example.com/avatar.png';
		mockBannerUrl = undefined;
	});

	afterEach(() => {
		cleanup();
	});

	it('marks very dark or achromatic avatar colors as glass fallback while preserving inline backgroundColor for standard mode', async () => {
		mockGetColorAverageFromURL.mockResolvedValueOnce('#111111');
		const { container } = render(
			<ModalProvider>
				<SettingAccount onSettingProfile={jest.fn()} menuIsOpen={false} />
			</ModalProvider>
		);

		const banner = container.querySelector('.mz-account-banner') as HTMLDivElement;
		await waitFor(() => {
			expect(banner.style.backgroundColor).toBe('rgb(17, 17, 17)');
		});
		expect(banner.getAttribute('data-mz-banner-fallback')).toBe('true');
		expect(container.querySelectorAll('.mz-account-section.mz-glass-card')).toHaveLength(0);
	});

	it('clears glass fallback attribute when extracted avatar color is luminous', async () => {
		mockGetColorAverageFromURL.mockResolvedValueOnce('#22c55e');
		const { container } = render(
			<ModalProvider>
				<SettingAccount onSettingProfile={jest.fn()} menuIsOpen={false} />
			</ModalProvider>
		);

		const banner = container.querySelector('.mz-account-banner') as HTMLDivElement;
		await waitFor(() => {
			expect(banner.style.backgroundColor).toBe('rgb(34, 197, 94)');
		});
		expect(banner.getAttribute('data-mz-banner-fallback')).toBeNull();
	});

	it('marks banner image attribute and preserves cover image URL when user has a custom banner', async () => {
		mockBannerUrl = 'https://cdn.example.com/cover.jpg';
		mockGetColorAverageFromURL.mockResolvedValueOnce('#111111');
		const { container } = render(
			<ModalProvider>
				<SettingAccount onSettingProfile={jest.fn()} menuIsOpen={false} />
			</ModalProvider>
		);

		const banner = container.querySelector('.mz-account-banner') as HTMLDivElement;
		await waitFor(() => {
			expect(banner.style.backgroundImage).toContain('https://cdn.example.com/cover.jpg');
		});
		expect(banner.getAttribute('data-mz-has-banner-image')).toBe('true');
		expect(banner.getAttribute('data-mz-banner-fallback')).toBeNull();
	});
});
