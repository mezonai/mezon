import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as ReactTypes from 'react';
import type { ReactElement, ReactNode } from 'react';
import ModalUploadSound from './ModalUploadSound';

type Node = { props: Record<string, unknown> };
type RenderResult = { root: { findAllByType: (type: string) => Node[] }; unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (fn: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement, options?: { createNodeMock: (element: ReactElement) => unknown }) => RenderResult;
}>('react-test-renderer');
const { CLAN_UPLOAD_LIMITS_FREE, CLAN_UPLOAD_LIMITS_PRO } = jest.requireActual<{
	CLAN_UPLOAD_LIMITS_FREE: { sounds: number; soundMb: number };
	CLAN_UPLOAD_LIMITS_PRO: { soundMb: number };
}>('../../../../../../utils/src/lib/utils/planLimits');
const aboveFree = CLAN_UPLOAD_LIMITS_FREE.soundMb * 1024 * 1024 + 1;
const abovePro = CLAN_UPLOAD_LIMITS_PRO.soundMb * 1024 * 1024 + 1;
const mockDispatch = jest.fn();
const mockUploadEmoticon = jest.fn<() => Promise<{ url: string }>>();
let mockIsClanPro = false;
let mockIsUserPro = false;
let mockSounds: Array<{ id: string; is_for_sale?: boolean }> = [];

