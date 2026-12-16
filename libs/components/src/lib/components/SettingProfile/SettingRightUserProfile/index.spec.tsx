import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import SettingRightUser from './index';

type ElementNode = {
	type: string;
	props: Record<string, unknown> & { children?: unknown; src?: string; className?: string; onClick?: () => void };
	children: unknown[];
	findAll: (predicate: (node: ElementNode) => boolean) => ElementNode[];
};

type RenderResult = {
	root: {
		findAll: (predicate: (node: ElementNode) => boolean) => ElementNode[];
		findAllByType: (type: 'button' | 'h4' | 'img' | 'input' | 'p' | 'textarea') => ElementNode[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

const USER_ID = '1775731111020111872';
const createAction = (type: string, payload: unknown, rejectValue?: unknown) => ({
	type,
	payload,
	unwrap: () => (rejectValue !== undefined ? Promise.reject(rejectValue) : Promise.resolve(payload))
});

const mockDispatch = jest.fn((action: unknown) => {
	const actObj = action as { unwrap?: () => Promise<unknown> } | null | undefined;
	if (actObj && typeof actObj.unwrap === 'function') {
		return actObj;
	}
	return { unwrap: () => Promise.resolve() };
});
const mockUpdateUser = jest.fn(() => Promise.resolve(true));
const mockUpload = jest.fn<() => Promise<{ url: string }>>();
const mockError = jest.fn();
const mockSessionRef = { current: { token: 'alice' } };
let mockAccountId = USER_ID;
const mockFetchUserDecorations = jest.fn((userIds: string[]) => ({ type: 'decorations/fetchUserDecorations', payload: userIds }));
const mockFetchClanBadges = jest.fn((clanIds: string[]) => ({ type: 'clanBadges/fetchClanBadges', payload: clanIds }));
let nextUpdateDecorationReject: unknown;
let nextUpdateMyClanBadgesReject: unknown;
const mockUpdateUserDecoration = jest.fn((arg: unknown) => {
	const err = nextUpdateDecorationReject;
	nextUpdateDecorationReject = undefined;
	return createAction('decorations/updateUserDecoration', arg, err);
});
const mockUpdateMyClanBadges = jest.fn((arg: unknown) => {
	const err = nextUpdateMyClanBadgesReject;
	nextUpdateMyClanBadgesReject = undefined;
	return createAction('decorations/updateMyClanBadges', arg, err);
});
const mockAddToast = jest.fn((payload: unknown) => ({ type: 'toast/addToast', payload }));
let lastPreviewProps: Record<string, unknown> | undefined;

type MockClan = {
	id: string;
	clan_id?: string;
	clan_name: string;
	pro_plan?: boolean;
	logo?: string;
};

type MockBadge = {
	id: string;
	clanId: string;
	name: string;
	icon: number;
	color: number;
};

type MockState = {
	proPlan: boolean;
	frames: Record<string, number | undefined>;
	showProBadge?: Record<string, boolean | undefined>;
	messageClanBadge?: Record<string, string | undefined>;
	profileClanBadges?: Record<string, string[] | undefined>;
	ownClanBadgesLoading?: boolean;
	clans?: MockClan[];
	clanBadges?: Record<string, MockBadge[] | null | undefined>;
};

let mockState: MockState = {
	proPlan: true,
	frames: {},
	showProBadge: {},
	messageClanBadge: {},
	profileClanBadges: {},
	clans: [],
	clanBadges: {}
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

const classifyMockError = (error: unknown): string => {
	const err = error as { code?: number; status?: number; error?: { code?: number } } | null | undefined;
	const code = err?.error?.code ?? err?.code ?? err?.status;
	if (code === 429 || code === 8) return 'rateLimited';
	if (code === 412 || code === 9) return 'notPro';
	if (code === 404 || code === 5) return 'unsupported';
	return 'failed';
};

jest.mock(
	'@mezon/store',
	() => ({
		accountActions: { deleteAccount: jest.fn() },
		clanBadgesActions: {
			requestClanBadgesInView: (clanIds: string[]) => mockFetchClanBadges(clanIds)
		},
		clansActions: { updateUser: jest.fn() },
		classifyDecorationSaveError: (error: unknown) => classifyMockError(error),
		classifyMyClanBadgesSaveError: (error: unknown) => {
			const reason = classifyMockError(error);
			if (reason === 'rateLimited') return 'rateLimited';
			if (reason === 'notPro') return 'notEligible';
			return 'failed';
		},
		selectClanBadgesRequestKey: (_state: unknown, clanIds: readonly string[]) => clanIds.join(),
		decorationsActions: {
			fetchUserDecorations: (userIds: string[]) => mockFetchUserDecorations(userIds),
			markUnconfirmedUserStale: (userId: string) => ({ type: 'decorations/markUnconfirmedUserStale', payload: userId }),
			updateUserDecoration: (arg: unknown) => mockUpdateUserDecoration(arg),
			updateMyClanBadges: (arg: unknown) => mockUpdateMyClanBadges(arg)
		},
		directActions: { updateCurrentUserInDMs: jest.fn() },
		formatClanBadgeRef: (ref?: { clan_id?: string; badge_id?: string; clanId?: string; badgeId?: string } | null) => {
			if (!ref) return '';
			const cid = ref.clanId ?? ref.clan_id;
			const bid = ref.badgeId ?? ref.badge_id;
			return cid && bid && cid !== '0' && bid !== '0' ? `${cid}:${bid}` : '';
		},
		parseClanBadgeRef: (ref: string) => {
			const [clanId, badgeId] = ref.split(':');
			return clanId && badgeId ? { clanId, badgeId } : null;
		},
		selectAccountProPlan: () => mockState.proPlan,
		selectAllClans: () => mockState.clans ?? [],
		selectClanBadgesByClan: () => mockState.clanBadges ?? {},
		selectCurrentClanId: () => 'clan-1',
		selectCurrentUserId: () => mockAccountId,
		selectLogoCustom: () => '',
		selectTheme: () => 'dark',
		selectUserDecorationFrame: (_state: unknown, userId?: string) => (userId ? mockState.frames[userId] : undefined),
		selectUserDecorationMessageClanBadge: (_state: unknown, userId?: string) => (userId ? mockState.messageClanBadge?.[userId] : undefined),
		selectUserDecorationClanBadgesLoaded: () => !mockState.ownClanBadgesLoading,
		selectUserDecorationProfileClanBadges: (_state: unknown, userId?: string) => (userId && mockState.profileClanBadges?.[userId]) || [],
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
		const badgeIcons = jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/clanBadgeIcons');
		return {
			...frames,
			...badgeIcons,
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

jest.mock('react-select', () => ({
	__esModule: true,
	default: (props: Record<string, unknown>) => (
		<div data-testid="clan-badge-select" {...props}>
			{Array.isArray(props.options) && typeof props.formatOptionLabel === 'function'
				? (props.options as unknown[]).map((opt, idx) => <div key={idx}>{(props.formatOptionLabel as (o: unknown) => ReactNode)(opt)}</div>)
				: null}
		</div>
	)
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

const pickerElement = () => (
	<SettingRightUser name="alice" avatar="https://cdn/avt.png" currentDisplayName="Alice" aboutMe="" isDM={false} dob={0} logo="" />
);

const renderPicker = () => {
	let rendered!: RenderResult;
	act(() => {
		rendered = create(pickerElement());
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
	rendered.root
		.findAllByType('button')
		.filter((button) => typeof button.props['aria-pressed'] === 'boolean' && !String(button.props.id ?? '').startsWith('profile-clan-badge-'));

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
		nextUpdateDecorationReject = undefined;
		nextUpdateMyClanBadgesReject = undefined;
		mockState = {
			proPlan: true,
			frames: {},
			showProBadge: {},
			messageClanBadge: {},
			profileClanBadges: {},
			clans: [],
			clanBadges: {}
		};
		lastPreviewProps = undefined;
		mockDispatch.mockClear();
		mockFetchUserDecorations.mockClear();
		mockFetchClanBadges.mockClear();
		mockUpdateUserDecoration.mockClear();
		mockUpdateMyClanBadges.mockClear();
		mockAddToast.mockClear();
		mockUpdateUser.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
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

	it('locks the clan badge choice until the saved one is known, so a save cannot wipe it', () => {
		const badge = { id: 'b-1', clanId: 'c-1', name: 'KOMU', icon: 1, color: 1 };
		for (const ownClanBadgesLoading of [true, false]) {
			mockState = {
				proPlan: false,
				frames: { [USER_ID]: 0 },
				showProBadge: { [USER_ID]: false },
				clans: [{ id: 'c-1', clan_id: 'c-1', clan_name: 'One', pro_plan: true }],
				clanBadges: { 'c-1': [badge] },
				ownClanBadgesLoading
			} as MockState;
			const r = renderPicker();
			const toggle = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'profile-clan-badge-c-1:b-1')[0];
			expect(Boolean(toggle.props.disabled)).toBe(ownClanBadgesLoading);
			r.unmount();
		}
	});

	it('keeps a frame picked while the saved one is still being read, and follows the saved one otherwise', () => {
		const read = (r: RenderResult, frame: number) => {
			mockState = { ...mockState, frames: { [USER_ID]: frame } };
			act(() => r.update(pickerElement()));
		};
		mockState = { proPlan: true, frames: { [USER_ID]: 0 }, showProBadge: { [USER_ID]: false } };
		const r = renderPicker();
		read(r, 5);
		expect(lastPreviewProps?.draftFrame).toBe(5);
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});
		const picked = lastPreviewProps?.draftFrame;
		expect(picked).not.toBe(5);
		read(r, 2);
		expect(lastPreviewProps?.draftFrame).toBe(picked);
		r.unmount();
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

	it('fetches badges only for joined Pro clans and shows an explanatory line when none are eligible', () => {
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			clans: [
				{ id: 'c-free', clan_name: 'Free Clan', pro_plan: false },
				{ id: 'c-pro-empty', clan_name: 'Pro Empty', pro_plan: true }
			],
			clanBadges: { 'c-pro-empty': null }
		};

		const r = renderPicker();
		expect(mockFetchClanBadges).toHaveBeenCalledWith(['c-pro-empty']);
		expect(r.root.findAllByType('p').some((p) => getTextContent(p) === 'clanBadges.noEligibleClans')).toBe(true);
		expect(r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')).toHaveLength(0);
		expect(r.root.findAll((n) => String(n.props['data-testid'] ?? '').startsWith('profile-clan-badges-row-'))).toHaveLength(0);
		r.unmount();
	});

	it('lists several badges of one clan in the searchable message badge dropdown and matches by badge name and clan name', () => {
		const clans: MockClan[] = [
			{ id: 'c-1', clan_name: 'Alpha Clan', pro_plan: true, logo: 'https://cdn/1.png' },
			{ id: 'c-2', clan_name: 'Beta Guild', pro_plan: true },
			{ id: 'c-free', clan_name: 'Free Clan', pro_plan: false }
		];
		const clanBadges: Record<string, MockBadge[]> = {
			'c-1': [
				{ id: 'b-1', clanId: 'c-1', name: 'KOMU', icon: 1, color: 1 },
				{ id: 'b-2', clanId: 'c-1', name: 'Mezoner', icon: 2, color: 2 },
				{ id: 'b-3', clanId: 'c-1', name: 'NCC-rẻ', icon: 3, color: 3 }
			],
			'c-2': [
				{ id: 'b-4', clanId: 'c-2', name: 'Bug Hunter', icon: 4, color: 4 },
				{ id: 'b-5', clanId: 'c-2', name: 'Streamer', icon: 5, color: 5 }
			],
			'c-free': [{ id: 'b-9', clanId: 'c-free', name: 'FREE', icon: 6, color: 6 }]
		};
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: {},
			profileClanBadges: {},
			clans,
			clanBadges
		};

		const r = renderPicker();
		expect(mockFetchClanBadges).toHaveBeenCalledWith(['c-1', 'c-2']);
		expect(r.root.findAllByType('p').some((p) => getTextContent(p) === 'clanBadges.messageBadgeDescription')).toBe(true);

		const selectNode = r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')[0];
		const options = selectNode.props.options as Array<{ value: string; label: string; entry?: unknown }>;
		expect(options.map((o) => o.value)).toEqual(['', 'c-1:b-1', 'c-1:b-2', 'c-1:b-3', 'c-2:b-4', 'c-2:b-5']);

		const chipTitles = selectNode.findAll((n) => n.type === 'span' && typeof n.props.title === 'string').map((n) => n.props.title);
		expect(chipTitles).toEqual(['KOMU', 'Mezoner', 'NCC-rẻ', 'Bug Hunter', 'Streamer']);

		const renderedSelectText = getTextContent(selectNode);
		expect(renderedSelectText).toContain('Alpha Clan');
		expect(renderedSelectText).toContain('Beta Guild');

		const filterOption = selectNode.props.filterOption as (
			option: { label: string; value: string; data: { value: string; label: string; entry?: unknown } },
			rawInput: string
		) => boolean;
		const asFilterOpt = (opt: { value: string; label: string; entry?: unknown }) => ({
			label: opt.label,
			value: opt.value,
			data: opt
		});

		expect(filterOption(asFilterOpt(options[3]), 'ncc-re\u0309')).toBe(true);
		expect(filterOption(asFilterOpt(options[2]), 'mezoner')).toBe(true);
		expect(filterOption(asFilterOpt(options[4]), 'beta')).toBe(true);
		expect(filterOption(asFilterOpt(options[1]), 'alpha')).toBe(true);
		expect(filterOption(asFilterOpt(options[4]), 'alpha')).toBe(false);
		expect(filterOption(asFilterOpt(options[0]), 'none')).toBe(true);
		expect(filterOption(asFilterOpt(options[0]), 'alpha')).toBe(false);

		r.unmount();
	});

	it('renders per-clan toggle buttons, preserves selection order up to 5 across clans, drops a removed badge from count and next save, and saves for non-Pro users', async () => {
		const clans: MockClan[] = [
			{ id: 'c-1', clan_name: 'Alpha', pro_plan: true, logo: 'https://cdn/1.png' },
			{ id: 'c-2', clan_name: 'Beta', pro_plan: true },
			{ id: 'c-3', clan_name: 'Gamma', pro_plan: true },
			{ id: 'c-free', clan_name: 'Free', pro_plan: false }
		];
		const clanBadges: Record<string, MockBadge[]> = {
			'c-1': [
				{ id: 'b-1', clanId: 'c-1', name: 'KOMU', icon: 1, color: 1 },
				{ id: 'b-2', clanId: 'c-1', name: 'Mezoner', icon: 2, color: 2 },
				{ id: 'b-3', clanId: 'c-1', name: 'NCC-rẻ', icon: 3, color: 3 }
			],
			'c-2': [
				{ id: 'b-4', clanId: 'c-2', name: 'Bug Hunter', icon: 4, color: 4 },
				{ id: 'b-5', clanId: 'c-2', name: 'Streamer', icon: 5, color: 5 }
			],
			'c-3': [{ id: 'b-6', clanId: 'c-3', name: 'VIP', icon: 6, color: 6 }],
			'c-free': [{ id: 'b-7', clanId: 'c-free', name: 'FREE', icon: 7, color: 7 }]
		};
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: {},
			profileClanBadges: {},
			clans,
			clanBadges
		};

		const r = renderPicker();
		expect(r.root.findAll((n) => n.props['data-testid'] === 'profile-clan-badges-row-c-1')).toHaveLength(1);
		expect(r.root.findAll((n) => n.props['data-testid'] === 'profile-clan-badges-row-c-2')).toHaveLength(1);
		expect(r.root.findAll((n) => n.props['data-testid'] === 'profile-clan-badges-row-c-3')).toHaveLength(1);
		expect(r.root.findAll((n) => n.props['data-testid'] === 'profile-clan-badges-row-c-free')).toHaveLength(0);

		const selectNode = r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')[0];
		const options = selectNode.props.options as Array<{ value: string; label: string }>;
		act(() => {
			(selectNode.props.onChange as (opt: { value: string; label: string }) => void)(options[2]);
		});
		expect(lastPreviewProps?.draftMessageClanBadge).toEqual(clanBadges['c-1'][1]);

		const getToggle = (ref: string) => r.root.findAllByType('button').find((n) => n.props.id === `profile-clan-badge-${ref}`)!;
		expect(getToggle('c-1:b-1').props.className).toContain('min-h-[28px]');
		expect(getToggle('c-1:b-1').props['aria-pressed']).toBe(false);

		const clickToggle = (ref: string) =>
			act(() => {
				getToggle(ref).props.onClick?.();
			});

		['c-2:b-5', 'c-1:b-2', 'c-3:b-6', 'c-1:b-1', 'c-2:b-4'].forEach(clickToggle);
		expect(getToggle('c-2:b-5').props['aria-pressed']).toBe(true);
		expect(getToggle('c-2:b-5').props.disabled).toBe(false);
		expect(lastPreviewProps?.draftProfileClanBadges).toEqual([
			clanBadges['c-2'][1],
			clanBadges['c-1'][1],
			clanBadges['c-3'][0],
			clanBadges['c-1'][0],
			clanBadges['c-2'][0]
		]);
		expect(getToggle('c-1:b-3').props.disabled).toBe(true);
		expect(r.root.findAllByType('p').some((p) => getTextContent(p) === 'clanBadges.maxReached')).toBe(true);

		mockState = {
			...mockState,
			clanBadges: {
				...clanBadges,
				'c-2': [clanBadges['c-2'][1]]
			}
		};
		act(() => {
			r.update(
				<SettingRightUser name="alice" avatar="https://cdn/avt.png" currentDisplayName="Alice" aboutMe="" isDM={false} dob={0} logo="" />
			);
		});
		expect(r.root.findAllByType('p').some((p) => getTextContent(p) === 'clanBadges.maxReached')).toBe(false);
		expect(getToggle('c-1:b-3').props.disabled).toBe(false);

		clickToggle('c-1:b-3');
		expect(lastPreviewProps?.draftProfileClanBadges).toEqual([
			clanBadges['c-2'][1],
			clanBadges['c-1'][1],
			clanBadges['c-3'][0],
			clanBadges['c-1'][0],
			clanBadges['c-1'][2]
		]);

		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockUpdateMyClanBadges).toHaveBeenCalledWith({
			messageClanBadge: 'c-1:b-2',
			profileClanBadges: ['c-2:b-5', 'c-1:b-2', 'c-3:b-6', 'c-1:b-1', 'c-1:b-3']
		});
		expect(mockUpdateUserDecoration).not.toHaveBeenCalled();
		expect(mockUpdateUser).not.toHaveBeenCalled();
		expect(mockAddToast).toHaveBeenCalledWith({ message: 'clanBadges.saved', type: 'success' });

		r.unmount();
	});

	it('hides ineligible saved choices and drops them on the next save of the clan badges section', async () => {
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: { [USER_ID]: 'c-ineligible:b-x' },
			profileClanBadges: { [USER_ID]: ['c-ineligible:b-x', 'c-1:b-1'] },
			clans: [
				{ id: 'c-1', clan_name: 'One', pro_plan: true },
				{ id: 'c-2', clan_name: 'Two', pro_plan: true },
				{ id: 'c-ineligible', clan_name: 'Ineligible', pro_plan: false }
			],
			clanBadges: {
				'c-1': [{ id: 'b-1', clanId: 'c-1', name: 'ONE', icon: 1, color: 1 }],
				'c-2': [{ id: 'b-2', clanId: 'c-2', name: 'TWO', icon: 2, color: 2 }]
			}
		};

		const r = renderPicker();
		expect(getBarButtons(r, 'save_changes')).toHaveLength(0);
		expect(lastPreviewProps?.draftMessageClanBadge).toBeNull();
		expect(lastPreviewProps?.draftProfileClanBadges).toEqual([{ id: 'b-1', clanId: 'c-1', name: 'ONE', icon: 1, color: 1 }]);

		const selectNode = r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')[0];
		expect((selectNode.props.value as { value: string }).value).toBe('');
		const options = selectNode.props.options as Array<{ value: string }>;
		act(() => {
			(selectNode.props.onChange as (opt: { value: string }) => void)(options[2]);
		});

		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockUpdateMyClanBadges).toHaveBeenCalledWith({
			messageClanBadge: 'c-2:b-2',
			profileClanBadges: ['c-1:b-1']
		});

		r.unmount();
	});

	it('keeps worn badges of a Pro clan whose set is not loaded when another clan changes', async () => {
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: { [USER_ID]: 'c-2:b-2' },
			profileClanBadges: { [USER_ID]: ['c-2:b-2', 'c-1:b-1'] },
			clans: [
				{ id: 'c-1', clan_name: 'One', pro_plan: true },
				{ id: 'c-2', clan_name: 'Two', pro_plan: true }
			],
			clanBadges: { 'c-1': [{ id: 'b-1', clanId: 'c-1', name: 'ONE', icon: 1, color: 1 }] }
		};

		const r = renderPicker();
		expect(getBarButtons(r, 'save_changes')).toHaveLength(0);
		act(() => {
			r.root.findAll((n) => n.type === 'button' && n.props['data-testid'] === 'profile-clan-badge-c-1:b-1')[0].props.onClick?.();
		});
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockUpdateMyClanBadges).toHaveBeenCalledWith({ messageClanBadge: 'c-2:b-2', profileClanBadges: ['c-2:b-2'] });
		r.unmount();
	});

	it('saves clan badges and frame in one click and keeps the frame in the form when only its save fails', async () => {
		mockState = {
			proPlan: true,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: {},
			profileClanBadges: {},
			clans: [{ id: 'c-1', clan_name: 'One', pro_plan: true }],
			clanBadges: { 'c-1': [{ id: 'b-1', clanId: 'c-1', name: 'ONE', icon: 1, color: 1 }] }
		};

		const r = renderPicker();
		const selectNode = r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')[0];
		const options = selectNode.props.options as Array<{ value: string }>;
		act(() => {
			(selectNode.props.onChange as (opt: { value: string }) => void)(options[1]);
		});
		act(() => {
			getTileButtons(r)[31].props.onClick?.();
		});

		await act(async () => {
			await (getBarButtons(r, 'save_changes')[0].props.onClick as () => Promise<void>)();
		});
		expect(mockUpdateMyClanBadges).toHaveBeenCalledTimes(1);
		expect(mockUpdateUserDecoration).toHaveBeenCalledTimes(1);
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'proAvatarFrame.saved', type: 'success' });

		mockUpdateMyClanBadges.mockClear();
		mockUpdateUserDecoration.mockClear();
		nextUpdateDecorationReject = { status: 500 };
		await act(async () => {
			await (getBarButtons(r, 'save_changes')[0].props.onClick as () => Promise<void>)();
		});
		expect(mockUpdateMyClanBadges).toHaveBeenCalledTimes(1);
		expect(mockUpdateUserDecoration).toHaveBeenCalledTimes(1);
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanBadges.partialSaveFailed', type: 'error' });
		expect(getTileButtons(r)[31].props['aria-pressed']).toBe(true);
		expect(getBarButtons(r, 'save_changes')).toHaveLength(1);

		r.unmount();
	});

	it('shows distinct error toasts for clan badge rateLimited, notEligible, and saveFailed', async () => {
		mockState = {
			proPlan: false,
			frames: { [USER_ID]: 0 },
			showProBadge: { [USER_ID]: false },
			messageClanBadge: {},
			profileClanBadges: {},
			clans: [{ id: 'c-1', clan_name: 'One', pro_plan: true }],
			clanBadges: { 'c-1': [{ id: 'b-1', clanId: 'c-1', name: 'ONE', icon: 1, color: 1 }] }
		};

		const r = renderPicker();
		const selectNode = r.root.findAll((n) => n.props['data-testid'] === 'clan-badge-select')[0];
		const options = selectNode.props.options as Array<{ value: string }>;
		act(() => {
			(selectNode.props.onChange as (opt: { value: string }) => void)(options[1]);
		});

		nextUpdateMyClanBadgesReject = { code: 8 };
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanBadges.rateLimited', type: 'error' });

		nextUpdateMyClanBadgesReject = { code: 9 };
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanBadges.notEligible', type: 'error' });

		nextUpdateMyClanBadgesReject = { status: 500 };
		await act(async () => {
			getBarButtons(r, 'save_changes')[0].props.onClick?.();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanBadges.saveFailed', type: 'error' });

		r.unmount();
	});
});
