import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ClansEntity, FetchClansPayload } from '../clans/clans.slice';

export const SETTING_USER_FEATURE_KEY = 'settingsUser';

export interface ClanGroup {
	id: string;
	name?: string;
	clanIds: string[];
	isExpanded: boolean;
	createdAt?: number;
}

export interface ClanGroupItem {
	type: 'clan' | 'group';
	id: string;
	clanId?: string;
	groupId?: string;
}
export type ClanRailPin = Pick<ClanGroupItem, 'type' | 'id'>;

const clanRailKey = (item: ClanRailPin) => `${item.type}:${item.id}`;
const clanGroupAdapter = createEntityAdapter<ClanGroup>();

export interface SettingState {
	pinnedDms?: string[];
	pinnedClanItems?: ClanRailPin[];
	clansOrder?: string[];
	idActive: string | null;
	// Add clan groups state
	clanGroups: EntityState<ClanGroup, string>;
	clanGroupOrder: ClanGroupItem[];
}

export const initialSettingState: SettingState = {
	pinnedDms: [] as string[],
	pinnedClanItems: [],
	clansOrder: [] as string[],
	clanGroups: clanGroupAdapter.getInitialState(),
	clanGroupOrder: [] as ClanGroupItem[],
	idActive: null
};

function removeClanGroup(state: SettingState, groupId: string) {
	const group = state.clanGroups.entities[groupId];
	if (!group) return;
	state.clanGroupOrder = state.clanGroupOrder.flatMap((item) =>
		item.type === 'group' && item.id === groupId ? group.clanIds.map((clanId) => ({ type: 'clan' as const, id: clanId, clanId })) : [item]
	);
	clanGroupAdapter.removeOne(state.clanGroups, groupId);
	state.pinnedClanItems = state.pinnedClanItems?.filter((item) => item.type !== 'group' || item.id !== groupId);
}

function takeClanOutOfGroup(state: SettingState, groupId: string, clanId: string) {
	const group = state.clanGroups.entities[groupId];
	if (!group?.clanIds.includes(clanId)) return;
	group.clanIds = group.clanIds.filter((id) => id !== clanId);
	const groupIndex = state.clanGroupOrder.findIndex((item) => item.type === 'group' && item.id === groupId);
	state.clanGroupOrder.splice(groupIndex < 0 ? state.clanGroupOrder.length : groupIndex + 1, 0, { type: 'clan', id: clanId, clanId });
	if (group.clanIds.length < 2) removeClanGroup(state, groupId);
}

function pruneClanSettings(state: SettingState, isValidClan: (clanId: string) => boolean) {
	for (const group of Object.values(state.clanGroups.entities)) {
		if (!group) continue;
		group.clanIds = group.clanIds.filter(isValidClan);
		if (group.clanIds.length < 2) removeClanGroup(state, group.id);
	}
	state.clanGroupOrder = state.clanGroupOrder.filter((item) =>
		item.type === 'clan' ? isValidClan(item.id) : !!state.clanGroups.entities[item.id]
	);
	state.clansOrder = state.clansOrder?.filter(isValidClan);
	state.pinnedClanItems = state.pinnedClanItems?.filter((item) =>
		item.type === 'clan' ? isValidClan(item.id) : !!state.clanGroups.entities[item.id]
	);
}

