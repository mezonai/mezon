import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import SettingRightUser from './index';

type ElementNode = {
	type: string;
	props: Record<string, unknown> & { children?: unknown; src?: string; className?: string; onClick?: () => void };
};

type RenderResult = {
	root: {
		findAllByType: (type: 'button' | 'h4' | 'img' | 'input' | 'textarea') => ElementNode[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

const USER_ID = '1775731111020111872';
const mockDispatch = jest.fn(() => ({ unwrap: () => Promise.resolve() }));
const mockUpdateUser = jest.fn(() => Promise.resolve(true));
const mockUpload = jest.fn<() => Promise<{ url: string }>>();
const mockError = jest.fn();
const mockSessionRef = { current: { token: 'alice' } };
let mockAccountId = USER_ID;
const mockFetchUserDecorations = jest.fn((userIds: string[]) => ({ type: 'decorations/fetchUserDecorations', payload: userIds }));
const mockUpdateUserDecoration = jest.fn((arg: unknown) => ({ type: 'decorations/updateUserDecoration', payload: arg }));
const mockAddToast = jest.fn((payload: unknown) => ({ type: 'toast/addToast', payload }));
let lastPreviewProps: Record<string, unknown> | undefined;

type MockState = {
	proPlan: boolean;
	frames: Record<string, number | undefined>;
	showProBadge?: Record<string, boolean | undefined>;
};

let mockState: MockState = {
	proPlan: true,
	frames: {},
	showProBadge: {}
};

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'mezon-icon.png' }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => ({
		useAccount: () => ({ updateUser: mockUpdateUser }),
		useAuth: () => ({
			userProfile: {
				user: {
					id: USER_ID,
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
			updateUserDecoration: (arg: unknown) => mockUpdateUserDecoration(arg)
		},
		directActions: { updateCurrentUserInDMs: jest.fn() },
		selectAccountProPlan: () => mockState.proPlan,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentUserId: () => mockAccountId,
		selectLogoCustom: () => '',
		selectTheme: () => 'dark',
		selectUserDecorationFrame: (_state: unknown, userId?: string) => (userId ? mockState.frames[userId] : undefined),
		selectUserDecorationShowProBadge: (_state: unknown, userId?: string) => (userId ? mockState.showProBadge?.[userId] : undefined),
		toastActions: { addToast: (payload: unknown) => mockAddToast(payload), addToastError: jest.fn() },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: MockState) => unknown) => selector(mockState),
		userChannelsActions: { updateUserInfo: jest.fn() },
		usersClanActions: { updateUserDisplayName: jest.fn() }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({
		handleUploadPublicFile: () => mockUpload(),
		isValidUrl: (url: string) => url.startsWith('https://'),
		...jest.requireActual<object>('../../../../../../transport/src/lib/sessionRecovery'),
		useMezon: () => ({ sessionRef: mockSessionRef, clientRef: { current: {} } })
	}),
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
	useStore: () => ({ getState: () => mockState }),
	useSelector: (selector: (state: MockState) => unknown) => selector(mockState)
}));

jest.mock('react-toastify', () => ({
	toast: { success: jest.fn(), error: (message: string) => mockError(message) }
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
jest.mock('../SettingUserClanProfileCard', () => (props: Record<string, unknown>) => {
	lastPreviewProps = props;
	return null;
});
jest.mock('../helper', () => ({ processImage: jest.fn() }));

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

const getBarButtons = (rendered: RenderResult, action: 'reset' | 'save_changes') =>
	rendered.root.findAllByType('button').filter((button) => button.props['data-e2e'] === `user_setting.profile.user_profile.button.${action}`);

const getFrameImages = (rendered: RenderResult) =>
	rendered.root.findAllByType('img').filter((img) => img.props.src?.includes('https://cdn.komu.vn/avatar-decorator/'));

describe('SettingRightUser profile saves', () => {
	const originalImage = globalThis.Image;
	const changeBio = (r: RenderResult) => {
		const change = r.root.findAllByType('textarea')[0].props.onChange as (event: { target: { value: string } }) => void;
		act(() => change({ target: { value: 'new bio' } }));
	};
	const selectImage = (r: RenderResult, kind: 'cover' | 'avatar') => {
		const input = r.root
			.findAllByType('input')
			.find(({ props }) => (kind === 'cover' ? props['aria-label'] === 'coverPhoto.change' : props.type === 'file' && !props['data-e2e']));
		if (!input) throw new Error(`Missing ${kind} input`);
		const change = input.props.onChange as (event: { target: { files: File[] } }) => Promise<void>;
		return change({ target: { files: [new File(['gif'], 'image.gif', { type: 'image/gif' })] } });
	};

	beforeEach(() => {
		mockAccountId = USER_ID;
		mockSessionRef.current = { token: 'alice' };
		mockUpdateUser.mockClear();
		mockUpload.mockReset();
		mockError.mockClear();
		globalThis.Image = class {
			onload?: () => void;
			set src(_value: string) {
				this.onload?.();
			}
		} as unknown as typeof Image;
	});

	afterEach(() => {
		globalThis.Image = originalImage;
		mockAccountId = USER_ID;
	});

	it('enables Save again and keeps the previous avatar after a failed GIF upload', async () => {
		const r = renderPicker();
		changeBio(r);
		mockUpload.mockRejectedValueOnce(new Error('Upload failed'));
		await act(async () => selectImage(r, 'avatar'));
		expect(getBarButtons(r, 'save_changes')[0].props.disabled).toBe(false);
		expect(lastPreviewProps?.profiles).toMatchObject({ urlImage: 'https://cdn/avt.png' });
		expect(mockError).toHaveBeenCalledTimes(1);
		r.unmount();
	});

	it.each(['same account', 'different account', 'different session owner'])(
		'finishes a submitted save after unmount only for the same user (%s)',
		async (scenario) => {
			const r = renderPicker();
			changeBio(r);
			await act(async () => selectImage(r, 'cover'));
			let finish!: (value: { url: string }) => void;
			mockUpload.mockReturnValueOnce(
				new Promise((resolve) => {
					finish = resolve;
				})
			);
			act(() => getBarButtons(r, 'save_changes')[0].props.onClick?.());
			expect(mockUpload).toHaveBeenCalledTimes(1);
			act(() => r.unmount());
			if (scenario === 'different account') mockAccountId = 'other';
			if (scenario === 'different session owner') mockSessionRef.current = { token: 'bob' };
			await act(async () => finish({ url: 'https://cdn/cover.gif' }));
			if (scenario === 'same account') {
				expect(mockUpdateUser).toHaveBeenCalledWith(
					'alice',
					'https://cdn/avt.png',
					'Alice',
					'new bio',
					0,
					'',
					undefined,
					'https://cdn/cover.gif'
				);
			} else {
				expect(mockUpdateUser).not.toHaveBeenCalled();
			}
		}
	);

	it.each([false, true])('shows a local save error only when the global error is suppressed (cover changed: %s)', async (coverChanged) => {
		const r = renderPicker();
		changeBio(r);
		if (coverChanged) {
			await act(async () => selectImage(r, 'cover'));
			mockUpload.mockResolvedValueOnce({ url: 'https://cdn/cover.gif' });
		}
		mockUpdateUser.mockResolvedValueOnce(false);
		await act(async () => getBarButtons(r, 'save_changes')[0].props.onClick?.());
		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockError).toHaveBeenCalledTimes(coverChanged ? 1 : 0);
		r.unmount();
	});
});

describe('SettingRightUser Pro avatar frame picker', () => {
	beforeEach(() => {
		mockState = {
			proPlan: true,
			frames: {},
			showProBadge: {}
		};
		lastPreviewProps = undefined;
		mockDispatch.mockClear();
		mockFetchUserDecorations.mockClear();
		mockUpdateUserDecoration.mockClear();
		mockAddToast.mockClear();
		mockUpdateUser.mockClear();
	});

	it('renders No frame + Automatic tiles first, followed by 9 groups in manifest order with 119 frame tiles', () => {
		const r = renderPicker();

		const headings = r.root.findAllByType('h4').map((heading) => getTextContent(heading));
		expect(headings).toEqual([
			'proAvatarFrame.groups.cosmos',
			'proAvatarFrame.groups.tet',
			'proAvatarFrame.groups.xmas',
			'proAvatarFrame.groups.avengers_doomsday',
			'proAvatarFrame.groups.birthday',
			'proAvatarFrame.groups.zodiac',
			'proAvatarFrame.groups.legend',
			'proAvatarFrame.groups.basic',
			'proAvatarFrame.groups.it'
		]);

		const tileButtons = getTileButtons(r);
		expect(tileButtons).toHaveLength(121);
		expect(getTextContent(tileButtons[0])).toContain('proAvatarFrame.noFrame');
		expect(getTextContent(tileButtons[1])).toContain('proAvatarFrame.automatic');

		const frameImgs = getFrameImages(r);
		expect(frameImgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/mascot_2.webp');
		expect(frameImgs[1].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/mascot_2.png');
		expect(frameImgs[2].props.src).toBe('https://cdn.komu.vn/avatar-decorator/cosmos/cosmos_twilight_amethyst.png');
		expect(frameImgs[23].props.src).toBe('https://cdn.komu.vn/avatar-decorator/cosmos/cosmos_solar_flare.png');
		expect(frameImgs[24].props.src).toBe('https://cdn.komu.vn/avatar-decorator/tet/tet27_quat_do.png');
		expect(frameImgs[31].props.src).toBe('https://cdn.komu.vn/avatar-decorator/tet/tet_1.png');
		expect(frameImgs[46].props.src).toBe('https://cdn.komu.vn/avatar-decorator/tet/lx_4.png');
		expect(frameImgs[47].props.src).toBe('https://cdn.komu.vn/avatar-decorator/xmas/xmas_polar_bear.png');
		expect(frameImgs[58].props.src).toBe('https://cdn.komu.vn/avatar-decorator/xmas/xmas_4.png');
		expect(frameImgs[59].props.src).toBe('https://cdn.komu.vn/avatar-decorator/avengers_doomsday/doom_ironman.png');
		expect(frameImgs[66].props.src).toBe('https://cdn.komu.vn/avatar-decorator/avengers_doomsday/doom_mask.png');
		expect(frameImgs[67].props.src).toBe('https://cdn.komu.vn/avatar-decorator/birthday/bday_gift_ribbon.png');
		expect(frameImgs[74].props.src).toBe('https://cdn.komu.vn/avatar-decorator/birthday/bday_crown.png');
		expect(frameImgs[75].props.src).toBe('https://cdn.komu.vn/avatar-decorator/zodiac/zodiac_ty.png');
		expect(frameImgs[86].props.src).toBe('https://cdn.komu.vn/avatar-decorator/zodiac/zodiac_hoi.png');
		expect(frameImgs[87].props.src).toBe('https://cdn.komu.vn/avatar-decorator/legend/element_1.png');
		expect(frameImgs[98].props.src).toBe('https://cdn.komu.vn/avatar-decorator/legend/bv_4.png');
		expect(frameImgs[99].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/edu_1.png');
		expect(frameImgs[116].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/food_2.png');
		expect(frameImgs[117].props.src).toBe('https://cdn.komu.vn/avatar-decorator/it/it_hk.png');
		expect(frameImgs[120].props.src).toBe('https://cdn.komu.vn/avatar-decorator/it/it_ds.png');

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
		expect(previewImgs[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/basic/mascot_2.webp');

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
		const tet1Tile = tileButtons[31];
		act(() => {
			tet1Tile.props.onClick?.();
		});

		expect(getTileButtons(r)[31].props['aria-pressed']).toBe(true);
		expect(getFrameImages(r)[0].props.src).toBe('https://cdn.komu.vn/avatar-decorator/tet/tet_1.webp');

		const saveButtons = r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges');
		expect(saveButtons).toHaveLength(1);

		await act(async () => {
			saveButtons[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(47);
		expect(mockDispatch).toHaveBeenCalled();

		r.unmount();
	});

	it('shows the floating unsaved bar as soon as a frame is picked and Reset there restores the saved frame', () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 }
		};

		const r = renderPicker();
		expect(getBarButtons(r, 'reset')).toHaveLength(0);

		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});
		expect(getBarButtons(r, 'reset')).toHaveLength(1);
		expect(r.root.findAllByType('button').filter((button) => getTextContent(button) === 'reset')).toHaveLength(1);

		act(() => {
			getBarButtons(r, 'reset')[0].props.onClick?.();
		});

		expect(getTileButtons(r)[31].props['aria-pressed']).toBe(false);
		expect(getBarButtons(r, 'reset')).toHaveLength(0);

		r.unmount();
	});

	it('saves only the frame from the floating bar when only the frame changed', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 }
		};

		const r = renderPicker();
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(47);
		expect(mockUpdateUser).not.toHaveBeenCalled();

		r.unmount();
	});

	it('saves and resets the profile and the frame together from one floating bar', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 }
		};

		const r = renderPicker();
		const aboutMe = () => r.root.findAllByType('textarea')[0];
		act(() => {
			(aboutMe().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'hello' } });
		});
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});

		expect(getBarButtons(r, 'reset')).toHaveLength(1);
		expect(getBarButtons(r, 'save_changes')).toHaveLength(1);
		expect(r.root.findAllByType('button').filter((button) => getTextContent(button) === 'saveChanges')).toHaveLength(1);

		act(() => {
			getBarButtons(r, 'reset')[0].props.onClick?.();
		});
		expect(aboutMe().props.value).toBe('');
		expect(getTileButtons(r)[31].props['aria-pressed']).toBe(false);
		expect(getBarButtons(r, 'reset')).toHaveLength(0);

		act(() => {
			(aboutMe().props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'hello' } });
		});
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});

		expect(mockUpdateUser).toHaveBeenCalledTimes(1);
		expect(mockUpdateUserDecoration).toHaveBeenCalledWith(47);

		r.unmount();
	});

	it('disables the floating bar while the frame is being saved', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 }
		};

		const r = renderPicker();
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});
		mockDispatch.mockImplementationOnce(() => ({ unwrap: () => new Promise<void>(() => undefined) }));
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});

		expect(getBarButtons(r, 'save_changes')[0].props.disabled).toBe(true);
		expect(getBarButtons(r, 'reset')[0].props.disabled).toBe(true);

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

	it('disables the Show Pro Badge toggle until own decoration finishes loading and for non-Pro users', () => {
		mockState = {
			proPlan: true,
			frames: {},
			showProBadge: {}
		};
		const loadingRender = renderPicker();
		const loadingSwitch = loadingRender.root.findAllByType('input').find((node) => node.props.role === 'switch');
		expect(loadingSwitch?.props.disabled).toBe(true);
		loadingRender.unmount();

		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: true }
		};
		const freeRender = renderPicker();
		const freeSwitch = freeRender.root.findAllByType('input').find((node) => node.props.role === 'switch');
		expect(freeSwitch?.props.disabled).toBe(true);
		expect(freeSwitch?.props.checked).toBe(false);
		freeRender.unmount();
	});

	it('previews, resets, and saves Show Pro Badge changes via the floating bar', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 47 },
			showProBadge: { [USER_ID]: false }
		};

		const r = renderPicker();
		const getBadgeSwitch = () => r.root.findAllByType('input').find((node) => node.props.role === 'switch')!;
		expect(getBadgeSwitch().props.disabled).toBe(false);
		expect(getBadgeSwitch().props.checked).toBe(false);
		expect(lastPreviewProps?.draftShowProBadge).toBe(false);

		act(() => {
			(getBadgeSwitch().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});
		expect(getBadgeSwitch().props.checked).toBe(true);
		expect(lastPreviewProps?.draftShowProBadge).toBe(true);
		expect(getBarButtons(r, 'save_changes')).toHaveLength(1);

		act(() => {
			getBarButtons(r, 'reset')[0].props.onClick?.();
		});
		expect(getBadgeSwitch().props.checked).toBe(false);
		expect(lastPreviewProps?.draftShowProBadge).toBe(false);
		expect(getBarButtons(r, 'save_changes')).toHaveLength(0);

		act(() => {
			(getBadgeSwitch().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});

		expect(mockUpdateUserDecoration).toHaveBeenCalledWith({ frame: 47, showProBadge: true });
		expect(mockAddToast).toHaveBeenCalledWith({ message: 'proBadge.saved', type: 'success' });

		r.unmount();
	});
});
