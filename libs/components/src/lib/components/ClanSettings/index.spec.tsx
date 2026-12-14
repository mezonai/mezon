import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ItemSetting } from './ItemObj';
import ClanSetting from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockPerms: [boolean, boolean, boolean, boolean] = [true, true, true, true];
let originalWindow: unknown;

jest.mock(
	'@mezon/core',
	() => ({
		useEscapeKeyClose: jest.fn(),
		usePermissionChecker: () => mockPerms
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelSettingActions: { fetchArchivedChannelsInClan: jest.fn() },
		deleteClan: jest.fn(),
		fetchClanWebhooks: jest.fn(),
		fetchWebhooks: jest.fn(),
		onboardingActions: { closeToOnboard: jest.fn() },
		selectCloseMenu: () => false,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanName: () => 'Test Clan',
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzClans: 'mzClans', mzChevronRight: 'mzChevronRight', mzClose: 'mzClose' },
		MzIcons20: { mzClose: 'mzClose', mzMenu: 'mzMenu' },
		MzIcons32: { mzMenu: 'mzMenu', mzArrowLeftCircle: 'mzArrowLeftCircle', mzCloseCircle: 'mzCloseCircle' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: {
			clanOwner: 'clanOwner',
			manageClan: 'manageClan',
			manageChannel: 'manageChannel',
			administrator: 'administrator'
		},
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock(
	'react-redux',
	() => ({
		useSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'react-i18next',
	() => ({
		useTranslation: () => ({ t: (k: string) => k })
	}),
	{ virtual: true }
);

jest.mock(
	'react-router-dom',
	() => ({
		useNavigate: () => jest.fn()
	}),
	{ virtual: true }
);

jest.mock('../DeleteClanModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../SettingComunity', () => ({ __esModule: true, default: () => null }));
jest.mock('../SettingProfile', () => ({ ExitSetting: () => null }));
jest.mock('./AuditLog', () => ({ __esModule: true, default: () => null }));
jest.mock('./ClanProSetting', () => ({ __esModule: true, default: () => null }));
jest.mock('./ClanSettingOverview', () => ({ __esModule: true, default: () => null }));
jest.mock('./Integrations', () => ({ __esModule: true, default: () => null }));
jest.mock('./JoinRequests', () => ({ __esModule: true, default: () => null }));
jest.mock('./OrderCategorySetting', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingArchivedChannels', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingEmoji', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingMainRoles', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingOnBoarding', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingSidebar', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingSoundEffect', () => ({ __esModule: true, default: () => null }));
jest.mock('./SettingSticker', () => ({ __esModule: true, default: () => null }));
jest.mock('./VoiceAccess', () => ({ __esModule: true, default: () => null }));
jest.mock('./hooks/useCanViewArchivedChannels', () => ({
	useCanViewArchivedChannels: () => ({ canViewArchivedChannels: false })
}));

const MockTransferOwnership = () => null;
jest.mock('./TransferOwnership', () => ({
	__esModule: true,
	default: () => <MockTransferOwnership />
}));

describe('ClanSetting transfer ownership guard', () => {
	beforeAll(() => {
		originalWindow = (globalThis as Record<string, unknown>).window;
		(globalThis as Record<string, unknown>).window = {
			innerWidth: 1024,
			addEventListener: jest.fn(),
			removeEventListener: jest.fn()
		};
	});

	afterAll(() => {
		(globalThis as Record<string, unknown>).window = originalWindow;
	});

	beforeEach(() => {
		mockPerms = [true, true, true, true];
	});

	it('renders TransferOwnership for owner and closes ClanSettings when ownership is lost remotely', () => {
		const onClose = jest.fn();
		let r!: TestRenderer;
		act(() => {
			r = create(<ClanSetting onClose={onClose} initialSetting={ItemSetting.TRANSFER_OWNERSHIP} />);
		});

		expect(r.root.findAllByType(MockTransferOwnership)).toHaveLength(1);
		expect(onClose).not.toHaveBeenCalled();

		mockPerms = [false, true, true, true];
		act(() => {
			r.update(<ClanSetting onClose={onClose} initialSetting={ItemSetting.TRANSFER_OWNERSHIP} />);
		});

		expect(r.root.findAllByType(MockTransferOwnership)).toHaveLength(0);
		expect(onClose).toHaveBeenCalledTimes(1);
		act(() => {
			r.unmount();
		});
	});
});
