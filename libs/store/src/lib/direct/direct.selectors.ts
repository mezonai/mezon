import { createSelector } from '@reduxjs/toolkit';
import { selectDmSort } from '../channels/channelmeta.slice';
import { getDirectState, selectDirectMessageEntities, selectDirectMessageIds } from './direct.slice';

const selectDirectApiOrderedIds = createSelector(getDirectState, (state) => state.apiOrderedIds ?? state.ids);

export const selectApiOrderedDirectMessages = createSelector(
	[selectDirectApiOrderedIds, selectDirectMessageIds, selectDirectMessageEntities],
	(apiOrderedIds, directIds, entities) => {
		const directIdSet = new Set(directIds);
		return [...new Set([...apiOrderedIds, ...directIds])].flatMap((id) => (directIdSet.has(id) && entities[id] ? [entities[id]] : []));
	}
);

export const selectOrderedDirectMessageIds = createSelector([selectDmSort, selectDirectMessageIds], (sortedIds, directIds) => {
	const directIdSet = new Set(directIds);
	const sortedIdSet = new Set(sortedIds);
	return [...sortedIds.filter((id) => directIdSet.has(id)), ...directIds.filter((id) => !sortedIdSet.has(id))];
});

export const selectOrderedDirectMessages = createSelector([selectOrderedDirectMessageIds, selectDirectMessageEntities], (ids, entities) =>
	ids.flatMap((id) => (entities[id] ? [entities[id]] : []))
);
