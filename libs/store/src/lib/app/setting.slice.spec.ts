import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import type { ClansEntity } from '../clans/clans.slice';
import type { ClanGroupItem, SettingState } from './setting.slice';
import { initialSettingState, reconcileRehydratedSettings, selectOrderedClansWithGroups, settingActions, settingUserReducer } from './setting.slice';

const clanItem = (id: string): ClanGroupItem => ({ type: 'clan', id, clanId: id });
const groupItem = (id: string): ClanGroupItem => ({ type: 'group', id, groupId: id });
const clans = ['a', 'b', 'c', 'd'].map((id) => ({ id, clan_id: id, clan_name: id }) as ClansEntity);
const rail = (state: SettingState, availableClans = clans) =>
	selectOrderedClansWithGroups({ settingsUser: state }, availableClans).map((item) => item?.id);

function fixture(isExpanded = true): SettingState {
	return {
		...initialSettingState,
		idActive: 'user-a',
		clanGroupOrder: [clanItem('a'), groupItem('folder'), clanItem('d')],
		clanGroups: {
			ids: ['folder'],
			entities: { folder: { id: 'folder', clanIds: ['b', 'c'], isExpanded } }
		}
	};
}

describe('local clan rail pins', () => {
	it('keeps pin order and puts an unpinned clan first in the ordinary list', () => {
		let state = fixture();
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'clan', id: 'd' }));
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		expect(rail(state)).toEqual(['d', 'folder', 'a']);
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'clan', id: 'd' }));
		expect(rail(state)).toEqual(['folder', 'd', 'a']);
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		expect(rail(state)).toEqual(['d', 'a', 'folder']);
	});

	it.each([false, true])(
		'detaches a newly added clan on pin and leaves it first outside the folder on unpin (folder pinned first: %s)',
		(folderFirst) => {
			let state = settingUserReducer(fixture(false), settingActions.addClanToGroup({ groupId: 'folder', clanId: 'd' }));
			state = settingUserReducer(state, settingActions.toggleGroupExpanded('folder'));
			if (folderFirst) state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
			state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('d')));
			expect(state.clanGroups.entities.folder).toMatchObject({ clanIds: ['b', 'c'], isExpanded: true });
			if (!folderFirst) state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
			const pinnedOrder = folderFirst ? ['folder', 'd', 'a'] : ['d', 'folder', 'a'];
			expect(rail(state)).toEqual(pinnedOrder);
			state = settingUserReducer(state, settingActions.toggleGroupExpanded('folder'));
			expect(rail(state)).toEqual(pinnedOrder);
			state = settingUserReducer(state, settingActions.toggleGroupExpanded('folder'));
			state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('d')));
			expect(rail(state)).toEqual(['folder', 'd', 'a']);
			expect(state.clanGroups.entities.folder?.clanIds).toEqual(['b', 'c']);
			state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
			expect(rail(state)).toEqual(['d', 'a', 'folder']);
		}
	);

	it('reorders pins independently and places the most recently unpinned clan first', () => {
		let state = fixture(false);
		for (const pin of [clanItem('d'), groupItem('folder'), clanItem('a')]) {
			state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		}
		state = settingUserReducer(
			state,
			settingActions.reorderClanRailItems({
				items: [clanItem('a'), clanItem('d'), groupItem('folder')],
				movedId: 'a'
			})
		);
		expect(rail(state)).toEqual(['a', 'd', 'folder']);
		expect(state.clanGroupOrder).toEqual(fixture().clanGroupOrder);
		for (const pin of [...(state.pinnedClanItems ?? [])]) state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		expect(rail(state)).toEqual(['d', 'a', 'folder']);
	});

	it('ignores a pending folder reorder that still includes a clan that was pinned out of the folder', () => {
		let state = settingUserReducer(fixture(), settingActions.addClanToGroup({ groupId: 'folder', clanId: 'd' }));
		state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('b')));
		state = settingUserReducer(state, settingActions.reorderClansInGroup({ groupId: 'folder', clanIds: ['d', 'b', 'c'] }));
		expect(state.clanGroups.entities.folder?.clanIds).toEqual(['c', 'd']);
		state = settingUserReducer(state, settingActions.reorderClansInGroup({ groupId: 'folder', clanIds: ['d', 'c'] }));
		expect(state.clanGroups.entities.folder?.clanIds).toEqual(['d', 'c']);
	});

	it('dissolves a two-clan folder on pin, keeping its sibling and all unrelated pins', () => {
		let state = fixture();
		for (const pin of [groupItem('folder'), clanItem('d'), clanItem('b')]) {
			state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		}
		expect(state.pinnedClanItems).toEqual([clanItem('d'), clanItem('b')]);
		expect(state.clanGroups.entities.folder).toBeUndefined();
		expect(rail(state)).toEqual(['d', 'b', 'a', 'c']);
		state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('b')));
		expect(state.clanGroupOrder.map((item) => item.id)).toEqual(['b', 'a', 'c', 'd']);
		expect(rail(state)).toEqual(['d', 'b', 'a', 'c']);
	});

	it('keeps pins at the top when an ordinary item is dropped before them', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(groupItem('folder')));
		state = settingUserReducer(
			state,
			settingActions.reorderClanRailItems({
				items: [clanItem('d'), groupItem('folder'), clanItem('a')],
				movedId: 'd'
			})
		);
		expect(rail(state)).toEqual(['folder', 'd', 'a']);
		expect(state.pinnedClanItems).toEqual([groupItem('folder')]);
	});

	it('keeps the remaining clan when dragging a child out of a pinned folder', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('d')));
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
		state = settingUserReducer(state, settingActions.removeClanFromGroup({ groupId: 'folder', clanId: 'b' }));
		state = settingUserReducer(
			state,
			settingActions.reorderClanRailItems({
				items: [clanItem('b'), groupItem('folder'), clanItem('a'), clanItem('d')],
				movedId: 'b'
			})
		);
		expect(rail(state)).toEqual(['d', 'b', 'a', 'c']);
		expect(state.clanGroups.ids).toEqual([]);
		expect(state.pinnedClanItems).toEqual([clanItem('d')]);
	});

	it('puts a pinned clan only in the folder it is explicitly dragged into', () => {
		let state = fixture();
		state.clanGroups.ids.push('other');
		state.clanGroups.entities.other = { id: 'other', clanIds: ['a', 'd'], isExpanded: false };
		state.clanGroupOrder = [groupItem('folder'), groupItem('other')];
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('other')));
		state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('b')));
		state = settingUserReducer(state, settingActions.addClanToGroup({ clanId: 'b', groupId: 'other' }));
		expect(state.clanGroups.entities.other?.clanIds).toEqual(['a', 'd', 'b']);
		expect(state.clanGroups.entities.folder).toBeUndefined();
		expect(state.pinnedClanItems).toEqual([groupItem('other')]);
		expect(rail(state)).toEqual(['other', 'c']);
	});

	it('clears the individual pins when two pinned clans are dragged together to create a folder', () => {
		let state = fixture();
		for (const pin of [clanItem('a'), groupItem('folder'), clanItem('d')]) {
			state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		}
		state = settingUserReducer(state, settingActions.createClanGroup({ clanIds: ['a', 'd'] }));
		const newFolder = Object.values(state.clanGroups.entities).find((group) => group.id !== 'folder');
		expect(newFolder?.clanIds).toEqual(['a', 'd']);
		expect(state.pinnedClanItems).toEqual([groupItem('folder')]);
		expect(rail(state)).toEqual(['folder', newFolder?.id]);
	});

	it.each(['clans/remove', 'clans/removeByClanID', 'clans/deleteClans/fulfilled'])(
		'prunes a removed clan and its dissolved folder on %s',
		(type) => {
			let state = settingUserReducer(fixture(), settingActions.toggleClanPin(groupItem('folder')));
			state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('d')));
			state = settingUserReducer(state, { type, payload: 'b' });
			expect(state.pinnedClanItems).toEqual([clanItem('d')]);
			expect(state.clanGroups.ids).toEqual([]);
			expect(
				rail(
					state,
					clans.filter((clan) => clan.id !== 'b')
				)
			).toEqual(['d', 'a', 'c']);
		}
	);

	it('prunes stale pins only after a successful fresh clan list, including an empty result', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('a')));
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
		for (const action of [
			{ type: 'clans/fetchClans/pending' },
			{ type: 'clans/fetchClans/rejected' },
			{ type: 'clans/removeAll' },
			{ type: 'clans/fetchClans/fulfilled', payload: { clans: [], fromCache: true } }
		]) {
			expect(settingUserReducer(state, action)).toBe(state);
		}
		state = settingUserReducer(state, { type: 'clans/fetchClans/fulfilled', payload: { clans: [] } });
		expect(state.pinnedClanItems).toEqual([]);
		expect(state.clanGroups.ids).toEqual([]);
		expect(rail(state, [])).toEqual([]);
	});

	it('clears folder pins when folders are removed, preserving individual clan pins', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('d')));
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
		state = settingUserReducer(state, settingActions.clearClanGroups());
		expect(state.pinnedClanItems).toEqual([clanItem('d')]);
		expect(rail(state)).toEqual(['d', 'a', 'b', 'c']);
	});

	it('supports old persisted settings and keeps pins isolated from a different account', () => {
		const legacy = fixture();
		delete legacy.pinnedClanItems;
		expect(rail(legacy)).toEqual(['a', 'folder', 'd']);
		let state = settingUserReducer(legacy, settingActions.toggleClanPin(clanItem('a')));
		state = settingUserReducer(state, settingActions.setSettingLocal('user-a'));
		expect(state.pinnedClanItems).toEqual([clanItem('a')]);
		state = settingUserReducer(state, settingActions.setSettingLocal('user-b'));
		expect(state.pinnedClanItems).toEqual([]);
	});

	it('keeps the rest of the saved clan order when unpinning before the rail initializes', () => {
		const state = { ...initialSettingState, clansOrder: ['d', 'c', 'b', 'a'], pinnedClanItems: [clanItem('a')] };
		const unpinned = settingUserReducer(state, settingActions.toggleClanPin(clanItem('a')));
		expect(rail(unpinned)).toEqual(['a', 'd', 'c', 'b']);
	});

	it.each([true, false])(
		'repairs legacy pinned folder members on reload and persists their new position on unpin (folder dissolves: %s)',
		async (dissolves) => {
			const legacy = fixture();
			legacy.pinnedClanItems = [groupItem('folder'), clanItem('b')];
			legacy.pinnedDms = ['dm'];
			if (!dissolves) {
				legacy.clanGroups.entities.folder.clanIds.push('d');
				legacy.clanGroupOrder = [clanItem('a'), groupItem('folder')];
			}
			const encoded = Object.fromEntries(Object.entries(legacy).map(([key, value]) => [key, JSON.stringify(value)]));
			const data = new Map([['persist:settingsUser', JSON.stringify(encoded)]]);
			const storage = {
				getItem: async (key: string) => data.get(key) ?? null,
				setItem: async (key: string, value: string) => {
					data.set(key, value);
				},
				removeItem: async (key: string) => {
					data.delete(key);
				}
			};
			const loadStore = async () => {
				const store = configureStore({
					reducer: {
						settingsUser: persistReducer(
							{ key: 'settingsUser', storage, stateReconciler: reconcileRehydratedSettings, timeout: 0 },
							settingUserReducer
						)
					},
					middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
				});
				const persistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
					const persistor = persistStore(store, undefined, () => resolve(persistor));
				});
				return { store, persistor };
			};

			const first = await loadStore();
			const restored = first.store.getState().settingsUser;
			expect(restored.clanGroups.entities.folder?.clanIds).toEqual(dissolves ? undefined : ['c', 'd']);
			expect(restored.pinnedClanItems).toEqual(dissolves ? [clanItem('b')] : [groupItem('folder'), clanItem('b')]);
			expect(rail(restored)).toEqual(dissolves ? ['b', 'a', 'c', 'd'] : ['folder', 'b', 'a']);
			first.store.dispatch(settingActions.toggleClanPin(clanItem('b')));
			await first.persistor.flush();
			first.persistor.pause();

			const second = await loadStore();
			const reloaded = second.store.getState().settingsUser;
			expect(reloaded.clanGroupOrder[0]).toEqual(clanItem('b'));
			expect(reloaded.pinnedClanItems).toEqual(dissolves ? [] : [groupItem('folder')]);
			expect(reloaded.clanGroups).toEqual(restored.clanGroups);
			expect(rail(reloaded)).toEqual(rail(restored));
			expect(reloaded.pinnedDms).toEqual(['dm']);
			await second.persistor.flush();
			second.persistor.pause();
		}
	);
});
