import { describe, expect, it } from '@jest/globals';
import { initialPipFocus, pinPipTile, sortPipTiles, stablePipOrder, syncPipFocus, type PipTile } from './pipTiles';

const tile = (participantId: string, kind: 'camera' | 'screen' = 'camera', hasVideo = false): PipTile => ({
	id: `${participantId}-${kind}`,
	participantId,
	isScreen: kind === 'screen',
	hasVideo,
	displayName: participantId,
	content: null
});
const ids = (tiles: PipTile[]) => tiles.map(({ id }) => id);

const me = tile('local');
const myScreen = tile('local', 'screen');
const anna = tile('anna');
const annaScreen = tile('anna', 'screen');
const bob = tile('bob');

describe('sortPipTiles', () => {
	it('puts me first, then shares of others, my share and the remaining people', () => {
		expect(ids(sortPipTiles([me, myScreen, anna, annaScreen, bob], new Map()))).toEqual([
			'local-camera',
			'anna-screen',
			'local-screen',
			'anna-camera',
			'bob-camera'
		]);
	});

	it('prefers who speaks now, then who spoke last, then who has video', () => {
		const people = [tile('quiet'), tile('video', 'camera', true), tile('earlier'), tile('now')];
		const speakers = new Map([
			['earlier', { speaking: false, lastSpokeAt: 5 }],
			['now', { speaking: true, lastSpokeAt: 1 }]
		]);
		expect(ids(sortPipTiles(people, speakers))).toEqual(['now-camera', 'earlier-camera', 'video-camera', 'quiet-camera']);
	});
});

describe('stablePipOrder', () => {
	it('does not reshuffle tiles that are already visible', () => {
		expect(stablePipOrder(['a', 'b', 'c', 'd'], ['c', 'b', 'a', 'd'], 3)).toEqual(['a', 'b', 'c', 'd']);
	});

	it('swaps a tile into view for the one that dropped out', () => {
		expect(stablePipOrder(['a', 'b', 'c', 'd'], ['a', 'd', 'b', 'c'], 3)).toEqual(['a', 'b', 'd', 'c']);
	});

	it('drops tiles that left and appends new ones', () => {
		expect(stablePipOrder(['a', 'b'], ['b', 'c'], 5)).toEqual(['b', 'c']);
	});

	it('keeps every tile exactly once when people join and leave together', () => {
		const order = stablePipOrder(['a', 'b', 'c'], ['x', 'c', 'y', 'a'], 2);
		expect([...order].sort()).toEqual(['a', 'c', 'x', 'y']);
		expect(order.slice(0, 2).sort()).toEqual(['c', 'x']);
	});
});

describe('PiP focus', () => {
	it('opens on the share the user chose, otherwise on the share of someone else', () => {
		const tiles = [me, annaScreen, myScreen, anna];
		expect(initialPipFocus(undefined, tiles)).toEqual({ screenId: 'anna-screen', pinnedId: 'anna-screen' });
		expect(initialPipFocus('local-screen', tiles)).toEqual({ screenId: 'local-screen', pinnedId: 'local-screen' });
		expect(initialPipFocus(undefined, [me, myScreen])).toEqual({ screenId: 'local-screen', pinnedId: 'local-screen' });
	});

	it('shows the first tile when nobody shares', () => {
		expect(initialPipFocus(undefined, [me, anna])).toEqual({ screenId: undefined, pinnedId: 'local-camera' });
	});

	it('moves to a share that starts and keeps a person pinned during it', () => {
		const started = syncPipFocus(initialPipFocus(undefined, [me, anna]), [me, annaScreen, anna]);
		expect(started.pinnedId).toBe('anna-screen');
		const pinned = pinPipTile(started, anna);
		expect(syncPipFocus(pinned, [me, annaScreen, anna])).toBe(pinned);
		expect(pinned).toEqual({ screenId: 'anna-screen', pinnedId: 'anna-camera' });
	});

	it('falls back when the shown share or the pinned person leaves', () => {
		const focus = initialPipFocus('anna-screen', [me, annaScreen, myScreen, anna]);
		expect(syncPipFocus(focus, [me, myScreen])).toEqual({ screenId: 'local-screen', pinnedId: 'local-screen' });
		expect(syncPipFocus(focus, [me])).toEqual({ screenId: undefined, pinnedId: 'local-camera' });
	});
});
