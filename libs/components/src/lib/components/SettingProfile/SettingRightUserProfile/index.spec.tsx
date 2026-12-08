import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import SettingRightUser from './index';

type ElementNode = {
	type: string;
	props: Record<string, unknown> & { children?: unknown; src?: string; className?: string; onClick?: () => void };
};

type RenderResult = {
	root: {
		findAllByType: (type: 'button' | 'h4' | 'img') => ElementNode[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

const mockDispatch = jest.fn(() => ({ unwrap: () => Promise.resolve() }));
const mockFetchUserDecorations = jest.fn((userIds: string[]) => ({ type: 'decorations/fetchUserDecorations', payload: userIds }));
const mockUpdateUserDecoration = jest.fn((frame: number) => ({ type: 'decorations/updateUserDecoration', payload: frame }));

type MockState = {
	proPlan: boolean;
	frames: Record<string, number | undefined>;
};

let mockState: MockState = {
	proPlan: true,
	frames: {}
};

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'mezon-icon.png' }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => ({
		useAccount: () => ({ updateUser: jest.fn() }),
		useAuth: () => ({
			userProfile: {
				user: {
					id: '1775731111020111872',
					username: 'alice',
					display_name: 'Alice',
					avatar_url: 'https://cdn/avt.png'
				},
				logo: ''
			}
		})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		accountActions: { deleteAccount: jest.fn() },
		clansActions: { updateUser: jest.fn() },
		classifyDecorationSaveError: () => 'saveFailed',
		decorationsActions: {
			fetchUserDecorations: (userIds: string[]) => mockFetchUserDecorations(userIds),
			updateUserDecoration: (frame: number) => mockUpdateUserDecoration(frame)
		},
		directActions: { updateCurrentUserInDMs: jest.fn() },
		selectAccountProPlan: () => mockState.proPlan,
		selectCurrentClanId: () => 'clan-1',
		selectLogoCustom: () => '',
		selectTheme: () => 'dark',
		selectUserDecorationFrame: (_state: unknown, userId?: string) => (userId ? mockState.frames[userId] : undefined),
		toastActions: { addToast: jest.fn(), addToastError: jest.fn() },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: MockState) => unknown) => selector(mockState),
		userChannelsActions: { updateUserInfo: jest.fn() },
		usersClanActions: { updateUserDisplayName: jest.fn() }
	}),
	{ virtual: true }
);

jest.mock('@mezon/themes', () => jest.requireActual('../../../../../../themes/src/index'), { virtual: true });

jest.mock(
	'@mezon/transport',
	() => ({ handleUploadPublicFile: jest.fn(), useMezon: () => ({ sessionRef: { current: null }, clientRef: { current: null } }) }),
	{
		virtual: true
	}
);

jest.mock(
	'@mezon/ui',
	() => ({
		DeleteAccountModal: () => null,
		InputField: () => null,
		MezonIcon: () => null,
		MzIcons32: { mzPlusCircle: 'plus' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => {
		const frames = jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/avatarFrames');
		return {
			...frames,
			MAX_FILE_SIZE_10MB: 10_000_000,
			MAX_FILE_SIZE_1MB: 1_000_000,
			MEZON_AVATAR_URL: 'mezon-avatar-url',
			createImgproxyUrl: (url: string) => url,
			fileTypeImage: ['image/png', 'image/jpeg', 'image/gif'],
			generateE2eId: (id: string) => id
		};
	},
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-modal-hook', () => ({
	useModal: () => [jest.fn(), jest.fn()]
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: MockState) => unknown) => selector(mockState)
}));

jest.mock('react-toastify', () => ({
	toast: { success: jest.fn() }
}));

jest.mock('../../AvatarImage/AvatarImage', () => ({
	AvatarImage: () => null
}));

jest.mock('../../ModalValidateFile', () => ({
	ELimitSize: { MB: 'MB', MB_10: 'MB_10' }
}));

jest.mock('../../ModalValidateFile/ModalOverData', () => ({
	ModalErrorTypeUpload: () => null,
	ModalOverData: () => null
}));

jest.mock('../../PanelClan', () => () => null);
jest.mock('../ImageEditor/ImageEditor', () => () => null);
jest.mock('../SettingUserClanProfileCard', () => () => null);
jest.mock('../helper', () => ({ processImage: jest.fn() }));

const USER_ID = '1775731111020111872';

const renderPicker = () => {
	let rendered!: RenderResult;
	act(() => {
		rendered = create(
			<SettingRightUser name="alice" avatar="https://cdn/avt.png" currentDisplayName="Alice" aboutMe="" isDM={false} dob={0} logo="" />
		);
	});
	return rendered;
};

const getTextContent = (node: unknown): string => {
	if (typeof node === 'string' || typeof node === 'number') {
		return String(node);
	}
	if (Array.isArray(node)) {
		return node.map(getTextContent).join('');
	}
	if (node && typeof node === 'object' && 'props' in node) {
		return getTextContent((node as { props?: { children?: unknown } }).props?.children);
	}
	return '';
};

const getTileButtons = (rendered: RenderResult) =>
	rendered.root.findAllByType('button').filter((button) => typeof button.props['aria-pressed'] === 'boolean');

