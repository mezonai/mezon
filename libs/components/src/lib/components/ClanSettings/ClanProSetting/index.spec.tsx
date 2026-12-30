import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import ClanProSetting from './index';

type NodeInstance = { type: unknown; props: Record<string, unknown>; children: unknown[] };
type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => NodeInstance[];
		findAll: (predicate: (node: NodeInstance) => boolean) => NodeInstance[];
	};
	toJSON: () => unknown;
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

type MockBadge = {
	id: string;
	clanId: string;
	name: string;
	icon: number;
	color: number;
};

type MockState = {
	currentClan: {
		clan_id: string;
		clan_name: string;
		pro_plan: boolean;
		frame: number;
		prevent_anonymous: boolean;
		welcome_channel_id: string;
		logo?: string;
	} | null;
	savedBadges: MockBadge[] | null | undefined;
	userProfile: { user?: { display_name?: string; username?: string } } | null;
};

let mockState: MockState;

const mockDispatch = jest.fn();
const mockUpdateClan = jest.fn();
const mockUpdateClanBadges = jest.fn();
const mockFetchClanBadges = jest.fn();
const mockUseClanBadgesInView = jest.fn();
const mockAddToast = jest.fn();

jest.mock(
	'@mezon/store',
	() => ({
		clanBadgesActions: {
			fetchClanBadges: (ids: string[]) => mockFetchClanBadges(ids),
			updateClanBadges: (arg: unknown) => mockUpdateClanBadges(arg)
		},
		clansActions: {
			updateClan: (arg: unknown) => mockUpdateClan(arg)
		},
		classifyClanBadgeSaveError: (err: unknown) => {
			const e = err as { code?: number; status?: number; error?: { code?: number } } | null;
			const code = e?.error?.code ?? e?.code ?? e?.status;
			if (code === 400 || code === 3) return 'invalidName';
			if (code === 412 || code === 9) return 'notPro';
			if (code === 404 || code === 5) return 'notFound';
			return 'failed';
		},
		selectAllAccount: (state: MockState) => state.userProfile,
		selectClanBadges: (state: MockState) => state.savedBadges,
		selectCurrentClan: (state: MockState) => state.currentClan,
		toastActions: {
			addToast: (arg: unknown) => mockAddToast(arg)
		},
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: MockState) => unknown) => selector(mockState)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Image: ({ src, className }: { src: string; className?: string }) => <img src={src} className={className} alt="" />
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
			createImgproxyUrl: (url: string) => url,
			generateE2eId: (id: string) => id
		};
	},
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: MockState) => unknown) => selector(mockState)
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('../../ProfileBadges', () => ({
	ProAvatarFrame: ({ children }: { children: ReactNode }) => children,
	useClanBadgesInView: (clanIds: string[]) => mockUseClanBadgesInView(clanIds),
	ClanBadgeChip: ({ badge }: { badge?: { name?: string; icon?: number; color?: number } | null }) =>
		badge?.name ? <span data-testid="chip-preview">{`${badge.name}:${badge.icon ?? 0}:${badge.color ?? 0}`}</span> : null
}));

jest.mock('../ClanSettingOverview/ModalSaveChanges', () => ({
	__esModule: true,
	default: ({ onSave, onReset, disableSave }: { onSave: () => void; onReset: () => void; disableSave?: boolean }) => (
		<div data-testid="save-bar">
			<button type="button" onClick={onReset}>
				reset-action
			</button>
			<button type="button" disabled={disableSave} onClick={onSave}>
				save-action
			</button>
		</div>
	)
}));

const createUnwrapAction = (payload: unknown) => {
	let rejectNext: unknown;
	const action = {
		type: 'mock',
		payload,
		unwrap: () => (rejectNext !== undefined ? Promise.reject(rejectNext) : Promise.resolve(payload)),
		_setReject: (err: unknown) => {
			rejectNext = err;
		}
	};
	return action;
};

