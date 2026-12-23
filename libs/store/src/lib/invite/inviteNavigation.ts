import type { InviteTarget } from '@mezon/utils';
import { ThreadStatus, acceptedInvitePath, clanInvitePath, isChannelInvite, isDmOrGroupChannelType, isRealClanId } from '@mezon/utils';
import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { createAsyncThunk } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import { CHANNELS_FEATURE_KEY, channelsActions, selectChannelByIdAndClanId } from '../channels/channels.slice';
import { clansActions, selectClanById, selectWelcomeChannelByClanId } from '../clans/clans.slice';
import type { RootState } from '../store';

export interface ResolveAcceptedInvitePathArgs {
	invite: InviteTarget | undefined | null;
	accepted: InviteTarget;
	refreshClans?: boolean;
}

export interface ResolveClanInvitePathArgs {
	clanId: string;
	refreshClans?: boolean;
}

export function selectPublicWelcomeChannelId(state: RootState, clanId: string): string | null {
	if (!isRealClanId(clanId)) {
		return null;
	}
	const welcomeChannelId = selectWelcomeChannelByClanId(state, clanId);
	if (!welcomeChannelId || welcomeChannelId === '0') {
		return null;
	}
	const channel = selectChannelByIdAndClanId(state, clanId, welcomeChannelId);
	if (!channel) {
		return null;
	}
	if (channel.clan_id && channel.clan_id !== clanId) {
		return null;
	}
	if (channel.channel_private || isDmOrGroupChannelType(channel.type)) {
		return null;
	}
	const isArchivedThread = channel.type === ChannelType.CHANNEL_TYPE_THREAD && channel.active === ThreadStatus.archived;
	const isArchived = Boolean(state[CHANNELS_FEATURE_KEY]?.byClans[clanId]?.archiveStateByChannel?.[welcomeChannelId]?.isArchived);
	if (isArchivedThread || isArchived) {
		return null;
	}
	return channel.id || welcomeChannelId;
}

function hasLoadedClanChannels(state: RootState, clanId: string): boolean {
	const clanChannels = state[CHANNELS_FEATURE_KEY]?.byClans[clanId];
	return Boolean(clanChannels && (clanChannels.channelsCache || (clanChannels.fetchChannelSuccess && clanChannels.entities.ids.length > 0)));
}

async function resolvePublicWelcomeChannelIdForClan(
	dispatch: ThunkDispatch<unknown, unknown, UnknownAction>,
	getState: () => RootState,
	clanId: string,
	refreshClans: boolean
): Promise<string | null> {
	try {
		if (refreshClans || !selectClanById(clanId)(getState())) {
			await dispatch(clansActions.fetchClans({ noCache: refreshClans })).unwrap();
		}
		const welcomeChannelId = selectWelcomeChannelByClanId(getState(), clanId);
		if (!welcomeChannelId || welcomeChannelId === '0') {
			return null;
		}
		if (refreshClans || !hasLoadedClanChannels(getState(), clanId)) {
			await dispatch(channelsActions.fetchChannels({ clanId, noCache: refreshClans })).unwrap();
		}
		return selectPublicWelcomeChannelId(getState(), clanId);
	} catch {
		return null;
	}
}

export const resolveAcceptedInvitePath = createAsyncThunk<string, ResolveAcceptedInvitePathArgs, { state: RootState }>(
	'invite/resolveAcceptedInvitePath',
	async ({ invite, accepted, refreshClans = true }, { dispatch, getState }) => {
		const clanId = accepted.clan_id || '';
		if (!isRealClanId(clanId)) {
			return acceptedInvitePath(invite, accepted);
		}
		if (isChannelInvite(invite) && invite?.clan_id === accepted.clan_id && invite?.channel_id === accepted.channel_id) {
			if (refreshClans) {
				void dispatch(clansActions.fetchClans({ noCache: true }));
			}
			return acceptedInvitePath(invite, accepted);
		}
		const publicWelcomeChannelId = await resolvePublicWelcomeChannelIdForClan(dispatch, getState, clanId, refreshClans);
		return acceptedInvitePath(invite, accepted, publicWelcomeChannelId);
	}
);

export const resolveClanInvitePath = createAsyncThunk<string, ResolveClanInvitePathArgs, { state: RootState }>(
	'invite/resolveClanInvitePath',
	async ({ clanId, refreshClans = false }, { dispatch, getState }) => {
		if (!isRealClanId(clanId)) {
			return clanInvitePath(clanId);
		}
		const publicWelcomeChannelId = await resolvePublicWelcomeChannelIdForClan(dispatch, getState, clanId, refreshClans);
		return clanInvitePath(clanId, publicWelcomeChannelId);
	}
);
