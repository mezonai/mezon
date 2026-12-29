import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { PollDetailModal } from './PollDetailModal';

type TestInstance = { props: Record<string, any>; findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[] };
type TestRenderer = { root: TestInstance; update: (element: ReactElement) => void; unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options: { createNodeMock: (element: ReactElement<{ onScroll?: unknown }>) => unknown }) => TestRenderer;
}>('react-test-renderer');

const mockEnsureClanMembers = jest.fn();
let mockResize: () => void;

jest.mock(
	'@mezon/core',
	() => ({
		useEnsureClanMembers: (clanId: string, userIds: string[]) => mockEnsureClanMembers(clanId, userIds),
		useEscapeKeyClose: () => undefined
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons24: { mzClose: 'close' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		useResizeObserver: (_ref: unknown, onResize: () => void) => {
			mockResize = onResize;
		}
	}),
	{ virtual: true }
);
jest.mock('react-dom', () => ({ createPortal: (node: unknown) => node }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserAvatarFrame: () => null }));
jest.mock('./PollMessage', () => ({ renderPollTextWithEmoji: (text: string) => text }));

const ids = (from: number, to: number, prefix = 'u') => Array.from({ length: to - from }, (_, i) => `${prefix}-${from + i}`);
const voters = (prefix: string) => ids(0, 1000, prefix).map((userId) => ({ userId, displayName: userId, username: userId }));
const votersByOption = [voters('u'), voters('w')];
const modal = (props: { open?: boolean; loading?: boolean } = {}) => (
	<PollDetailModal
		open
		clanId="clan-1"
		onClose={() => undefined}
		question="Lunch?"
		answers={['Pizza', 'Sushi']}
		voteCounts={[1000, 1000]}
		totalVotes={2000}
		votersByOption={votersByOption}
		{...props}
	/>
);

describe('PollDetailModal voter lookup', () => {
	let renderer: TestRenderer;
	let list: { scrollTop: number; clientHeight: number; scrollHeight: number };
	const lastLookup = () => mockEnsureClanMembers.mock.calls[mockEnsureClanMembers.mock.calls.length - 1];
	const render = (element: ReactElement) =>
		act(() =>
			renderer ? renderer.update(element) : (renderer = create(element, { createNodeMock: ({ props }) => (props.onScroll ? list : null) }))
		);
	const scrollToRow = (row: number) => {
		list.scrollTop = (row * list.scrollHeight) / 1000;
		act(() => renderer.root.findAll((node) => Boolean(node.props.onScroll))[0].props.onScroll());
	};
	const wait = () => act(() => jest.advanceTimersByTime(200));

	beforeEach(() => {
		jest.useFakeTimers({ doNotFake: ['performance'] });
		(globalThis as { window?: unknown }).window ??= globalThis;
		(globalThis as { document?: unknown }).document ??= { body: { style: {} } };
		renderer = undefined as unknown as TestRenderer;
		list = { scrollTop: 0, clientHeight: 600, scrollHeight: 48000 };
		mockEnsureClanMembers.mockClear();
	});

	it('asks only for the voters around the rows on screen, again when scrolling back', () => {
		render(modal());
		expect(lastLookup()).toEqual(['clan-1', ids(0, 18)]);

		scrollToRow(634);
		wait();
		expect(lastLookup()).toEqual(['clan-1', ids(629, 652)]);

		scrollToRow(0);
		wait();
		expect(lastLookup()).toEqual(['clan-1', ids(0, 18)]);
	});

	it('covers every row on screen with a small browser font and after the window grows', () => {
		list.scrollHeight = 30000;
		render(modal());
		expect(lastLookup()).toEqual(['clan-1', ids(0, 25)]);

		list.clientHeight = 1200;
		act(() => mockResize());
		wait();
		expect(lastLookup()).toEqual(['clan-1', ids(0, 45)]);
	});

	it('asks for nothing on the way while the list is being dragged', () => {
		render(modal());
		mockEnsureClanMembers.mockClear();

		for (let row = 0; row <= 900; row += 50) scrollToRow(row);
		expect(mockEnsureClanMembers).not.toHaveBeenCalled();

		wait();
		expect(lastLookup()).toEqual(['clan-1', ids(895, 918)]);
	});

	it('starts another answer at its top without asking for the rows of the old position', () => {
		render(modal());
		scrollToRow(900);
		wait();
		mockEnsureClanMembers.mockClear();

		list.scrollTop = 0;
		act(() => renderer.root.findAll((node) => node.props.type === 'button')[2].props.onClick());
		expect(mockEnsureClanMembers.mock.calls).toEqual([
			['clan-1', []],
			['clan-1', ids(0, 18, 'w')]
		]);
	});

	it('waits for the poll details and starts at the top each time it opens', () => {
		render(modal({ loading: true }));
		expect(lastLookup()).toEqual(['clan-1', []]);

		render(modal());
		scrollToRow(900);
		wait();
		render(modal({ open: false }));
		mockEnsureClanMembers.mockClear();
		render(modal({ open: false }));
		expect(mockEnsureClanMembers).not.toHaveBeenCalled();

		list.scrollTop = 0;
		render(modal());
		expect(lastLookup()).toEqual(['clan-1', ids(0, 18)]);
	});
});