const getFrameImages = (rendered: RenderResult) =>
	rendered.root.findAllByType('img').filter((img) => img.props.src?.includes('/assets/images/avatar-frames/'));

describe('SettingRightUser Pro avatar frame picker', () => {
	beforeEach(() => {
		mockState = {
			proPlan: true,
			frames: {}
		};
		mockDispatch.mockClear();
		mockFetchUserDecorations.mockClear();
		mockUpdateUserDecoration.mockClear();
	});

	it('renders No frame + Automatic tiles first, followed by Basic, Tet, Christmas, Legendary, and Tech crew groups with 54 frame tiles', () => {
		const r = renderPicker();

		const headings = r.root.findAllByType('h4').map((heading) => getTextContent(heading));
		expect(headings).toEqual([
			'proAvatarFrame.groups.basic',
			'proAvatarFrame.groups.tet',
			'proAvatarFrame.groups.xmas',
			'proAvatarFrame.groups.legend',
			'proAvatarFrame.groups.it'
		]);

		const tileButtons = getTileButtons(r);
		expect(tileButtons).toHaveLength(56);
		expect(getTextContent(tileButtons[0])).toContain('proAvatarFrame.noFrame');
		expect(getTextContent(tileButtons[1])).toContain('proAvatarFrame.automatic');

		const frameImgs = getFrameImages(r);
		expect(frameImgs[0].props.src).toBe('/assets/images/avatar-frames/mascot_2.webp');
		expect(frameImgs[1].props.src).toBe('/assets/images/avatar-frames/mascot_2.png');
		expect(frameImgs[2].props.src).toBe('/assets/images/avatar-frames/edu_1.png');
		expect(frameImgs[19].props.src).toBe('/assets/images/avatar-frames/food_2.png');
		expect(frameImgs[20].props.src).toBe('/assets/images/avatar-frames/tet_1.png');
		expect(frameImgs[35].props.src).toBe('/assets/images/avatar-frames/lx_4.png');
		expect(frameImgs[36].props.src).toBe('/assets/images/avatar-frames/xmas_1.png');
		expect(frameImgs[39].props.src).toBe('/assets/images/avatar-frames/xmas_4.png');
		expect(frameImgs[40].props.src).toBe('/assets/images/avatar-frames/element_1.png');
		expect(frameImgs[46].props.src).toBe('/assets/images/avatar-frames/fan_7.png');
		expect(frameImgs[51].props.src).toBe('/assets/images/avatar-frames/bv_4.png');
		expect(frameImgs[52].props.src).toBe('/assets/images/avatar-frames/it_hk.png');
		expect(frameImgs[55].props.src).toBe('/assets/images/avatar-frames/it_ds.png');

		r.unmount();
	});

	it('shows a retired frame value as Automatic in selection and preview without marking changes', () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 19 }
		};

		const r = renderPicker();

		const tileButtons = getTileButtons(r);
		expect(tileButtons[0].props['aria-pressed']).toBe(false);
		expect(tileButtons[1].props['aria-pressed']).toBe(true);
		expect(tileButtons.slice(2).some((button) => button.props['aria-pressed'] === true)).toBe(false);

		const previewImgs = getFrameImages(r);
		expect(previewImgs[0].props.src).toBe('/assets/images/avatar-frames/mascot_2.webp');

		const saveButtons = r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges');
		expect(saveButtons).toHaveLength(0);

		r.unmount();
	});

	it('selects a frame tile, reveals Save/Reset, and dispatches updateUserDecoration with the frame server value', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 }
		};

		const r = renderPicker();

		const tileButtons = getTileButtons(r);
		const tet1Tile = tileButtons[20];
		act(() => {
			tet1Tile.props.onClick?.();
		});

		expect(getTileButtons(r)[20].props['aria-pressed']).toBe(true);
		expect(getFrameImages(r)[0].props.src).toBe('/assets/images/avatar-frames/tet_1.webp');

		const saveButtons = r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges');
		expect(saveButtons).toHaveLength(1);

		await act(async () => {
			saveButtons[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(47);
		expect(mockDispatch).toHaveBeenCalled();

		r.unmount();
	});

	it('saves Automatic over a retired frame value', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 19 }
		};

		const r = renderPicker();
		act(() => {
			getTileButtons(r)[1].props.onClick?.();
		});

		const saveButtons = r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges');
		expect(saveButtons).toHaveLength(1);
		await act(async () => {
			saveButtons[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(0);

		r.unmount();
	});

	it('lets a user who is no longer Pro clear a retired frame value', async () => {
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 19 }
		};

		const r = renderPicker();
		const tileButtons = getTileButtons(r);
		expect(tileButtons[0].props.disabled).toBe(false);
		expect(tileButtons[1].props.disabled).toBe(false);
		expect(tileButtons.slice(2).every((button) => button.props.disabled === true)).toBe(true);

		act(() => {
			tileButtons[0].props.onClick?.();
		});
		const saveButtons = r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges');
		await act(async () => {
			saveButtons[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(-1);

		r.unmount();
	});
});
