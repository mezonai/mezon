import { describe, expect, it, jest } from '@jest/globals';
import { updateGiveCoffee } from './giveCoffee.slice';

const mockSend = jest.fn((args: { extraInfo: Record<string, string> }) => Promise.resolve({ payload: { ok: true }, args }));

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock('@mezon/translations', () => ({ __esModule: true, default: { t: (key: string) => key } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ AMOUNT_TOKEN: { TEN_THOUSAND_TOKENS: 10000 } }), { virtual: true });
jest.mock('mmn-client-js', () => ({ ETransferType: { GiveCoffee: 'give_coffee' } }), { virtual: true });
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => ({ user: { username: 'sender' } }) }));
jest.mock('../toasts/toasts.slice', () => ({ toastActions: { addToast: () => ({ type: 'toast' }) } }));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: { sendTransaction: (args: { extraInfo: Record<string, string> }) => mockSend(args) }
}));

const sentExtraInfo = async (topic_id?: string) => {
	mockSend.mockClear();
	const dispatch = jest.fn((action: unknown) => action);
	const thunk = updateGiveCoffee({ channel_id: 'ch1', clan_id: 'c1', message_ref_id: 'm1', topic_id });
	await thunk(dispatch as never, () => ({ giveCoffee: { pendingGiveCoffee: false } }), undefined);
	return mockSend.mock.calls[0][0].extraInfo;
};

describe('updateGiveCoffee', () => {
	it('sends the topic with the channel it belongs to', async () => {
		expect(await sentExtraInfo('t1')).toMatchObject({ ChannelId: 'ch1', MessageRefId: 'm1', TopicId: 't1' });
	});

	it.each([undefined, '', '0'])('sends no topic for %p', async (topicId) => {
		expect(await sentExtraInfo(topicId)).not.toHaveProperty('TopicId');
	});
});
