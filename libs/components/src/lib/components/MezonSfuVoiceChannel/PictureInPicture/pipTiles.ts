import type { ReactNode } from 'react';

export interface PipTile {
	id: string;
	participantId: string;
	peerId?: string;
	isScreen: boolean;
	hasVideo: boolean;
	displayName: string;
	avatar?: string;
	content: ReactNode;
}

export interface PipSpeaker {
	speaking: boolean;
	lastSpokeAt: number;
}

export interface PipFocus {
	screenId?: string;
	pinnedId?: string;
}

const LOCAL_PARTICIPANT_ID = 'local';

const isLocal = (tile: PipTile) => tile.participantId === LOCAL_PARTICIPANT_ID;

const tileCategory = (tile: PipTile) => {
	if (isLocal(tile)) return tile.isScreen ? 2 : 0;
	return tile.isScreen ? 1 : 3;
};

export const sortPipTiles = <T extends PipTile>(tiles: T[], speakers: ReadonlyMap<string, PipSpeaker>): T[] =>
	tiles
		.map((tile, joinRank) => ({ tile, joinRank, category: tileCategory(tile), speaker: speakers.get(tile.participantId) }))
		.sort((a, b) => {
			if (a.category !== b.category) return a.category - b.category;
			if (a.category === 3) {
				const bySpeaking = Number(b.speaker?.speaking ?? false) - Number(a.speaker?.speaking ?? false);
				if (bySpeaking) return bySpeaking;
				const byLastSpoke = (b.speaker?.lastSpokeAt ?? 0) - (a.speaker?.lastSpokeAt ?? 0);
				if (byLastSpoke) return byLastSpoke;
				const byVideo = Number(b.tile.hasVideo) - Number(a.tile.hasVideo);
				if (byVideo) return byVideo;
			}
			return a.joinRank - b.joinRank;
		})
		.map(({ tile }) => tile);

/** Keeps tiles where they are; a tile moves only to enter the visible part, taking the place of one that no longer belongs there. */
export const stablePipOrder = (current: string[], target: string[], visibleCount: number): string[] => {
	const targetIds = new Set(target);
	const order = current.filter((id) => targetIds.has(id));
	const placed = new Set(order);
	order.push(...target.filter((id) => !placed.has(id)));
	const visible = order.slice(0, visibleCount);
	const wanted = target.slice(0, visibleCount);
	const dropped = visible.filter((id) => !wanted.includes(id));
	const added = wanted.filter((id) => !visible.includes(id));
	added.forEach((id, index) => {
		const from = order.indexOf(id);
		const to = order.indexOf(dropped[index]);
		[order[from], order[to]] = [order[to], order[from]];
	});
	return order;
};

const nextScreenId = (current: string | undefined, tiles: PipTile[]) => {
	const screens = tiles.filter((tile) => tile.isScreen);
	return (screens.find((tile) => tile.id === current) ?? screens.find((tile) => !isLocal(tile)) ?? screens[0])?.id;
};

export const syncPipFocus = (focus: PipFocus, tiles: PipTile[]): PipFocus => {
	const screenId = nextScreenId(focus.screenId, tiles);
	let pinnedId = screenId && screenId !== focus.screenId ? screenId : focus.pinnedId;
	if (!tiles.some((tile) => tile.id === pinnedId)) pinnedId = tiles[0]?.id;
	return screenId === focus.screenId && pinnedId === focus.pinnedId ? focus : { screenId, pinnedId };
};

export const pinPipTile = (focus: PipFocus, tile: PipTile): PipFocus => ({
	screenId: tile.isScreen ? tile.id : focus.screenId,
	pinnedId: tile.id
});

export const initialPipFocus = (chosenScreenId: string | undefined, tiles: PipTile[]): PipFocus => {
	const screenId = nextScreenId(chosenScreenId, tiles);
	return syncPipFocus({ screenId, pinnedId: screenId }, tiles);
};
