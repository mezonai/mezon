import { describe, expect, it } from '@jest/globals';
import type { ISendTokenDetailType } from '@mezon/store';
import { presetReceiver } from './presetReceiver';

const fromProfile: ISendTokenDetailType = {
	sender_id: '1',
	sender_name: 'sender',
	receiver_id: '2',
	amount: 0,
	note: '',
	extra_attribute: '',
	receiver_name: 'Clan Nick',
	receiver_username: 'receiver',
	receiver_display_name: 'Receiver',
	receiver_avatar: 'https://cdn.example/receiver.png'
};

describe('presetReceiver', () => {
	it('returns the receiver the profile opened the modal for', () => {
		expect(presetReceiver(fromProfile, '2')).toEqual({
			id: '2',
			username: 'receiver',
			avatar_url: 'https://cdn.example/receiver.png',
			display_name: 'Receiver'
		});
	});

	it('falls back to the username when there is no display name or avatar', () => {
		expect(presetReceiver({ ...fromProfile, receiver_display_name: '', receiver_avatar: undefined }, '2')).toEqual({
			id: '2',
			username: 'receiver',
			avatar_url: '',
			display_name: 'receiver'
		});
	});

	it('returns nothing when the selected user is not the preset receiver', () => {
		expect(presetReceiver(fromProfile, '3')).toBeUndefined();
	});

	it('returns nothing when the preset has no username, as for a transfer opened from a link', () => {
		expect(presetReceiver({ ...fromProfile, receiver_username: undefined }, '2')).toBeUndefined();
		expect(presetReceiver({ ...fromProfile, receiver_username: '' }, '2')).toBeUndefined();
	});

	it('returns nothing without a preset', () => {
		expect(presetReceiver(null, '2')).toBeUndefined();
		expect(presetReceiver(undefined, '2')).toBeUndefined();
		expect(presetReceiver({ ...fromProfile, receiver_id: '' }, '')).toBeUndefined();
	});
});
