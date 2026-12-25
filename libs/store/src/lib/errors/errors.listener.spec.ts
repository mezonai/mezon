import type { UnknownAction } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import { planLimitActions } from '../planLimit/planLimit.slice';
import { toastActions } from '../toasts';
import { errorListenerMiddleware } from './errors.listener';

jest.mock('@mezon/transport', () => ({ grpcCodeFromEnvelopeStatus: (status: number) => status }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		LIMIT_CLAN_ITEM: 100,
		isPlanLimitError: jest.requireActual('../../../../utils/src/lib/utils/planLimits').isPlanLimitError,
		trackError: jest.fn()
	}),
	{ virtual: true }
);

const reject = async (type: string, code: number) => {
	const seen: UnknownAction[] = [];
	const store = configureStore({
		reducer: (state = 0, action) => {
			seen.push(action);
			return state;
		},
		middleware: () => [errorListenerMiddleware.middleware] as never
	});
	store.dispatch({ type, payload: { code, message: 'refused' }, error: { message: 'Rejected' } });
	await new Promise((resolve) => setTimeout(resolve));
	return seen.slice(2);
};

it.each([
	['settingClanEmoji/createEmoji/rejected', 'emoji'],
	['settingClanSticker/createSticker/rejected', 'sticker'],
	['settingClanSticker/createSound/rejected', 'sound'],
	['channels/createNewChannel/rejected', 'channel']
] as const)('%s with code 11 opens only the plan limit popup', async (type, kind) => {
	expect(await reject(type, 11)).toEqual([planLimitActions.show(kind)]);
});

it.each([
	['channels/createNewChannel/rejected', 7],
	['channels/updateChannel/rejected', 11]
])('%s with code %d keeps the general error dialog', async (type, code) => {
	expect((await reject(type, code)).map((action) => action.type)).toEqual([toastActions.addToastError.type]);
});