describe('ClanProSetting', () => {
	let nextUpdateClanReject: unknown;
	let nextUpdateBadgesReject: unknown;

	beforeEach(() => {
		nextUpdateClanReject = undefined;
		nextUpdateBadgesReject = undefined;
		mockState = {
			currentClan: {
				clan_id: 'clan-1',
				clan_name: 'Alpha',
				pro_plan: true,
				frame: 0,
				prevent_anonymous: false,
				welcome_channel_id: ''
			},
			savedBadges: null,
			userProfile: { user: { display_name: 'Alice', username: 'alice' } }
		};
		mockDispatch.mockReset().mockImplementation((action: unknown) => {
			const actObj = action as { unwrap?: () => Promise<unknown> };
			if (actObj && typeof actObj.unwrap === 'function') {
				return actObj;
			}
			return action;
		});
		mockUpdateClan.mockReset().mockImplementation((arg: unknown) => {
			const action = createUnwrapAction(arg);
			if (nextUpdateClanReject !== undefined) {
				action._setReject(nextUpdateClanReject);
			}
			return action;
		});
		mockUpdateClanBadges.mockReset().mockImplementation((arg: unknown) => {
			const action = createUnwrapAction(arg);
			if (nextUpdateBadgesReject !== undefined) {
				action._setReject(nextUpdateBadgesReject);
			}
			return action;
		});
		mockFetchClanBadges.mockReset().mockImplementation((ids: unknown) => ({ type: 'clanBadges/fetch', payload: ids }));
		mockAddToast.mockReset();
	});

	const renderComponent = async () => {
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<ClanProSetting />);
		});
		return renderer;
	};

	const findButton = (renderer: TestRenderer, textOrLabel: string) =>
		renderer.root.findAllByType('button').find((btn) => btn.props['aria-label'] === textOrLabel || btn.children.includes(textOrLabel));

	const getNameInput = (renderer: TestRenderer) => {
		const input = renderer.root.findAllByType('input').find((node) => node.props.id === 'clan-badge-name-input');
		if (!input) {
			throw new Error('clan-badge-name-input not found');
		}
		return input;
	};

	it('saves only the changed part (frame only, badge list only, or both)', async () => {
		const renderer = await renderComponent();
		expect(mockUseClanBadgesInView).toHaveBeenCalledWith(['clan-1']);

		const frameButton = renderer.root
			.findAllByType('button')
			.find((btn) => btn.props['aria-pressed'] === false && !btn.props['aria-label'] && !btn.props['data-testid']);
		await act(async () => {
			(frameButton?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClan).toHaveBeenCalledTimes(1);
		expect(mockUpdateClanBadges).not.toHaveBeenCalled();

		await act(async () => {
			(findButton(renderer, 'reset-action')?.props.onClick as () => void)();
		});
		mockUpdateClan.mockClear();

		await act(async () => {
			(findButton(renderer, 'clanPro.badge.add')?.props.onClick as () => void)();
		});
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'KOMU' } });
		});
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.colors.blackRed')?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'lightning')?.props.onClick as () => void)();
		});
		const previews = renderer.root.findAll((node) => node.props?.['data-testid'] === 'chip-preview');
		expect(previews.some((node) => node.children[0] === 'KOMU:8:1')).toBe(true);

		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).toHaveBeenCalledWith({
			clanId: 'clan-1',
			badges: [{ id: '0', name: 'KOMU', icon: 8, color: 1 }]
		});
		expect(mockUpdateClan).not.toHaveBeenCalled();

		mockUpdateClanBadges.mockClear();
		await act(async () => {
			(frameButton?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClan).toHaveBeenCalledTimes(1);
		expect(mockUpdateClanBadges).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it('handles IME composition, decomposed NCC-rẻ, người, 7th char limit, invalid name block, and server errors including NotFound reload', async () => {
		const renderer = await renderComponent();

		await act(async () => {
			(findButton(renderer, 'clanPro.badge.add')?.props.onClick as () => void)();
		});

		await act(async () => {
			(getNameInput(renderer).props.onCompositionStart as () => void)();
		});
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string }; nativeEvent: { isComposing: boolean } }) => void)({
				target: { value: 'NCC-re\u0309!' },
				nativeEvent: { isComposing: true }
			});
		});
		expect(getNameInput(renderer).props.value).toBe('NCC-re\u0309!');

		await act(async () => {
			(getNameInput(renderer).props.onCompositionEnd as (e: { currentTarget: { value: string } }) => void)({
				currentTarget: { value: 'NCC-re\u0309!' }
			});
		});
		expect(getNameInput(renderer).props.value).toBe('NCC-rẻ');

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'người' } });
		});
		expect(getNameInput(renderer).props.value).toBe('người');

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: '1234567' } });
		});
		expect(getNameInput(renderer).props.value).toBe('123456');

		for (const [isComposing, shown] of [
			[true, '12345678'],
			[false, '123456']
		] as const) {
			await act(async () => {
				(getNameInput(renderer).props.onChange as (e: { target: { value: string }; nativeEvent: { isComposing: boolean } }) => void)({
					target: { value: '12345678' },
					nativeEvent: { isComposing }
				});
			});
			expect(getNameInput(renderer).props.value).toBe(shown);
		}

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'a' } });
		});
		expect(renderer.root.findAll((node) => node.props?.role === 'alert')[0].children).toEqual(['clanPro.badge.invalidName']);

		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).not.toHaveBeenCalled();

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'NCC-rẻ' } });
		});

		nextUpdateBadgesReject = { code: 400 };
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanPro.badge.invalidName', type: 'error' });
		expect(
			renderer.root.findAll((node) => node.props?.role === 'alert').some((node) => node.children.includes('clanPro.badge.invalidName'))
		).toBe(true);

		nextUpdateBadgesReject = { code: 9 };
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanPro.badge.needsPro', type: 'error' });

		mockFetchClanBadges.mockClear();
		nextUpdateBadgesReject = { status: 404, code: 5 };
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockAddToast).toHaveBeenLastCalledWith({ message: 'clanPro.badge.changedByOther', type: 'error' });
		expect(mockFetchClanBadges).toHaveBeenCalledWith(['clan-1']);
		expect(
			renderer.root.findAll((node) => node.props?.role === 'alert').some((node) => node.children.includes('clanPro.badge.changedByOther'))
		).toBe(true);
		renderer.unmount();
	});

	it('supports adding up to three badges, editing existing badges, removing one, and resetting changes', async () => {
		mockState = {
			...mockState,
			savedBadges: [
				{ id: '10', clanId: 'clan-1', name: 'KOMU', icon: 18, color: 1 },
				{ id: '11', clanId: 'clan-1', name: 'Mezon', icon: 14, color: 2 }
			]
		};
		const renderer = await renderComponent();

		expect(findButton(renderer, 'clanPro.badge.add')).toBeDefined();
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.add')?.props.onClick as () => void)();
		});
		expect(findButton(renderer, 'clanPro.badge.add')).toBeUndefined();

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'NCC-rẻ' } });
		});
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.colors.black')?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'fire')?.props.onClick as () => void)();
		});

		await act(async () => {
			(renderer.root.findAll((node) => node.props?.['data-testid'] === 'clan-badge-tile-0')[0].props.onClick as () => void)();
		});
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'KOMU 2' } });
		});
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.remove')?.props.onClick as () => void)();
		});
		expect(findButton(renderer, 'clanPro.badge.add')).toBeDefined();

		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).toHaveBeenCalledWith({
			clanId: 'clan-1',
			badges: [
				{ id: '11', name: 'Mezon', icon: 14, color: 2 },
				{ id: '0', name: 'NCC-rẻ', icon: 4, color: 3 }
			]
		});

		await act(async () => {
			(findButton(renderer, 'reset-action')?.props.onClick as () => void)();
		});
		expect(renderer.root.findAll((node) => Boolean(node.props?.['data-testid']?.toString().startsWith('clan-badge-tile-')))).toHaveLength(2);
		expect(renderer.root.findAll((node) => node.props?.['data-testid'] === 'save-bar')).toHaveLength(0);
		renderer.unmount();
	});

	it('disables adding and editing without Pro while allowing removal of existing badges', async () => {
		mockState = {
			...mockState,
			currentClan: {
				clan_id: 'clan-1',
				clan_name: 'Alpha',
				pro_plan: false,
				frame: 0,
				prevent_anonymous: false,
				welcome_channel_id: ''
			},
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'OLD', icon: 4, color: 2 }]
		};
		const renderer = await renderComponent();

		expect(findButton(renderer, 'clanPro.badge.add')?.props.disabled).toBe(true);
		expect(getNameInput(renderer).props.disabled).toBe(true);
		expect(findButton(renderer, 'clanPro.badge.colors.red')?.props.disabled).toBe(true);
		expect(findButton(renderer, 'fire')?.props.disabled).toBe(true);
		const removeButton = findButton(renderer, 'clanPro.badge.remove');
		expect(removeButton).toBeDefined();

		await act(async () => {
			(removeButton?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).toHaveBeenCalledWith({ clanId: 'clan-1', badges: [] });
		expect(mockUpdateClan).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('blocks adding and badge saving while the badge set is undefined, retries fetch on Add badge, and allows adding once null', async () => {
		mockState = {
			...mockState,
			savedBadges: undefined
		};
		const renderer = await renderComponent();
		expect(mockUseClanBadgesInView).toHaveBeenCalledWith(['clan-1']);

		mockFetchClanBadges.mockClear();
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.add')?.props.onClick as () => void)();
		});
		expect(renderer.root.findAll((node) => node.props?.['data-testid'] === 'clan-badge-tile-0')).toHaveLength(0);
		expect(renderer.root.findAllByType('input').find((node) => node.props.id === 'clan-badge-name-input')).toBeUndefined();
		expect(mockFetchClanBadges).toHaveBeenCalledWith(['clan-1']);
		expect(renderer.root.findAll((node) => node.props?.['data-testid'] === 'save-bar')).toHaveLength(0);

		const frameButton = renderer.root
			.findAllByType('button')
			.find((btn) => btn.props['aria-pressed'] === false && !btn.props['aria-label'] && !btn.props['data-testid']);
		await act(async () => {
			(frameButton?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClan).toHaveBeenCalledTimes(1);
		expect(mockUpdateClanBadges).not.toHaveBeenCalled();

		mockState = {
			...mockState,
			savedBadges: null
		};
		await act(async () => {
			renderer.update(<ClanProSetting />);
		});
		await act(async () => {
			(findButton(renderer, 'clanPro.badge.add')?.props.onClick as () => void)();
		});
		expect(renderer.root.findAll((node) => node.props?.['data-testid'] === 'clan-badge-tile-0')).toHaveLength(1);
		expect(getNameInput(renderer)).toBeDefined();
		renderer.unmount();
	});

	it('notifies with changedByOther and preserves unsaved frame when badges change externally during unsaved badge edits, with no notice when unedited or on own save', async () => {
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'KOMU', icon: 1, color: 1 }]
		};
		const renderer = await renderComponent();

		const frameButton = renderer.root
			.findAllByType('button')
			.find((btn) => btn.props['aria-pressed'] === false && !btn.props['aria-label'] && !btn.props['data-testid']);
		await act(async () => {
			(frameButton?.props.onClick as () => void)();
		});
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'KOMU 2' } });
		});

		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'OTHER', icon: 2, color: 2 }]
		};
		await act(async () => {
			renderer.update(<ClanProSetting />);
		});
		expect(getNameInput(renderer).props.value).toBe('OTHER');
		expect(
			renderer.root.findAll((node) => node.props?.role === 'alert').some((node) => node.children.includes('clanPro.badge.changedByOther'))
		).toBe(true);
		expect(mockAddToast).toHaveBeenCalledWith({ message: 'clanPro.badge.changedByOther', type: 'info' });
		const pressedFrameButton = renderer.root
			.findAllByType('button')
			.find((btn) => btn.props['aria-pressed'] === true && !btn.props['aria-label'] && !btn.props['data-testid']);
		expect(pressedFrameButton).toBeDefined();
		expect(renderer.root.findAll((node) => node.props?.['data-testid'] === 'save-bar')).toHaveLength(1);
		renderer.unmount();

		mockAddToast.mockClear();
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'KOMU', icon: 1, color: 1 }]
		};
		const uneditedRenderer = await renderComponent();
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'OTHER', icon: 2, color: 2 }]
		};
		await act(async () => {
			uneditedRenderer.update(<ClanProSetting />);
		});
		expect(getNameInput(uneditedRenderer).props.value).toBe('OTHER');
		expect(
			uneditedRenderer.root
				.findAll((node) => node.props?.role === 'alert')
				.some((node) => node.children.includes('clanPro.badge.changedByOther'))
		).toBe(false);
		expect(mockAddToast).not.toHaveBeenCalled();
		uneditedRenderer.unmount();

		mockAddToast.mockClear();
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'KOMU', icon: 1, color: 1 }]
		};
		const ownSaveRenderer = await renderComponent();
		await act(async () => {
			(getNameInput(ownSaveRenderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Mezon' } });
		});
		await act(async () => {
			(findButton(ownSaveRenderer, 'save-action')?.props.onClick as () => void)();
		});
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'Mezon', icon: 1, color: 1 }]
		};
		await act(async () => {
			ownSaveRenderer.update(<ClanProSetting />);
		});
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'Mezon', icon: 1, color: 1 }]
		};
		await act(async () => {
			ownSaveRenderer.update(<ClanProSetting />);
		});
		expect(
			ownSaveRenderer.root
				.findAll((node) => node.props?.role === 'alert')
				.some((node) => node.children.includes('clanPro.badge.changedByOther'))
		).toBe(false);
		expect(mockAddToast).toHaveBeenCalledTimes(1);
		expect(mockAddToast).toHaveBeenCalledWith({ message: 'clanPro.badge.saved', type: 'success' });
		ownSaveRenderer.unmount();
	});

	it('keeps an unchanged saved 9-char badge valid on color save, refuses growth past it, refuses edited 8-char save, and saves at 6 chars', async () => {
		mockState = {
			...mockState,
			savedBadges: [{ id: '10', clanId: 'clan-1', name: 'MezonTeam', icon: 1, color: 1 }]
		};
		const renderer = await renderComponent();

		expect(renderer.root.findAllByType('span').some((node) => node.children.join('') === '9/6')).toBe(true);
		expect(renderer.root.findAll((node) => node.props?.role === 'alert')).toHaveLength(0);

		await act(async () => {
			(findButton(renderer, 'clanPro.badge.colors.red')?.props.onClick as () => void)();
		});
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).toHaveBeenCalledWith({
			clanId: 'clan-1',
			badges: [{ id: '10', name: 'MezonTeam', icon: 1, color: 2 }]
		});

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'MezonTeams' } });
		});
		expect(getNameInput(renderer).props.value).toBe('MezonTeam');

		await act(async () => {
			(getNameInput(renderer).props.onCompositionStart as () => void)();
		});
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string }; nativeEvent: { isComposing: boolean } }) => void)({
				target: { value: 'MezonTeams' },
				nativeEvent: { isComposing: true }
			});
		});
		await act(async () => {
			(getNameInput(renderer).props.onCompositionEnd as (e: { currentTarget: { value: string } }) => void)({
				currentTarget: { value: 'MezonTeams' }
			});
		});
		expect(getNameInput(renderer).props.value).toBe('MezonTeam');

		mockUpdateClanBadges.mockClear();
		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'MezonTea' } });
		});
		expect(getNameInput(renderer).props.value).toBe('MezonTea');
		expect(renderer.root.findAllByType('span').some((node) => node.children.join('') === '8/6')).toBe(true);
		expect(renderer.root.findAll((node) => node.props?.role === 'alert')[0].children).toEqual(['clanPro.badge.invalidName']);
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).not.toHaveBeenCalled();

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'MezonTeam' } });
		});
		expect(getNameInput(renderer).props.value).toBe('MezonTeam');
		expect(renderer.root.findAll((node) => node.props?.role === 'alert')).toHaveLength(0);

		await act(async () => {
			(getNameInput(renderer).props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'MezonT' } });
		});
		expect(getNameInput(renderer).props.value).toBe('MezonT');
		expect(renderer.root.findAll((node) => node.props?.role === 'alert')).toHaveLength(0);
		await act(async () => {
			(findButton(renderer, 'save-action')?.props.onClick as () => void)();
		});
		expect(mockUpdateClanBadges).toHaveBeenCalledWith({
			clanId: 'clan-1',
			badges: [{ id: '10', name: 'MezonT', icon: 1, color: 2 }]
		});
		renderer.unmount();
	});

	it.each([31, 42])('renders 42 clan frames and saves clan_pro frame %i', async (frame) => {
		const r = await renderComponent();
		const btns = r.root.findAllByType('button').filter((btn) => typeof btn.props['aria-pressed'] === 'boolean');
		expect(btns).toHaveLength(43);
		await act(async () => (btns[frame].props.onClick as () => void)());
		await act(async () => (findButton(r, 'save-action')?.props.onClick as () => void)());
		expect(mockUpdateClan).toHaveBeenLastCalledWith(expect.objectContaining({ request: expect.objectContaining({ frame }) }));
		r.unmount();
	});
});
