import { describe, expect, it, jest } from '@jest/globals';
import { applyLastSeenUpdatedEvent, isMatchingChannelRewindEcho, isMatchingDmRewindEcho, resolveLastSeenEventTimestamp } from './lastSeenEvent';

describe('resolveLastSeenEventTimestamp', () => {
	it('returns positive timestamp_seconds as-is', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '123', timestamp_seconds: 1700000000 })).toBe(1700000000);
	});

	it('preserves timestamp_seconds 0 when message_id is 0 or empty', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '0', timestamp_seconds: 0 })).toBe(0);
		expect(resolveLastSeenEventTimestamp({ message_id: '', timestamp_seconds: 0 })).toBe(0);
	});

	it('returns undefined when timestamp_seconds is 0 for a non-zero message_id', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '999', timestamp_seconds: 0 })).toBeUndefined();
	});

	it('returns undefined when timestamp_seconds is omitted', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '0' })).toBeUndefined();
		expect(resolveLastSeenEventTimestamp({})).toBeUndefined();
	});
});

describe('isMatchingDmRewindEcho', () => {
	const baseRewoundState = {
		channelmeta: {
			dmEntities: {
				entities: {
					'dm-1': {
						count_mess_unread: 2,
						lastSeenMessageId: '100',
						lastSeenTimestamp: 100,
						lastSentTimestamp: 200
					}
				}
			}
		},
		direct: {
			entities: {
				'dm-1': {
					count_mess_unread: 2,
					last_seen_message: { id: '100', timestamp_seconds: 100 },
					last_sent_message: { id: '200', timestamp_seconds: 200 }
				}
			}
		}
	};

	it('matches rewind socket echo with exact timestamp_seconds', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 100 })).toBe(true);
	});

	it('matches rewind socket echo when server omits timestamp_seconds (serialized as 0)', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100' })).toBe(true);
	});

	it('matches first-message rewind echo (message_id 0 with timestamp 0 or clamped seen timestamp)', () => {
		const firstMsgState = {
			channelmeta: {
				dmEntities: {
					entities: {
						'dm-1': {
							count_mess_unread: 1,
							lastSeenMessageId: '0',
							lastSeenTimestamp: 199,
							lastSentTimestamp: 200
						}
					}
				}
			}
		};
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '0', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '0', timestamp_seconds: 199 })).toBe(true);
	});

	it('does not match catch-up read on a newer message or newer timestamp', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 199 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 0 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 150 })).toBe(false);
	});

	it('does not match when DM is not currently marked unread', () => {
		const readState = {
			channelmeta: {
				dmEntities: {
					entities: {
						'dm-1': {
							count_mess_unread: 0,
							lastSeenMessageId: '200',
							lastSeenTimestamp: 200,
							lastSentTimestamp: 200
						}
					}
				}
			}
		};
		expect(isMatchingDmRewindEcho(readState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 })).toBe(false);
	});
});

