/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ApiPinMessage, ApiSdTopic } from 'mezon-js';
import { ModalProvider } from 'react-modal-hook';
import { Provider, useSelector } from 'react-redux';
import ChannelTopicPinBanner from './ChannelTopicPinBanner';

let pins: ApiPinMessage[];
let topics: ApiSdTopic[];
const mockDispatch = jest.fn();

jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		useAppSelector: useSelector,
		selectCurrentClanId: () => 'clan',
		selectCurrentChannelId: () => 'a',
		selectCurrentChannelType: () => 1,
		selectCurrentChannelAgeRestricted: () => 0,
		selectIsShowCanvas: () => false,
		selectIsShowCreateTopic: () => false,
		selectCurrentTopicId: () => '',
		selectHasFetchedTopics: () => true,
		selectAllTopics: (state: { topics: ApiSdTopic[] }) => state.topics,
		selectPinMessageByChannelId: (state: { pins: Record<string, ApiPinMessage[]> }, id: string) => state.pins[id] ?? [],
		selectMessageByMessageId: () => null,
		selectLastMessageByChannelId: () => null,
		selectMemberClanByUserId: () => null,
		pinMessageActions: { fetchChannelPinMessages: jest.fn() },
		badgeService: { getTopicBadge: () => 0, on: jest.fn(), off: jest.fn() },
		EventName: { INCREASE_BADGE_TOPIC: 'topic' }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({}),
		usePathMatch: () => ({}),
		useGetPriorityNameFromUserClan: () => ({}),
		usePinnedSenderDisplay: () => ({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('@mezon/utils', () => ({ isRealClanId: () => true, generateE2eId: (id: string) => id, TypeMessage: { Poll: 5 } }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelType: {}, safeJSONParse: JSON.parse }));
jest.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/chat' }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../../MessageWithUser/parsePollData', () => ({ parsePollData: () => null }));
jest.mock('../../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));
jest.mock('../../ModalConfirm', () => ({ handleConfirm }: { handleConfirm: () => void }) => <button onClick={handleConfirm}>Confirm</button>);

const pin = (id: string, channel = 'a'): ApiPinMessage => ({
	channel_id: channel,
	message_id: id,
	content: JSON.stringify({ t: id }),
	create_time_seconds: 100
});
const topic = (id: string, channel = 'a'): ApiSdTopic => ({
	channel_id: channel,
	id,
	create_time_seconds: 100,
	message: { id, channel_id: channel, channel_label: channel, code: 0, sender_id: 'user', content: JSON.stringify({ t: id }) },
	last_sent_message: { content: 'reply', timestamp_seconds: 101 }
});
const banner = (channelId = 'a') => {
	const state = { pins: { [channelId]: pins.filter((pin) => pin.channel_id === channelId) }, topics };
	const store = configureStore({ reducer: () => state });
	return (
		<Provider store={store}>
			<ModalProvider>
				<ChannelTopicPinBanner channelId={channelId} />
			</ModalProvider>
		</Provider>
	);
};
const dismiss = () => {
	fireEvent.click(screen.getByLabelText('topicPinBanner.dismissButton'));
	fireEvent.click(screen.getByText('Confirm'));
	expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
};

beforeEach(() => {
	localStorage.clear();
	jest.spyOn(Date, 'now').mockReturnValue(200_500);
	pins = [pin('pin-a'), pin('pin-b', 'b')];
	topics = [topic('topic-a'), topic('topic-b', 'b')];
});

afterEach(() => {
	jest.restoreAllMocks();
});

describe('ChannelTopicPinBanner dismissal', () => {
	it('keeps both items hidden through a reload while pins and topics load separately', () => {
		const first = render(banner());
		dismiss();
		first.unmount();
		pins = [];
		topics = [];
		const { rerender } = render(banner());
		topics = [topic('topic-a')];
		rerender(banner());
		pins = [pin('pin-a')];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it('keeps replies, reordered items and unpinning from bringing back dismissed items', () => {
		pins.push(pin('old-pin'));
		topics.push(topic('old-topic'));
		const { rerender } = render(banner());
		dismiss();
		topics = [{ ...topic('old-topic'), last_sent_message: { content: 'new reply', timestamp_seconds: 200 } }, topic('topic-a')];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
		pins = [pin('old-pin')];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it('shows both items for a new pin and keeps the other channel hidden', () => {
		const { rerender } = render(banner());
		dismiss();
		rerender(banner('b'));
		expect(screen.getByTitle('pin-b')).toBeTruthy();
		expect(screen.getByTitle('topic-b')).toBeTruthy();
		dismiss();
		pins = [{ ...pin('new-pin'), create_time_seconds: 201 }, ...pins];
		rerender(banner());
		expect(screen.getByTitle('new-pin')).toBeTruthy();
		expect(screen.getByTitle('topic-a')).toBeTruthy();
		rerender(banner('b'));
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it('shows the existing pin and the new topic even if an older topic has a more recent reply', () => {
		const { rerender } = render(banner());
		dismiss();
		topics = [
			{ ...topic('new-topic'), create_time_seconds: 201 },
			{ ...topic('topic-a'), last_sent_message: { content: 'new reply', timestamp_seconds: 202 } }
		];
		rerender(banner());
		expect(screen.getByTitle('new-topic')).toBeTruthy();
		expect(screen.getByTitle('pin-a')).toBeTruthy();
	});

	it('allows the same message to be pinned again in the second the bar was hidden', () => {
		const { rerender } = render(banner());
		dismiss();
		pins = [];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
		pins = [{ ...pin('pin-a'), create_time_seconds: 200 }];
		rerender(banner());
		expect(screen.getByTitle('pin-a')).toBeTruthy();
		expect(screen.getByTitle('topic-a')).toBeTruthy();
		dismiss();
	});

	it('keeps older topics loaded later hidden and accepts a live topic without a creation timestamp', () => {
		topics = [];
		const { rerender } = render(banner());
		dismiss();
		topics = [topic('older')];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
		topics = [{ ...topic('live'), create_time_seconds: undefined }, ...topics];
		rerender(banner());
		expect(screen.getByTitle('live')).toBeTruthy();
		expect(screen.getByTitle('pin-a')).toBeTruthy();
	});

	it('keeps both items visible after a reload until the user hides them again', () => {
		const first = render(banner());
		dismiss();
		pins = [{ ...pin('new-pin'), create_time_seconds: 201 }, ...pins];
		first.rerender(banner());
		expect(screen.getByTitle('new-pin')).toBeTruthy();
		expect(screen.getByTitle('topic-a')).toBeTruthy();
		first.unmount();

		pins = [pin('pin-a')];
		const second = render(banner());
		expect(screen.getByTitle('pin-a')).toBeTruthy();
		expect(screen.getByTitle('topic-a')).toBeTruthy();
		dismiss();
		second.unmount();
		render(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it('can dismiss a new pin again even when the server clock is ahead', () => {
		const { rerender, unmount } = render(banner());
		dismiss();
		pins = [{ ...pin('new-pin'), create_time_seconds: 201 }, ...pins];
		rerender(banner());
		expect(screen.getByTitle('new-pin')).toBeTruthy();
		dismiss();
		unmount();
		render(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it('keeps the previous topic hidden when a new pin is dismissed before topics finish loading', () => {
		const first = render(banner());
		dismiss();
		first.unmount();

		topics = [];
		pins = [{ ...pin('new-pin'), create_time_seconds: 201 }];
		const { rerender } = render(banner());
		dismiss();
		topics = [{ ...topic('topic-a'), create_time_seconds: undefined }];
		rerender(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});

	it.each([
		{ at: 200_500, pinId: 'pin-a', topicId: 'topic-a', unpinned: true },
		{ dismissedAt: 200_500, dismissedPinMessageId: 'pin-a', dismissedTopicId: 'topic-a' },
		{ pinnedIds: ['pin-a'], topicIds: ['topic-a'] }
	])('honors existing channel dismissals %j', (saved) => {
		localStorage.setItem('mezon_banner_dismissed_a', JSON.stringify(saved));
		render(banner());
		expect(screen.queryByLabelText('topicPinBanner.dismissButton')).toBeNull();
	});
});