jest.mock(
	'@mezon/store',
	() => ({
		MediaType: { STICKER: 0, AUDIO: 1 },
		planLimitActions: { show: (payload: unknown) => ({ type: 'planLimit/show', payload }) },
		selectAccountProPlan: () => mockIsUserPro,
		selectAudioByClanId: () => mockSounds,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanProPlan: () => mockIsClanPro,
		soundEffectActions: {
			createSound: Object.assign(jest.fn(), { rejected: { match: () => false } }),
			updateSound: () => ({ type: 'sound/update' })
		},
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		WINDOW_EVENTS: { mouseMove: 'mousemove', mouseUp: 'mouseup' },
		handleUploadEmoticon: (...args: unknown[]) => mockUploadEmoticon(...(args as [])),
		useMezon: () => ({ sessionRef: { current: { token: 's' } }, clientRef: { current: {} } })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => {
		const React = jest.requireActual<typeof ReactTypes>('react');
		return {
			InputField: (p: Record<string, unknown>) => React.createElement('input', { ...p, 'data-testid': 'name-input' }),
			MezonIcon: () => null,
			Modal: ({ children }: { children?: ReactNode }) => children ?? null,
			MzIcons16: {},
			MzIcons20: {},
			MzIcons48: {}
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/planLimits'),
		generateE2eId: (id: string) => id,
		getIdSaleItemFromSource: () => 's-new'
	}),
	{ virtual: true }
);
jest.mock('@theinternetfolks/snowflake', () => ({ Snowflake: { generate: () => 'sf-1' } }));
jest.mock('react-i18next', () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('./AudioVisualizer', () => () => null);
jest.mock('../../ModalValidateFile/ModalOverData', () => {
	const React = jest.requireActual<typeof ReactTypes>('react');
	return {
		ModalErrorTypeUploadVoice: () => null,
		ModalOverData: ({ open, size }: { open?: boolean; size?: string }) =>
			open ? React.createElement('div', { 'data-testid': 'size-notice', 'data-size': size }) : null
	};
});

const hasSizeNotice = (r: RenderResult) => r.root.findAllByType('div').some((n) => n.props['data-testid'] === 'size-notice');
const chooseFile = async (size: number, onSuccess = jest.fn()) => {
	let r!: RenderResult;
	await act(async () => {
		r = create(<ModalUploadSound onSuccess={onSuccess} onClose={jest.fn()} />);
	});
	const fileInput = r.root.findAllByType('input').find((n) => n.props.type === 'file');
	await act(async () => {
		(fileInput?.props.onChange as (e: unknown) => void)({
			target: { files: [{ type: 'audio/mpeg', size, name: 'beep.mp3', arrayBuffer: async () => new ArrayBuffer(4) }] }
		});
	});
	return r;
};
const fillAndUpload = async (onSuccess: jest.Mock) => {
	const r = await chooseFile(128, onSuccess);
	const nameInput = r.root.findAllByType('input').find((n) => n.props['data-testid'] === 'name-input');
	await act(async () => (nameInput?.props.onChange as (e: unknown) => void)({ target: { value: 'airhorn' } }));
	const uploadBtn = r.root.findAllByType('button').find((n) => n.props['data-e2e'] === 'button.base');
	await act(async () => await (uploadBtn?.props.onClick as () => Promise<void>)());
	return r;
};

let createObjectUrlSpy: jest.SpiedFunction<typeof URL.createObjectURL>;

beforeEach(() => {
	jest.clearAllMocks();
	mockIsClanPro = false;
	mockIsUserPro = false;
	mockSounds = [];
	mockUploadEmoticon.mockResolvedValue({ url: 'https://cdn.mezon.ai/sounds/1.wav' });
	createObjectUrlSpy = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
});

afterEach(() => createObjectUrlSpy.mockRestore());

describe('ModalUploadSound plan limits', () => {
	it.each([
		['Free > Free', false, false, aboveFree, true, false, 0],
		['Free > Pro', false, false, abovePro, true, false, 0],
		['Pro clan > Pro', true, false, abovePro, false, true, 0],
		['Pro user > Pro', false, true, abovePro, false, true, 0],
		['Pro clan between', true, false, aboveFree, false, false, 1],
		['Pro user between', false, true, aboveFree, false, false, 1]
	])('file size: %s', async (_, clanPro, userPro, size, popup, notice, audioCount) => {
		mockIsClanPro = clanPro;
		mockIsUserPro = userPro;
		const r = await chooseFile(size);
		if (popup) expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'soundFile' });
		else expect(mockDispatch).not.toHaveBeenCalled();
		expect(hasSizeNotice(r)).toBe(notice);
		expect(r.root.findAllByType('audio')).toHaveLength(audioCount);
		r.unmount();
	});

	it.each([
		['blocks at Free limit', false, true],
		['ignores for-sale sounds', true, false]
	])('sound count: %s', async (_, hasForSale, blocked) => {
		mockSounds = Array.from({ length: CLAN_UPLOAD_LIMITS_FREE.sounds }, (_, i) => ({
			id: `s-${i}`,
			is_for_sale: hasForSale && i === 0
		}));
		const origWindow = (globalThis as { window?: unknown }).window;
		if (!blocked) {
			(globalThis as { window?: unknown }).window = {
				AudioContext: class {
					state = 'running';
					decodeAudioData = (_b: ArrayBuffer, ok: (v: unknown) => void) =>
						ok({ duration: 1, sampleRate: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(100) });
				}
			};
		}
		try {
			const onSuccess = jest.fn();
			const r = await fillAndUpload(onSuccess);
			if (blocked) {
				expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'sound' });
				expect(mockUploadEmoticon).not.toHaveBeenCalled();
				expect(onSuccess).not.toHaveBeenCalled();
			} else {
				expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'sound' });
				expect(mockUploadEmoticon).toHaveBeenCalled();
				expect(onSuccess).toHaveBeenCalled();
			}
			r.unmount();
		} finally {
			(globalThis as { window?: unknown }).window = origWindow;
		}
	});

	it.each([
		['a new long sound shows the limit', undefined, 'planLimit/show'],
		['an old long sound can still be renamed', { id: 'old', name: 'horn', url: 'https://cdn.mezon.ai/old.wav' }, 'sound/update']
	])('%s', async (_, sound, action) => {
		const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => ({}) } as Response);
		let r!: RenderResult;
		await act(async () => {
			r = create(<ModalUploadSound sound={sound} onSuccess={jest.fn()} onClose={jest.fn()} />, {
				createNodeMock: (element: ReactElement) =>
					element.type === 'audio' ? { duration: 20, addEventListener: jest.fn(), removeEventListener: jest.fn() } : null
			});
		});
		if (!sound) {
			const fileInput = r.root.findAllByType('input').find((n) => n.props.type === 'file');
			await act(async () =>
				(fileInput?.props.onChange as (e: unknown) => void)({ target: { files: [{ type: 'audio/mpeg', size: 128, name: 'horn.mp3' }] } })
			);
		}
		await act(async () => (r.root.findAllByType('audio')[0].props.onLoadedMetadata as () => void)());
		const nameInput = r.root.findAllByType('input').find((n) => n.props['data-testid'] === 'name-input');
		await act(async () => (nameInput?.props.onChange as (e: unknown) => void)({ target: { value: 'airhorn' } }));
		const uploadBtn = r.root.findAllByType('button').find((n) => n.props['data-e2e'] === 'button.base');
		await act(async () => await (uploadBtn?.props.onClick as () => Promise<void>)());
		expect(mockDispatch.mock.calls.map(([sent]) => (sent as { type: string }).type)).toEqual([action]);
		r.unmount();
		fetchSpy.mockRestore();
	});
});