describe('isMatchingChannelRewindEcho', () => {
	const baseChannelRewoundState = {
		channelmeta: {
			entities: {
				'ch-1': {
					lastSeenMessageId: '100',
					lastSeenTimestamp: 100,
					lastSentTimestamp: 200
				}
			},
			manuallyUnreadChannelIds: {
				'ch-1': '101'
			}
		}
	};

	it('matches active manually-unread channel rewind echo with exact, zero, or omitted timestamp', () => {
		expect(isMatchingChannelRewindEcho(baseChannelRewoundState, { channel_id: 'ch-1', message_id: '100', timestamp_seconds: 100 })).toBe(true);
		expect(isMatchingChannelRewindEcho(baseChannelRewoundState, { channel_id: 'ch-1', message_id: '100', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingChannelRewindEcho(baseChannelRewoundState, { channel_id: 'ch-1', message_id: '100' })).toBe(true);
	});

	it('does not match catch-up read or channels without manuallyUnreadChannelIds or manualUnreadMarkerIds', () => {
		expect(isMatchingChannelRewindEcho(baseChannelRewoundState, { channel_id: 'ch-1', message_id: '200', timestamp_seconds: 200 })).toBe(false);
		expect(
			isMatchingChannelRewindEcho(
				{
					channelmeta: {
						entities: baseChannelRewoundState.channelmeta.entities,
						manuallyUnreadChannelIds: {}
					}
				},
				{ channel_id: 'ch-1', message_id: '100', timestamp_seconds: 100 }
			)
		).toBe(false);
	});

	it('matches delayed clan channel rewind echo when manualUnreadMarkerIds still holds the marker after leaving', () => {
		expect(
			isMatchingChannelRewindEcho(
				{
					channelmeta: {
						entities: baseChannelRewoundState.channelmeta.entities,
						manuallyUnreadChannelIds: {},
						manualUnreadMarkerIds: { 'ch-1': '101' }
					}
				},
				{ channel_id: 'ch-1', message_id: '100', timestamp_seconds: 100 }
			)
		).toBe(true);
	});
});

describe('applyLastSeenUpdatedEvent', () => {
	it('clears manuallyUnreadChannelIds and calls resetDm on remote DM catch-up read (including clock skew)', () => {
		const calls: string[] = [];
		const clearManuallyUnread = jest.fn(() => {
			calls.push('clearManuallyUnread');
		});
		const resetDm = jest.fn(() => {
			calls.push('resetDm');
		});

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					dmEntities: {
						entities: {
							'dm-1': {
								count_mess_unread: 2,
								lastSeenMessageId: '100',
								lastSeenTimestamp: 100,
								lastSentTimestamp: 200
							}
						}
					},
					manuallyUnreadChannelIds: {
						'dm-1': '101'
					}
				}
			},
			event: { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 199 },
			isDM: true,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm
		});

		expect(clearManuallyUnread).toHaveBeenCalledWith('dm-1');
		expect(resetDm).toHaveBeenCalledWith('dm-1', 199, '200');
		expect(calls).toEqual(['clearManuallyUnread', 'resetDm']);
	});

	it('ignores DM rewind socket echo without clearing manuallyUnreadChannelIds or calling resetDm', () => {
		const clearManuallyUnread = jest.fn();
		const resetDm = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					dmEntities: {
						entities: {
							'dm-1': {
								count_mess_unread: 2,
								lastSeenMessageId: '100',
								lastSeenTimestamp: 100,
								lastSentTimestamp: 200
							}
						}
					},
					manuallyUnreadChannelIds: {
						'dm-1': '101'
					}
				}
			},
			event: { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 100 },
			isDM: true,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm
		});

		expect(clearManuallyUnread).not.toHaveBeenCalled();
		expect(resetDm).not.toHaveBeenCalled();
	});

	it('calls resetDm without clearing manuallyUnreadChannelIds when DM is not manually unread', () => {
		const clearManuallyUnread = jest.fn();
		const resetDm = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					dmEntities: {
						entities: {
							'dm-1': {
								count_mess_unread: 1,
								lastSeenMessageId: '100',
								lastSeenTimestamp: 100,
								lastSentTimestamp: 200
							}
						}
					},
					manuallyUnreadChannelIds: {}
				}
			},
			event: { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 },
			isDM: true,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm
		});

		expect(clearManuallyUnread).not.toHaveBeenCalled();
		expect(resetDm).toHaveBeenCalledWith('dm-1', 200, '200');
	});

	it('clears manuallyUnreadChannelIds, resets channel, and syncs clan on remote clan channel catch-up read', () => {
		const clearManuallyUnread = jest.fn();
		const resetChannel = jest.fn();
		const syncClanFromServer = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					entities: {
						'ch-1': {
							lastSeenMessageId: '100',
							lastSeenTimestamp: 100,
							lastSentTimestamp: 200
						}
					},
					manuallyUnreadChannelIds: {
						'ch-1': '101'
					}
				}
			},
			event: { clan_id: 'clan-1', channel_id: 'ch-1', message_id: '200', timestamp_seconds: 200 },
			isDM: false,
			getChannelBadgeCount: () => 1,
			needsClanServerSync: () => true,
			clearManuallyUnread,
			resetChannel,
			syncClanFromServer,
			resetDm: jest.fn()
		});

		expect(clearManuallyUnread).toHaveBeenCalledWith('ch-1');
		expect(resetChannel).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'ch-1',
			badgeCount: 1,
			timestamp: 200,
			messageId: '200'
		});
		expect(syncClanFromServer).toHaveBeenCalledWith('clan-1');
	});

	it('ignores clan channel rewind socket echo without clearing manuallyUnreadChannelIds or calling resetChannel', () => {
		const clearManuallyUnread = jest.fn();
		const resetChannel = jest.fn();
		const syncClanFromServer = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					entities: {
						'ch-1': {
							lastSeenMessageId: '100',
							lastSeenTimestamp: 100,
							lastSentTimestamp: 200
						}
					},
					manuallyUnreadChannelIds: {
						'ch-1': '101'
					}
				}
			},
			event: { clan_id: 'clan-1', channel_id: 'ch-1', message_id: '100', timestamp_seconds: 100 },
			isDM: false,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			clearManuallyUnread,
			resetChannel,
			syncClanFromServer,
			resetDm: jest.fn()
		});

		expect(clearManuallyUnread).not.toHaveBeenCalled();
		expect(resetChannel).not.toHaveBeenCalled();
		expect(syncClanFromServer).not.toHaveBeenCalled();
	});

	it('preserves manualUnreadMarkerIds on own catch-up echo while viewing a returned channel or DM', () => {
		const clearManuallyUnread = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					entities: {
						'ch-1': {
							lastSeenMessageId: '100',
							lastSeenTimestamp: 100,
							lastSentTimestamp: 200
						}
					},
					manuallyUnreadChannelIds: {},
					manualUnreadMarkerIds: { 'ch-1': '101' }
				}
			},
			event: { clan_id: 'clan-1', channel_id: 'ch-1', message_id: '200', timestamp_seconds: 200 },
			isDM: false,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			isChannelViewing: () => true,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm: jest.fn()
		});

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					dmEntities: {
						entities: {
							'dm-1': {
								count_mess_unread: 1,
								lastSeenMessageId: '100',
								lastSeenTimestamp: 100,
								lastSentTimestamp: 200
							}
						}
					},
					manuallyUnreadChannelIds: {},
					manualUnreadMarkerIds: { 'dm-1': '101' }
				}
			},
			event: { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 },
			isDM: true,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			isChannelViewing: () => true,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm: jest.fn()
		});

		expect(clearManuallyUnread).not.toHaveBeenCalled();
	});

	it('clears manualUnreadMarkerIds on remote catch-up read while away for both clan channel and DM', () => {
		const clearManuallyUnread = jest.fn();

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					entities: {
						'ch-1': {
							lastSeenMessageId: '100',
							lastSeenTimestamp: 100,
							lastSentTimestamp: 200
						}
					},
					manuallyUnreadChannelIds: {},
					manualUnreadMarkerIds: { 'ch-1': '101' }
				}
			},
			event: { clan_id: 'clan-1', channel_id: 'ch-1', message_id: '200', timestamp_seconds: 200 },
			isDM: false,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			isChannelViewing: () => false,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm: jest.fn()
		});

		applyLastSeenUpdatedEvent({
			state: {
				channelmeta: {
					dmEntities: {
						entities: {
							'dm-1': {
								count_mess_unread: 1,
								lastSeenMessageId: '100',
								lastSeenTimestamp: 100,
								lastSentTimestamp: 200
							}
						}
					},
					manuallyUnreadChannelIds: {},
					manualUnreadMarkerIds: { 'dm-1': '101' }
				}
			},
			event: { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 },
			isDM: true,
			getChannelBadgeCount: () => 0,
			needsClanServerSync: () => false,
			isChannelViewing: () => false,
			clearManuallyUnread,
			resetChannel: jest.fn(),
			syncClanFromServer: jest.fn(),
			resetDm: jest.fn()
		});

		expect(clearManuallyUnread).toHaveBeenCalledWith('ch-1');
		expect(clearManuallyUnread).toHaveBeenCalledWith('dm-1');
	});
});
