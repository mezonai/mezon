import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import SettingEmoji from './SettingEmoji';
import SettingSoundEffect from './SettingSoundEffect';

type Node = { props: { children?: ReactNode } };
type RenderResult = {
	root: { findAllByType: (type: string) => Node[] };
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (fn: () => void) => void;
	create: (element: ReactElement) => RenderResult;
}>('react-test-renderer');

let mockIsClanPro = false;
let mockEmojis: Array<{ id: string; is_for_sale?: boolean }> = [];
let mockSounds: Array<{ id: string; shortname?: string; source?: string; is_for_sale?: boolean }> = [];
let mockClanId = 'clan-1';
const mockDispatch = jest.fn();

jest.mock('@mezon/core', () => ({ useEnsureClanMembers: () => undefined, usePermissionChecker: () => [false] }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		emojiSuggestionActions: { fetchEmoji: (payload: unknown) => ({ type: 'emoji/fetch', payload }) },
		selectAccountProPlan: () => false,
		selectAudioByClanId: () => mockSounds,
		selectCurrentClanId: () => mockClanId,
		selectCurrentClanProPlan: () => mockIsClanPro,
		selectCurrentUserId: () => 'user-1',
		selectEmojiByClanId: () => mockEmojis,
		selectMemberClanByUserId: () => null,
		settingClanStickerActions: { openModalInChild: jest.fn(), closeModalInChild: jest.fn() },
		soundEffectActions: {
			fetchSoundByUserId: jest.fn(() => ({ type: 'sound/fetch' })),
			deleteSound: Object.assign(jest.fn(), { fulfilled: { match: () => false } })
		},
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {}, MzIcons40: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/planLimits'),
		EPermission: { manageClan: 1 },
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key}:${JSON.stringify(opts)}` : key) })
}));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn() } }));
jest.mock('../../components', () => ({ ModalErrorTypeUpload: () => null, ModalLayout: () => null, ModalOverData: () => null }));
jest.mock('./SettingSticker/ModalEditSticker', () => ({ __esModule: true, default: () => null, EGraphicType: { EMOJI: 0 } }));
jest.mock('./SettingEmoji/SettingEmojiList', () => () => null);
jest.mock('./SettingSoundEffect/ModalUploadSound', () => () => null);
jest.mock('../ModalConfirm', () => () => null);
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));

const makeItems = (used: number, forSale = 0) => [
	...Array.from({ length: used }, (_, i) => ({ id: `u-${i}`, is_for_sale: false })),
	...Array.from({ length: forSale }, (_, i) => ({ id: `s-${i}`, is_for_sale: true }))
];

const hasSlotText = (r: RenderResult, key: string, left: number) =>
	r.root.findAllByType('p').some((n) => n.props.children === `${key}:${JSON.stringify({ left })}`);

beforeEach(() => {
	mockIsClanPro = false;
	mockEmojis = [];
	mockSounds = [];
	mockClanId = 'clan-1';
	mockDispatch.mockClear();
});

describe('ClanSettings slot availability', () => {
	it.each([
		['emoji free empty', 'emoji', false, 0, 0, 100],
		['emoji free used', 'emoji', false, 12, 0, 88],
		['emoji pro used', 'emoji', true, 12, 0, 488],
		['emoji ignores for-sale', 'emoji', false, 10, 5, 90],
		['emoji clamped at zero', 'emoji', false, 105, 0, 0],
		['sound free empty', 'sound', false, 0, 0, 10],
		['sound free used', 'sound', false, 3, 0, 7],
		['sound pro used', 'sound', true, 3, 0, 97],
		['sound ignores for-sale', 'sound', false, 4, 3, 6],
		['sound clamped at zero', 'sound', false, 12, 0, 0]
	])('%s', (_, kind, clanPro, used, forSale, expected) => {
		mockIsClanPro = clanPro;
		const key = kind === 'emoji' ? 'clanEmojiSetting:emojiList.slotsAvailable' : 'main.slotsAvailable';
		const element = kind === 'emoji' ? <SettingEmoji parentRef={{ current: null }} /> : <SettingSoundEffect />;
		if (kind === 'emoji') mockEmojis = makeItems(used, forSale);
		else mockSounds = makeItems(used, forSale);
		let r!: RenderResult;
		act(() => {
			r = create(element);
		});
		expect(hasSlotText(r, key, expected)).toBe(true);
		r.unmount();
	});

	it.each([
		['emoji', 'clanEmojiSetting:emojiList.slotsAvailable', 100],
		['sound', 'main.slotsAvailable', 10]
	])('updates %s slot count after adding and removing an item', (kind, key, limit) => {
		const render = () => (kind === 'emoji' ? <SettingEmoji parentRef={{ current: null }} /> : <SettingSoundEffect />);
		const setItems = (used: number) => {
			if (kind === 'emoji') mockEmojis = makeItems(used);
			else mockSounds = makeItems(used);
		};
		let r!: RenderResult;
		setItems(2);
		act(() => {
			r = create(render());
		});
		expect(hasSlotText(r, key, limit - 2)).toBe(true);
		setItems(3);
		act(() => {
			r.update(render());
		});
		expect(hasSlotText(r, key, limit - 3)).toBe(true);
		setItems(1);
		act(() => {
			r.update(render());
		});
		expect(hasSlotText(r, key, limit - 1)).toBe(true);
		r.unmount();
	});

	it('asks for the emoji of a clan once each time its page opens', () => {
		const asked = () => mockDispatch.mock.calls.map(([action]) => (action as { payload: unknown }).payload);
		let r!: RenderResult;
		act(() => {
			r = create(<SettingEmoji parentRef={{ current: null }} />);
		});
		mockEmojis = makeItems(3);
		act(() => {
			r.update(<SettingEmoji parentRef={{ current: null }} />);
		});
		expect(asked()).toEqual([{ clanId: 'clan-1' }]);
		mockClanId = 'clan-2';
		act(() => {
			r.update(<SettingEmoji parentRef={{ current: null }} />);
		});
		expect(asked()).toEqual([{ clanId: 'clan-1' }, { clanId: 'clan-2' }]);
		r.unmount();
	});
});
