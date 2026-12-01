import { createSelector } from '@reduxjs/toolkit';
import { selectDmSort } from '../channels/channelmeta.slice';
import { selectDirectMessageEntities, selectDirectMessageIds } from './direct.slice';

export const selectOrderedDirectMessageIds = createSelector([selectDmSort, selectDirectMessageIds], (sortedIds, directIds) => {
	const directIdSet = new Set(directIds);
	const sortedIdSet = new Set(sortedIds);
	return [...sortedIds.filter((id) => directIdSet.has(id)), ...directIds.filter((id) => !sortedIdSet.has(id))];
});

export const selectOrderedDirectMessages = createSelector([selectOrderedDirectMessageIds, selectDirectMessageEntities], (ids, entities) =>
	ids.flatMap((id) => (entities[id] ? [entities[id]] : []))
);
