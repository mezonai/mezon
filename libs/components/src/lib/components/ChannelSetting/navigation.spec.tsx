/** @jest-environment jsdom */
import { expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react';
import SettingChannel from './index';

jest.mock('@mezon/core', () => ({ useEscapeKeyClose: jest.fn(), useOnClickOutside: jest.fn(), usePermissionChecker: () => [false, false] }), {
	virtual: true
});
jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => jest.fn(),
		useAppSelector: () => undefined,
		selectChannelById: jest.fn(),
		selectCloseMenu: jest.fn(),
		rolesClanActions: {},
		fetchUserChannels: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ CLOSE_CLAN_SETTINGS_EVENT: 'close-settings', WINDOW_EVENTS: { resize: 'resize' } }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons32: {} }), { virtual: true });
jest.mock('@mezon/utils', () => ({ EPermission: { clanOwner: 'clan-owner', manageChannel: 'manage-channel' } }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: () => false }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../ClanSettings/SettingChannel/QuickMenuAccessManager', () => () => null);
jest.mock('./Component/CategoryChannel', () => () => null);
jest.mock('./Component/IntegrationsChannel', () => () => null);
jest.mock('./Component/InvitesChannel', () => () => null);
jest.mock('./Component/OverviewChannel', () => () => null);
jest.mock('./Component/PermissionsChannel', () => () => null);
jest.mock('./Component/StreamThumbnail', () => () => null);
jest.mock('./channelSettingItem', () => () => null);
jest.mock('./exitSetting', () => () => null);

it('closes an open channel or thread setting on navigation and removes the listener on unmount', () => {
	const onClose = jest.fn();
	const { unmount } = render(<SettingChannel onClose={onClose} channel={{ id: 'thread', channel_id: 'thread' } as never} />);
	act(() => window.dispatchEvent(new Event('close-settings')));
	expect(onClose).toHaveBeenCalledTimes(1);
	unmount();
	act(() => window.dispatchEvent(new Event('close-settings')));
	expect(onClose).toHaveBeenCalledTimes(1);
});