export const SettingSlice = createSlice({
	name: SETTING_USER_FEATURE_KEY,
	initialState: initialSettingState,
	reducers: {
		setSettingLocal: (state, action: PayloadAction<string>) => {
			if (state.idActive !== action.payload) {
				state.idActive = action.payload;
				state.clanGroupOrder = [];
				state.clansOrder = [];
				state.pinnedDms = [];
				state.pinnedClanItems = [];
				state.clanGroups = clanGroupAdapter.getInitialState();
			}
		},
		toggleClanPin: (state, action: PayloadAction<ClanRailPin>) => {
			const item = action.payload;
			if (!item.id || (item.type === 'group' && !state.clanGroups.entities[item.id])) return;
			const pins = (state.pinnedClanItems ??= []);
			const index = pins.findIndex((pin) => clanRailKey(pin) === clanRailKey(item));
			if (index >= 0) pins.splice(index, 1);
			else pins.push(item);
		},
		togglePinDm: (state, action: PayloadAction<{ dmId: string }>) => {
			if (!state.pinnedDms) {
				state.pinnedDms = [];
			}
			const index = state.pinnedDms.indexOf(action.payload.dmId);
			if (index > -1) {
				state.pinnedDms.splice(index, 1);
			} else {
				state.pinnedDms.push(action.payload.dmId);
			}
		},
		removePinDm: (state, action: PayloadAction<{ dmId: string }>) => {
			if (!action.payload.dmId) return;
			if (!state.pinnedDms) {
				state.pinnedDms = [];
			}
			state.pinnedDms = state.pinnedDms.filter((id) => id !== action.payload.dmId);
		},
		createClanGroup: (state, action: PayloadAction<{ clanIds: string[]; name?: string }>) => {
			const { clanIds, name } = action.payload;
			const groupId = `group_${Date.now()}`;
			// A pinned shortcut can still belong to another folder.
			for (const group of Object.values(state.clanGroups.entities)) {
				for (const clanId of clanIds) {
					if (group) takeClanOutOfGroup(state, group.id, clanId);
				}
			}

			const newGroup: ClanGroup = {
				id: groupId,
				name,
				clanIds,
				isExpanded: false,
				createdAt: Date.now()
			};

			clanGroupAdapter.addOne(state.clanGroups, newGroup);

			const newOrder: ClanGroupItem[] = [];
			const processedClanIds = new Set<string>();

			newOrder.push({
				type: 'group',
				id: groupId,
				groupId
			});

			clanIds.forEach((id) => processedClanIds.add(id));

			state.clanGroupOrder.forEach((item) => {
				if (item.type === 'clan' && item.clanId && !processedClanIds.has(item.clanId)) {
					newOrder.push(item);
				} else if (item.type === 'group') {
					newOrder.push(item);
				}
			});

			state.clanGroupOrder = newOrder;
		},
		addClanToGroup: (state, action: PayloadAction<{ groupId: string; clanId: string }>) => {
			const { groupId, clanId } = action.payload;
			const group = state.clanGroups.entities[groupId];

			if (group && !group.clanIds.includes(clanId)) {
				for (const otherGroup of Object.values(state.clanGroups.entities)) {
					if (otherGroup && otherGroup.id !== groupId) takeClanOutOfGroup(state, otherGroup.id, clanId);
				}
				group.clanIds.push(clanId);

				state.clanGroupOrder = state.clanGroupOrder.filter((item) => !(item.type === 'clan' && item.clanId === clanId));
			}
		},
		removeClanFromGroup: (state, action: PayloadAction<{ groupId: string; clanId: string }>) => {
			const { groupId, clanId } = action.payload;
			takeClanOutOfGroup(state, groupId, clanId);
		},

		reorderClansInGroup: (state, action: PayloadAction<{ groupId: string; clanIds: string[] }>) => {
			const { groupId, clanIds } = action.payload;
			const group = state.clanGroups.entities[groupId];

			if (group) {
				group.clanIds = clanIds;
			}
		},

		toggleGroupExpanded: (state, action: PayloadAction<string>) => {
			const groupId = action.payload;
			const group = state.clanGroups.entities[groupId];

			if (group) {
				group.isExpanded = !group.isExpanded;
			}
		},

		collapseAllGroups: (state) => {
			Object.values(state.clanGroups.entities).forEach((group) => {
				if (group && group.isExpanded) {
					group.isExpanded = false;
				}
			});
		},

		updateClanGroupOrder: (state, action: PayloadAction<ClanGroupItem[]>) => {
			state.clanGroupOrder = action.payload;
		},
		reorderClanRailItems: (state, action: PayloadAction<{ items: ClanGroupItem[]; movedId: string }>) => {
			const { items, movedId } = action.payload;
			const moved = items.find((item) => item.id === movedId);
			if (!moved) return;
			const pins = state.pinnedClanItems ?? [];
			const pinKeys = new Set(pins.map(clanRailKey));
			if (pinKeys.has(clanRailKey(moved))) {
				// Reordering pins must not overwrite the ordinary order used by Unpin.
				const orderedKeys = [...new Set(items.map(clanRailKey))];
				state.pinnedClanItems = orderedKeys.flatMap((key) => pins.filter((pin) => clanRailKey(pin) === key));
				state.pinnedClanItems.push(...pins.filter((pin) => !orderedKeys.includes(clanRailKey(pin))));
				return;
			}

			const groupedClanIds = new Set(Object.values(state.clanGroups.entities).flatMap((group) => group?.clanIds ?? []));
			const isTopLevel = (item: ClanGroupItem) => (item.type === 'group' ? !!state.clanGroups.entities[item.id] : !groupedClanIds.has(item.id));
			const seen = new Set<string>();
			// Use the current state: taking a clan out can already have dissolved its folder.
			const order = [...state.clanGroupOrder, ...items].filter((item) => {
				const key = clanRailKey(item);
				if (!isTopLevel(item) || seen.has(key)) return false;
				seen.add(key);
				return true;
			});
			const unpinned = items.filter((item) => isTopLevel(item) && !pinKeys.has(clanRailKey(item)));
			const movedIndex = unpinned.findIndex((item) => item.id === movedId);
			if (movedIndex < 0) return;
			const nextItem = unpinned[movedIndex + 1];
			const previousItem = unpinned[movedIndex - 1];
			const oldIndex = order.findIndex((item) => item.id === movedId);
			if (!nextItem && !previousItem) {
				state.clanGroupOrder = order;
				return;
			}
			if (oldIndex >= 0) order.splice(oldIndex, 1);
			const insertIndex = nextItem
				? order.findIndex((item) => clanRailKey(item) === clanRailKey(nextItem))
				: order.findIndex((item) => clanRailKey(item) === clanRailKey(previousItem)) + 1;
			order.splice(insertIndex < 0 ? order.length : insertIndex, 0, moved);
			state.clanGroupOrder = order;
		},

		initializeClanGroupOrder: (state, action: PayloadAction<string[]>) => {
			if (state.clanGroupOrder.length === 0) {
				const order = state.clansOrder?.length ? state.clansOrder : action.payload;
				state.clanGroupOrder = order.map((clanId) => ({
					type: 'clan' as const,
					id: clanId,
					clanId
				}));
			}
		},
		clearClanGroups: (state) => {
			state.clanGroups = clanGroupAdapter.getInitialState();
			state.clanGroupOrder = [];
			state.pinnedClanItems = state.pinnedClanItems?.filter((item) => item.type === 'clan');
		}
	},
	extraReducers: (builder) => {
		// Match lifecycle actions by name to avoid importing the clan/account/store cycle.
		builder.addMatcher(
			(action) => action.type === 'clans/fetchClans/fulfilled',
			(state, action: PayloadAction<FetchClansPayload>) => {
				if (action.payload.fromCache) return;
				const clanIds = new Set(action.payload.clans.map((clan) => clan.id || clan.clan_id));
				pruneClanSettings(state, (id) => clanIds.has(id));
			}
		);
		builder.addMatcher(
			(action) => ['clans/remove', 'clans/removeByClanID', 'clans/deleteClans/fulfilled'].includes(action.type),
			(state, action: PayloadAction<string | null>) => {
				if (action.payload) pruneClanSettings(state, (id) => id !== action.payload);
			}
		);
	}
});
export const settingUserReducer = SettingSlice.reducer;

