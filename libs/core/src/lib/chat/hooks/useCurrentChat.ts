import { getStore, selectClanMemberPointEntities, selectClanView, selectDmGroupCurrentId, selectGroupMembersEntities } from '@mezon/store';

export function getCurrentChatData() {
	const state = getStore().getState();

	const directId = selectDmGroupCurrentId(state);
	const isClanView = selectClanView(state);
	const allClanUsersEntities = selectClanMemberPointEntities(state);
	const allDmUsersEntities = selectGroupMembersEntities(state, directId as string);

	const currentChatUsersEntities = isClanView ? allClanUsersEntities : allDmUsersEntities;

	return {
		currentChatUsersEntities
	};
}
