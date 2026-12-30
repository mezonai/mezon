import type { RootState } from '../store';
import { selectAudioByClanId, selectStickersByClanId, settingStickerReducer, stickerSettingActions } from './settingSticker.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock('../helpers', () => ({}));

it('files a sticker created by somebody else under sounds or pictures, so each page counts its own', () => {
	const sources = ['https://cdn/stickers/1.mp3', 'https://cdn/stickers/2.wav', 'https://cdn/sounds/3', 'https://cdn/stickers/4.webp', ''];
	const settingSticker = sources.reduce(
		(state, source, index) => settingStickerReducer(state, stickerSettingActions.add({ id: `${index + 1}`, clan_id: '10', source })),
		settingStickerReducer(undefined, { type: 'init' })
	);
	const state = { settingSticker } as unknown as RootState;

	expect(selectAudioByClanId(state, '10').map(({ id }) => id)).toEqual(['1', '2', '3']);
	expect(selectStickersByClanId('10')(state).map(({ id }) => id)).toEqual(['4', '5']);
});