export const settingActions = {
	...SettingSlice.actions
};
export const getSettingState = (rootState: { [SETTING_USER_FEATURE_KEY]: SettingState }): SettingState => rootState[SETTING_USER_FEATURE_KEY];

export const selectPinnedDms = createSelector(getSettingState, (state) => state.pinnedDms || []);

const EMPTY_CLAN_PINS: ClanRailPin[] = [];
export const selectPinnedClanItems = createSelector(getSettingState, (state) => state.pinnedClanItems ?? EMPTY_CLAN_PINS);
export const selectIsClanRailItemPinned = (state: Parameters<typeof getSettingState>[0], type: ClanRailPin['type'], id: string) =>
	selectPinnedClanItems(state).some((pin) => pin.type === type && pin.id === id);

export const selectClanGroups = createSelector(getSettingState, (state) => clanGroupAdapter.getSelectors().selectAll(state.clanGroups));

export const selectClanGroupOrder = createSelector(getSettingState, (state) => state?.clanGroupOrder || []);
const selectBaseOrderedClansWithGroups = createSelector(
	[(_, clans: ClansEntity[]) => clans, selectClanGroups, selectClanGroupOrder],
	(clans, groups, order) => {
		if (!clans) {
			return [];
		}
		if (!order || order.length === 0) {
			return clans.map((clan) => ({
				type: 'clan' as const,
				id: clan.id,
				clan
			}));
		}

		const clanMap = Object.fromEntries(clans.map((clan) => [clan.id, clan]));
		const groupMap = Object.fromEntries(groups.map((group) => [group.id, group]));

		const clansInGroups = new Set<string>();
		groups.forEach((group) => {
			group.clanIds.forEach((clanId) => clansInGroups.add(clanId));
		});

		const orderedItems = order
			.map((item) => {
				if (item.type === 'clan' && item.clanId) {
					const clan = clanMap[item.clanId];
					return clan ? { type: 'clan' as const, id: item.id, clan } : null;
				} else if (item.type === 'group' && item.groupId) {
					const group = groupMap[item.groupId];
					return group ? { type: 'group' as const, id: item.id, group } : null;
				}
				return null;
			})
			.filter(Boolean);

		const orderedClanIds = new Set(
			order
				.filter((item) => item.type === 'clan')
				.map((item) => item.clanId)
				.filter(Boolean)
		);

		const remainingClans = clans
			.filter((clan) => !clansInGroups.has(clan.id) && !orderedClanIds.has(clan.id))
			.map((clan) => ({
				type: 'clan' as const,
				id: clan.id,
				clan
			}));

		return [...orderedItems, ...remainingClans];
	}
);

export const selectOrderedClansWithGroups = createSelector(
	[selectBaseOrderedClansWithGroups, selectPinnedClanItems, (_, clans: ClansEntity[]) => clans, selectClanGroups],
	(items, pins, clans, groups) => {
		if (!pins.length) return items;
		const clanMap = new Map((clans ?? []).map((clan) => [clan.id, clan]));
		const groupMap = new Map(groups.map((group) => [group.id, group]));
		const pinnedItems = pins.flatMap((pin): NonNullable<(typeof items)[number]>[] => {
			if (pin.type === 'clan') {
				const clan = clanMap.get(pin.id);
				return clan ? [{ type: 'clan', id: pin.id, clan }] : [];
			}
			const group = groupMap.get(pin.id);
			return group ? [{ type: 'group', id: pin.id, group }] : [];
		});
		const pinnedKeys = new Set(pinnedItems.map(clanRailKey));
		return [...pinnedItems, ...items.filter((item) => item && !pinnedKeys.has(clanRailKey(item)))];
	}
);
