import type { ChannelsEntity, RootState } from '@mezon/store';
import {
	getStore,
	selectAllAccount,
	selectChannelById,
	selectClanMemberInLoadedClans,
	selectClanView,
	selectCurrentChannel,
	selectCurrentDM,
	selectDirectPeer,
	selectDmGroupCurrentId,
	selectKnownUser,
	selectMemberClanByUserId,
	selectMemberDMByUserId,
	selectMemberGroupByUserId,
	useAppSelector
} from '@mezon/store';
import type { ChannelMembersEntity } from '@mezon/utils';

export const useUserById = (userID: string | undefined): ChannelMembersEntity | undefined => {
	return useAppSelector((state) => {
		if (!userID) return undefined;
		const currentDMId = selectDmGroupCurrentId(state);
		const isClanView = selectClanView(state);
		if (!isClanView) {
			return selectMemberGroupByUserId(state, currentDMId as string, userID as string) as unknown as ChannelMembersEntity;
		} else {
			return selectMemberClanByUserId(state, userID ?? '') as unknown as ChannelMembersEntity;
		}
	});
};

export const useUserByUserId = (userID: string | undefined): ChannelMembersEntity | undefined => {
	return useAppSelector((state) => {
		if (!userID) return undefined;
		const isClanView = selectClanView(state);
		return isClanView
			? (selectMemberClanByUserId(state, userID ?? '') as unknown as ChannelMembersEntity)
			: (selectMemberDMByUserId(state, userID ?? '') as unknown as ChannelMembersEntity);
	});
};

export const selectShownUser = (state: RootState, userId: string, dmId?: string | null) => {
	const account = selectAllAccount(state)?.user;
	if (account?.id === userId) return account;
	const users = [
		selectDirectPeer(state, userId),
		selectClanMemberInLoadedClans(state, userId)?.user,
		dmId ? selectMemberGroupByUserId(state, dmId, userId)?.user : undefined,
		selectMemberDMByUserId(state, userId),
		selectKnownUser(state, userId)
	];
	return (
		users.find((user) => user?.username && user.display_name) ?? users.find((user) => user?.username) ?? users.find((user) => user?.display_name)
	);
};

export const getTagById = (tagId: string | undefined): ChannelsEntity | undefined => {
	const store = getStore();
	if (!tagId) return undefined;
	return selectChannelById(store.getState(), tagId) || undefined;
};

export const useCurrentInbox = (): ChannelsEntity | null => {
	return useAppSelector((state) => {
		const isClanView = selectClanView(state);
		return isClanView ? selectCurrentChannel(state) : selectCurrentDM(state);
	});
};
