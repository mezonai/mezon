import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import type { ClansEntity } from '../clans/clans.slice';
import type { ClanGroupItem, SettingState } from './setting.slice';
import { initialSettingState, selectOrderedClansWithGroups, settingActions, settingUserReducer } from './setting.slice';

const clanItem = (id: string): ClanGroupItem => ({ type: 'clan', id, clanId: id });
const groupItem = (id: string): ClanGroupItem => ({ type: 'group', id, groupId: id });
const clans = ['a', 'b', 'c', 'd'].map((id) => ({ id, clan_id: id, clan_name: id }) as ClansEntity);
const rail = (state: SettingState, availableClans = clans) =>
	selectOrderedClansWithGroups({ settingsUser: state }, availableClans).map((item) => item?.id);

function fixture(): SettingState {
	return {
		...initialSettingState,
		idActive: 'user-a',
		clanGroupOrder: [clanItem('a'), groupItem('folder'), clanItem('d')],
		clanGroups: {
			ids: ['folder'],
			entities: { folder: { id: 'folder', clanIds: ['b', 'c'], isExpanded: true } }
		}
	};
}

describe('local clan rail pins', () => {
	it('appends clan and folder pins in one order and restores the ordinary position on unpin', () => {
		let state = fixture();
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'clan', id: 'd' }));
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		expect(rail(state)).toEqual(['d', 'folder', 'a']);
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'clan', id: 'd' }));
		expect(rail(state)).toEqual(['folder', 'a', 'd']);
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		expect(rail(state)).toEqual(['a', 'folder', 'd']);
	});

	it('pins a clan inside a folder as a shortcut without changing membership or expansion', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin({ type: 'clan', id: 'b' }));
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'group', id: 'folder' }));
		expect(rail(state)).toEqual(['b', 'folder', 'a', 'd']);
		expect(state.clanGroups.entities.folder).toMatchObject({ clanIds: ['b', 'c'], isExpanded: true });
		state = settingUserReducer(state, settingActions.toggleClanPin({ type: 'clan', id: 'b' }));
		expect(rail(state)).toEqual(['folder', 'a', 'd']);
	});

	it('reorders pins independently of the ordinary order, including a folder child shortcut', () => {
		let state = fixture();
		for (const pin of [clanItem('d'), groupItem('folder'), clanItem('b')]) {
			state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		}
		state = settingUserReducer(
			state,
			settingActions.reorderClanRailItems({
				items: [clanItem('b'), clanItem('d'), groupItem('folder'), clanItem('a')],
				movedId: 'b'
			})
		);
		expect(rail(state)).toEqual(['b', 'd', 'folder', 'a']);
		expect(state.clanGroupOrder).toEqual(fixture().clanGroupOrder);
		for (const pin of [...(state.pinnedClanItems ?? [])]) state = settingUserReducer(state, settingActions.toggleClanPin(pin));
		expect(rail(state)).toEqual(['a', 'folder', 'd']);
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

	it('does not restore a dissolved folder or duplicate its pinned child after dragging the child out', () => {
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('b')));
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
		state = settingUserReducer(state, settingActions.removeClanFromGroup({ groupId: 'folder', clanId: 'b' }));
		state = settingUserReducer(
			state,
			settingActions.reorderClanRailItems({
				items: [groupItem('folder'), clanItem('a'), clanItem('d'), clanItem('b')],
				movedId: 'b'
			})
		);
		expect(rail(state)).toEqual(['b', 'a', 'c', 'd']);
		expect(state.clanGroups.ids).toEqual([]);
		expect(state.pinnedClanItems).toEqual([clanItem('b')]);
		state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('b')));
		expect(rail(state)).toEqual(['a', 'c', 'b', 'd']);
	});

	it('moves a pinned shortcut to another folder without leaving it in both folders', () => {
		let state = fixture();
		state.clanGroups.ids.push('other');
		state.clanGroups.entities.other = { id: 'other', clanIds: ['a', 'd'], isExpanded: false };
		state.clanGroupOrder = [groupItem('folder'), groupItem('other')];
		state = settingUserReducer(state, settingActions.toggleClanPin(clanItem('b')));
		state = settingUserReducer(state, settingActions.addClanToGroup({ clanId: 'b', groupId: 'other' }));
		expect(state.clanGroups.entities.other?.clanIds).toEqual(['a', 'd', 'b']);
		expect(state.clanGroups.entities.folder).toBeUndefined();
		expect(rail(state)).toEqual(['b', 'c', 'other']);
	});

	it.each(['clans/remove', 'clans/removeByClanID', 'clans/deleteClans/fulfilled'])(
		'prunes a removed clan and its dissolved folder on %s',
		(type) => {
			let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('b')));
			state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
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
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('b')));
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
		let state = settingUserReducer(fixture(), settingActions.toggleClanPin(clanItem('b')));
		state = settingUserReducer(state, settingActions.toggleClanPin(groupItem('folder')));
		state = settingUserReducer(state, settingActions.clearClanGroups());
		expect(state.pinnedClanItems).toEqual([clanItem('b')]);
		expect(rail(state)).toEqual(['b', 'a', 'c', 'd']);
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

	it('rehydrates the pin order and folder state through the existing settings persistence', async () => {
		const data = new Map<string, string>();
		const storage = {
			getItem: async (key: string) => data.get(key) ?? null,
			setItem: async (key: string, value: string) => {
				data.set(key, value);
			},
			removeItem: async (key: string) => {
				data.delete(key);
			}
		};
		const makeStore = () =>
			configureStore({
				reducer: { settingsUser: persistReducer({ key: 'settingsUser', storage, timeout: 0 }, settingUserReducer) },
				middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
			});
		const first = makeStore();
		const firstPersistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
			const persistor = persistStore(first, undefined, () => resolve(persistor));
		});
		first.dispatch(settingActions.setSettingLocal('user-a'));
		first.dispatch(settingActions.initializeClanGroupOrder(clans.map((clan) => clan.id)));
		first.dispatch(settingActions.createClanGroup({ clanIds: ['b', 'c'] }));
		const folderId = first.getState().settingsUser.clanGroups.ids[0];
		first.dispatch(settingActions.toggleGroupExpanded(folderId));
		first.dispatch(settingActions.toggleClanPin(clanItem('d')));
		first.dispatch(settingActions.toggleClanPin(groupItem(folderId)));
		first.dispatch(
			settingActions.reorderClanRailItems({
				items: [groupItem(folderId), clanItem('d'), clanItem('a')],
				movedId: folderId
			})
		);
		await firstPersistor.flush();
		firstPersistor.pause();

		const reloaded = makeStore();
		const secondPersistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
			const persistor = persistStore(reloaded, undefined, () => resolve(persistor));
		});
		reloaded.dispatch(settingActions.setSettingLocal('user-a'));
		expect(rail(reloaded.getState().settingsUser)).toEqual([folderId, 'd', 'a']);
		expect(reloaded.getState().settingsUser.clanGroups.entities[folderId]?.isExpanded).toBe(true);
		await secondPersistor.flush();
		secondPersistor.pause();
	});
});
