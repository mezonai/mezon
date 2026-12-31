import { captureSentryError } from '@mezon/logger';
import type { SfuBreakoutRoomEventPayload } from '@mezon/transport';
import { SfuBreakoutApiError, callSfuBreakoutMerge, callSfuBreakoutRoom } from '@mezon/transport';
import { LENGHT_USER_ID, isRealClanId, type IvoiceInfo, type LoadingStatus } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type {
	ApiGenerateMeetTokenResponse,
	ApiVoiceChannelUser,
	ApiVoiceJoinWaitingUser,
	VoiceJoinReviewedEvent,
	VoiceJoinWaitingEvent,
	VoiceLeavedEvent
} from 'mezon-js';
import { ChannelType } from 'mezon-js';
import type { SfuBreakoutParticipant } from 'mezon-js-protobuf';
import type { ScreenShareEvent } from 'node_modules/mezon-js-protobuf/dist/rtapi/realtime';
import { selectCurrentUserId } from '../account/account.slice';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import { channelsActions } from '../channels/channels.slice';
import type { MezonValueContext } from '../helpers';
import { ensureClientAsync, ensureSession, fetchDataWithSocketFallback, getMezonCtx } from '../helpers';
import { generateMeetToken } from '../meet/meet.slice';
import { normalizeSfuWsUrl } from '../meet/sfuUrl';
import type { RootState } from '../store';
import type { BreakoutInviteState, BreakoutRoomState, BreakoutRule, HostedBreakout } from './breakout';
import {
	API_FAILED_PRECONDITION,
	API_INVALID_ARGUMENT,
	API_NOT_FOUND,
	breakoutInviteRoomId,
	breakoutInviteToken,
	breakoutSignalFromEvent,
	createOpenedHostedBreakout,
	loadHostedBreakouts,
	noteHostedBreakoutAutoCloseFailure,
	observeHostedRooms,
	saveHostedBreakouts,
	voiceMembersByChannelId
} from './breakout';
import { callGenerateMeetTokenExternalWithRecovery } from './externalCallSession';
import { recordingParams, withRecordingUser } from './recordingSignal';

export * from './breakout';
export { RECORDING_ANNOUNCE_INTERVAL_MS, RECORDING_INDICATOR_TTL_MS, parseRecordingParams, recordingParams } from './recordingSignal';

export const VOICE_FEATURE_KEY = 'voice';

export interface VoiceEntity extends ApiVoiceChannelUser {
	id: string;
}

export enum EVoiceInteractEvent {
	SENT_FLOWERS = 1,
	RECORDING = 2
}
export enum EInvoice {
	INVOICE,
	SHARING_SCREEN
}

export interface InVoiceInfor {
	clanId: string;
	channelId: string;
	status: EInvoice;
}

export interface VoiceUserData {
	id?: string;
	user_id: string;
	user_name: string;
	user_avatar: string;
	peer_id?: number;
	device_type?: string;
	sharing_screen?: boolean;
}

export function normalizeVoiceDeviceType(deviceType?: string): 'desktop' | 'mobile' {
	return deviceType?.trim().toLowerCase() === 'mobile' ? 'mobile' : 'desktop';
}

export function getVoiceSessionId(userId: string, deviceType?: string): string {
	return `${userId}:${normalizeVoiceDeviceType(deviceType)}`;
}

function recomputeUserInVoiceStatus(state: VoiceState, userId: string): void {
	if (!userId) return;
	let fallback: InVoiceInfor | undefined;
	for (const [clanId, rooms] of Object.entries(state.listVoiceMemberByClan)) {
		for (const [channelId, room] of Object.entries(rooms ?? {})) {
			for (const entity of Object.values(room?.entities ?? {})) {
				if (entity?.user_id !== userId) continue;
				if (entity.sharing_screen) {
					state.listInVoiceStatus[userId] = {
						clanId,
						channelId,
						status: EInvoice.SHARING_SCREEN
					};
					return;
				}
				if (!fallback) {
					fallback = {
						clanId,
						channelId,
						status: EInvoice.INVOICE
					};
				}
			}
		}
	}
	if (fallback) {
		state.listInVoiceStatus[userId] = fallback;
	} else {
		delete state.listInVoiceStatus[userId];
	}
}

export const UsersInVoiceAdapter = createEntityAdapter({
	selectId: (user: VoiceUserData) => user.id ?? getVoiceSessionId(user.user_id, user.device_type)
});

export type VoiceRecordingStatus = 'idle' | 'starting' | 'recording' | 'paused' | 'stopping' | 'error';

export interface VoiceRecordingState {
	status: VoiceRecordingStatus;
	startedAt: number | null;
	pausedAt: number | null;
	pausedMs: number;
	deadlineAt: number | null;
	streamingToDisk: boolean;
	pipeline: 'worker' | 'canvas' | 'none';
	degraded: boolean;
	error: string | null;
}

export const VOICE_JOIN_WAITING_TIMEOUT_MS = 600_000;

export const isVoiceJoinNotFoundError = (error: unknown): boolean => {
	if (!error || typeof error !== 'object') return false;
	const err = error as {
		code?: number;
		status?: number;
		error?: { code?: number; status?: number };
	};
	return (
		err.code === 404 ||
		err.code === API_NOT_FOUND ||
		err.status === 404 ||
		err.error?.code === 404 ||
		err.error?.code === API_NOT_FOUND ||
		err.error?.status === 404
	);
};

export interface VoiceWaitingUser {
	user_id: string;
	username?: string;
	display_name?: string;
	avatar?: string;
	create_time_seconds?: string;
	receivedAt?: number;
}

export interface VoiceJoinWaitingState {
	channelId: string;
	clanId: string;
	clanName: string;
	channelLabel: string;
	channelPrivate: number;
	joinRole: 'speaker' | 'audience';
	url?: string;
	startedAt?: number;
}

export interface VoiceState {
	voiceInfo: IvoiceInfo | null;
	loadingStatus: LoadingStatus;
	error?: string | null;
	showMicrophone: boolean;
	showCamera: boolean;
	showScreen: boolean;
	noiseSuppressionEnabled: boolean;
	noiseSuppressionReady: boolean;
	statusCall: boolean;
	voiceConnectionState: boolean;
	fullScreen?: boolean;
	isJoined: boolean;
	isGroupCallJoined: boolean;
	token: string;
	sfuUrl: string;
	stream: MediaStream | null | undefined;
	externalToken: string | undefined;
	externalSfuUrl?: string;
	activeExternalJoinRequestId?: string;
	guestUserId: string | undefined;
	guestAccessToken: string | undefined;
	joinCallExtStatus: number | null | LoadingStatus;
	isPiPMode?: boolean;
	openPopOut?: boolean;
	openChatBox?: boolean;
	externalChatUnread: number;
	externalGroup?: boolean;
	presenceRevisionByClan: Record<string, number>;
	listInVoiceStatus: Record<string, InVoiceInfor>;
	cache?: CacheMetadata;
	contextMenu: {
		openedParticipantId: string | null;
		position: { x: number; y: number };
	} | null;
	listVoiceMemberByClan: Record<string, Record<string, EntityState<VoiceUserData, string>>>;
	voiceMembersLoadedByClan: Record<string, boolean>;
	recording: VoiceRecordingState;
	recordingUserIds: string[];
	breakoutRoom: BreakoutRoomState | null;
	breakoutInvite: BreakoutInviteState | null;
	breakoutParents: string[];
	hostedBreakouts: Record<string, HostedBreakout>;
	hostedBreakoutsOwnerId: string | null;
	breakoutPending: boolean;
	closingBreakoutIds: string[];
	voiceJoinWaiting: VoiceJoinWaitingState | null;
	voiceJoinRejected: boolean;
	waitingUsersByChannel: Record<string, VoiceWaitingUser[]>;
}

type fetchVoiceChannelMembersPayload = {
	clanId: string;
	channelId: string;
	channelType: ChannelType;
	noCache?: boolean;
};

export type FetchVoiceChannelMembersResponse = {
	users: ApiVoiceChannelUser[];
	presenceRevision?: number;
	clanId: string;
	channelId: string;
	fromCache?: boolean;
};

export interface ApiGenerateMeetTokenResponseExtend extends ApiGenerateMeetTokenResponse {
	guest_user_id?: string;
	guest_access_token?: string;
}

const selectCachedVoiceMembers = createSelector(
	[(state: RootState) => state[VOICE_FEATURE_KEY], (_, clan_id: string) => clan_id, (_, __, channel_id: string) => channel_id],
	(voiceState, clan_id, channel_id) => {
		return voiceState.listVoiceMemberByClan[clan_id][channel_id];
	}
);

export const fetchVoiceChannelMembersCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	channelId: string,
	channelType: ChannelType,
	noCache = false
) => {
	const state = getState();
	const voiceState = state[VOICE_FEATURE_KEY];
	const apiKey = createApiKey('fetchVoiceChannelMembers', clanId, 'voice_user_list');
	const shouldForceCall = shouldForceApiCall(apiKey, voiceState?.cache, noCache);

	if (!shouldForceCall) {
		return {
			fromCache: true
		};
	}

	const response = await fetchDataWithSocketFallback(
		ensuredMezon,
		{
			api_name: 'ListChannelVoiceUsers',
			list_channel_users_req: {
				limit: 100,
				state: 1,
				channel_type: channelType,
				clan_id: clanId
			}
		},
		(session) => ensuredMezon.client.listChannelVoiceUsers(session, clanId || '0'),
		'voice_user_list'
	);

	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false
	};
};

export const fetchVoiceChannelMembers = createAsyncThunk(
	'voice/fetchVoiceChannelMembers',
	async ({ clanId, channelId, channelType, noCache }: fetchVoiceChannelMembersPayload, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			for (let attempt = 0; attempt < 3; attempt++) {
				const revision = (thunkAPI.getState() as RootState).voice.presenceRevisionByClan[clanId] ?? 0;
				const response = await fetchVoiceChannelMembersCached(
					thunkAPI.getState as () => RootState,
					mezon,
					clanId,
					channelId,
					channelType,
					noCache || attempt > 0
				);
				if (((thunkAPI.getState() as RootState).voice.presenceRevisionByClan[clanId] ?? 0) !== revision) continue;
				return { users: response.voice_channel_users ?? [], channelId, clanId, fromCache: response.fromCache, presenceRevision: revision };
			}
			throw new Error('Voice presence changed during snapshot refresh');
		} catch (error) {
			captureSentryError(error, 'voice/fetchVoiceChannelMembers');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const sendRecordingState = createAsyncThunk(
	'voice/sendRecordingState',
	async ({ isRecording, clanId, channelId }: { isRecording: boolean; clanId: string; channelId: string }, thunkAPI) => {
		try {
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as RootState;
			const senderId = selectCurrentUserId(state);
			return await mezon.client.writeVoiceInteractiveEvent(
				mezon.session,
				clanId,
				channelId,
				senderId,
				senderId,
				EVoiceInteractEvent.RECORDING,
				recordingParams(isRecording)
			);
		} catch (error) {
			captureSentryError(error, 'voice/sendRecordingState');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export type MeetJoinRejection = { status?: number; meetingFull: boolean };

const GRPC_PERMISSION_DENIED = 7;

const meetJoinRejection = async (error: unknown): Promise<MeetJoinRejection> => {
	if (typeof Response === 'undefined' || !(error instanceof Response)) return { meetingFull: false };
	if (error.status !== 403) return { status: error.status, meetingFull: false };
	try {
		const body = new Uint8Array(await error.clone().arrayBuffer());
		const isProtoStatus = body[0] === 0x08 && body[1] === GRPC_PERMISSION_DENIED;
		const isJsonStatus = new RegExp(`"code"\\s*:\\s*${GRPC_PERMISSION_DENIED}\\b`).test(new TextDecoder().decode(body));
		return { status: error.status, meetingFull: isProtoStatus || isJsonStatus };
	} catch {
		return { status: error.status, meetingFull: false };
	}
};

export type GenerateMeetTokenExternalPayload = {
	token: string;
	username?: string;
	metadata?: string;
	isGuest?: boolean;
	silent?: boolean;
};

export const generateMeetTokenExternal = createAsyncThunk(
	'meet/generateMeetTokenExternal',
	async ({ token, username, metadata, isGuest }: GenerateMeetTokenExternalPayload, thunkAPI) => {
		try {
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			return await callGenerateMeetTokenExternalWithRecovery(mezon, { token, username, metadata, isGuest });
		} catch (error) {
			captureSentryError(error, 'meet/generateMeetTokenExternal');
			return thunkAPI.rejectWithValue(await meetJoinRejection(error));
		}
	}
);

export const getMeetJoinStatus = createAsyncThunk(
	'meet/getMeetJoinStatus',
	async ({ token, guestUserId }: { token: string; guestUserId: string }, thunkAPI) => {
		try {
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			return await mezon.client.getMeetJoinStatus(token, guestUserId);
		} catch (error) {
			return thunkAPI.rejectWithValue(await meetJoinRejection(error));
		}
	}
);

const VOICE_JOIN_WAITING_LIST_ATTEMPTS = 3;

export const fetchVoiceJoinWaiting = createAsyncThunk('voice/fetchVoiceJoinWaiting', async ({ channelId }: { channelId: string }, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		for (let attempt = 0; attempt < VOICE_JOIN_WAITING_LIST_ATTEMPTS; attempt++) {
			const before = getVoiceState(thunkAPI.getState() as RootState).waitingUsersByChannel[channelId];
			const response = await mezon.client.listVoiceJoinWaiting(mezon.session, { channel_id: channelId });
			if (getVoiceState(thunkAPI.getState() as RootState).waitingUsersByChannel[channelId] !== before) continue;
			thunkAPI.dispatch(voiceActions.setVoiceWaitingUsers({ channelId, users: response.users ?? [] }));
			return;
		}
	} catch (error) {
		return thunkAPI.rejectWithValue(error);
	}
});

export const kickVoiceMember = createAsyncThunk('meet/kickVoiceMember', async ({ user_id }: { user_id?: string }, thunkAPI) => {
	try {
		const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
		const state = thunkAPI.getState() as RootState;
		const voiceInfor = selectVoiceInfo(state);
		const response = await mezon.client.removeMezonMeetParticipant(mezon.session, {
			clan_id: voiceInfor?.clanId as string,
			channel_id: voiceInfor?.channelId,
			user_id: user_id as string
		});
		return response;
	} catch (error) {
		captureSentryError(error, 'meet/generateMeetTokenExternal');
		return thunkAPI.rejectWithValue(error);
	}
});

export const muteVoiceMember = createAsyncThunk('meet/muteVoiceMember', async ({ user_id }: { user_id?: string }, thunkAPI) => {
	try {
		const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
		const state = thunkAPI.getState() as RootState;
		const voiceInfor = selectVoiceInfo(state);
		const response = await mezon.client.muteMezonMeetParticipant(mezon.session, {
			clan_id: voiceInfor?.clanId as string,
			channel_id: voiceInfor?.channelId,
			user_id: user_id as string
		});
		return response;
	} catch (error) {
		captureSentryError(error, 'meet/generateMeetTokenExternal');
		return thunkAPI.rejectWithValue(error);
	}
});

export const giveFlowers = createAsyncThunk('meet/giveFlowers', async ({ receiver_id }: { receiver_id: string }, thunkAPI) => {
	try {
		const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
		const state = thunkAPI.getState() as RootState;
		const voiceInfor = selectVoiceInfo(state);
		const sender_id = selectCurrentUserId(state);
		const response = await mezon.client.writeVoiceInteractiveEvent(
			mezon.session,
			voiceInfor?.clanId as string,
			voiceInfor?.channelId as string,
			sender_id,
			receiver_id,
			EVoiceInteractEvent.SENT_FLOWERS,
			''
		);

		return response;
	} catch (error) {
		captureSentryError(error, 'meet/generateMeetTokenExternal');
		return thunkAPI.rejectWithValue(error);
	}
});

function extractGrpcErrorCode(error: unknown): number | undefined {
	return error instanceof SfuBreakoutApiError ? error.code : undefined;
}

export function buildMeetMetadataForClan(state: RootState, clanId: string): string {
	const userProfile = state.account.userProfile;
	const userId = userProfile?.user?.id || '';
	const clanMember = state.usersClan?.byClans?.[clanId]?.entities?.entities?.[userId];
	const clanProfile = state.userClanProfile?.entities?.[`${clanId}${userId}`];
	const username =
		clanMember?.clan_nick ||
		clanProfile?.nick_name ||
		clanMember?.prioritizeName ||
		userProfile?.user?.display_name ||
		userProfile?.user?.username ||
		'';
	const avatar = clanMember?.clan_avatar || clanProfile?.avatar || userProfile?.user?.avatar_url || '';
	return username || avatar ? `${username};${avatar}` : '';
}

export type OpenBreakoutRoomsPayload = {
	clanId: string;
	parentChannelId: string;
	roomCount: number;
	rule: BreakoutRule;
	listParticipants: SfuBreakoutParticipant[];
	inviteeIds: string[];
};

export type OpenBreakoutRoomsResult =
	| {
			outcome: 'opened';
			hosted: HostedBreakout;
			openedCount: number;
	  }
	| { outcome: 'failed'; code?: number };

export const openBreakoutRooms = createAsyncThunk<OpenBreakoutRoomsResult, OpenBreakoutRoomsPayload>(
	'voice/openBreakoutRooms',
	async ({ clanId, parentChannelId, roomCount, rule, listParticipants, inviteeIds }, thunkAPI) => {
		try {
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as RootState;
			const ownerUserId = selectCurrentUserId(state);
			if (!ownerUserId) {
				return { outcome: 'failed' };
			}
			const response = await callSfuBreakoutRoom(mezon.client, {
				parent_channel_id: parentChannelId,
				room_count: roomCount,
				break_rule_type: rule,
				list_participants: listParticipants
			});
			const roomIds = (response.list_child_rooms ?? []).filter((id) => Boolean(id) && id !== '0');
			if (!response.breakout_id || response.breakout_id === '0' || roomIds.length === 0) {
				return { outcome: 'failed' };
			}
			const hosted = createOpenedHostedBreakout({
				breakoutId: response.breakout_id,
				parentChannelId,
				clanId,
				roomIds,
				ownerUserId,
				invitees: inviteeIds,
				openedAtUnixSecs: Math.floor(Date.now() / 1000)
			});
			return {
				outcome: 'opened',
				hosted,
				openedCount: roomIds.length
			};
		} catch (error) {
			const code = extractGrpcErrorCode(error);
			if (code !== API_FAILED_PRECONDITION) {
				captureSentryError(error, 'voice/openBreakoutRooms');
			}
			return { outcome: 'failed', code };
		}
	}
);

export type CloseBreakoutRoomsResult = {
	parentChannelId: string;
	breakoutId: string;
	outcome: 'closed' | 'failed';
};

export const closeBreakoutRooms = createAsyncThunk<CloseBreakoutRoomsResult, { parentChannelId: string; breakoutId: string }>(
	'voice/closeBreakoutRooms',
	async ({ parentChannelId, breakoutId }, thunkAPI) => {
		try {
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			await callSfuBreakoutMerge(mezon.client, { target_id: breakoutId });
			return { parentChannelId, breakoutId, outcome: 'closed' };
		} catch (error) {
			if (extractGrpcErrorCode(error) === API_NOT_FOUND) {
				return { parentChannelId, breakoutId, outcome: 'closed' };
			}
			captureSentryError(error, 'voice/closeBreakoutRooms');
			return { parentChannelId, breakoutId, outcome: 'failed' };
		}
	}
);

export type AutoCloseHostedBreakoutResult = {
	parentChannelId: string;
	breakoutId: string;
	outcome: 'closed' | 'stillOccupied' | 'failed';
	permanent?: boolean;
};

export const autoCloseHostedBreakout = createAsyncThunk<AutoCloseHostedBreakoutResult, { parentChannelId: string; breakoutId: string }>(
	'voice/autoCloseHostedBreakout',
	async ({ parentChannelId, breakoutId }, thunkAPI) => {
		try {
			const hosted = (thunkAPI.getState() as RootState)[VOICE_FEATURE_KEY].hostedBreakouts[parentChannelId];
			if (hosted?.breakoutId === breakoutId) {
				const refreshed = await thunkAPI.dispatch(
					fetchVoiceChannelMembers({
						clanId: hosted.clanId,
						channelId: parentChannelId,
						channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
						noCache: true
					})
				);
				if (fetchVoiceChannelMembers.fulfilled.match(refreshed)) {
					const voiceState = (thunkAPI.getState() as RootState)[VOICE_FEATURE_KEY];
					const observation = observeHostedRooms(hosted, true, voiceMembersByChannelId(voiceState.listVoiceMemberByClan[hosted.clanId]));
					if (observation && observation.occupants.size > 0) {
						return { parentChannelId, breakoutId, outcome: 'stillOccupied' };
					}
				}
			}
			const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));
			await callSfuBreakoutMerge(mezon.client, { target_id: breakoutId });
			return { parentChannelId, breakoutId, outcome: 'closed' };
		} catch (error) {
			const code = extractGrpcErrorCode(error);
			if (code === API_NOT_FOUND) {
				return { parentChannelId, breakoutId, outcome: 'closed' };
			}
			return { parentChannelId, breakoutId, outcome: 'failed', permanent: code === API_INVALID_ARGUMENT };
		}
	}
);

export const returnToMainRoom = createAsyncThunk('voice/returnToMainRoom', async (_, thunkAPI) => {
	try {
		const state = thunkAPI.getState() as RootState;
		const voiceState = state[VOICE_FEATURE_KEY];
		const breakoutRoom = voiceState.breakoutRoom;
		const voiceInfo = voiceState.voiceInfo;
		if (!breakoutRoom || !voiceInfo?.clanId) {
			return null;
		}
		const clanId = voiceInfo.clanId;
		const parentChannelId = breakoutRoom.parentChannelId;
		const parentChannel = state.channels?.byClans?.[clanId]?.entities?.entities?.[parentChannelId];
		const parentLabel = parentChannel?.channel_label || breakoutRoom.parentLabel || voiceInfo.channelLabel;
		const parentPrivate = parentChannel?.channel_private ?? 0;
		const fallbackToken = voiceState.breakoutInvite?.invite.kind === 'Return' ? breakoutInviteToken(voiceState.breakoutInvite.invite) : null;
		thunkAPI.dispatch(voiceSlice.actions.dismissBreakoutInvite());

		const metadata = buildMeetMetadataForClan(state, clanId);
		let nextToken = '';
		let nextSfuUrl = voiceState.sfuUrl;
		try {
			const tokenRes = await thunkAPI
				.dispatch(
					generateMeetToken({
						channelId: parentChannelId,
						roomName: '',
						metadata
					})
				)
				.unwrap();
			nextToken = tokenRes?.token || fallbackToken || '';
			if (tokenRes?.url) {
				nextSfuUrl = tokenRes.url;
			}
		} catch (tokenErr) {
			if (fallbackToken) {
				nextToken = fallbackToken;
			} else {
				throw tokenErr;
			}
		}
		if (!nextToken) {
			return null;
		}
		void thunkAPI.dispatch(
			channelsActions.joinChat({
				clanId,
				channelId: parentChannelId,
				channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
				isPublic: !parentPrivate
			})
		);
		thunkAPI.dispatch(
			voiceSlice.actions.applyBreakoutRoomSwitch({
				channelId: parentChannelId,
				channelLabel: parentLabel,
				channelPrivate: parentPrivate,
				token: nextToken,
				sfuUrl: nextSfuUrl,
				breakoutRoom: null
			})
		);
		return { clanId, channelId: parentChannelId };
	} catch (error) {
		captureSentryError(error, 'voice/returnToMainRoom');
		return thunkAPI.rejectWithValue(error);
	}
});

export const acceptBreakoutInvite = createAsyncThunk(
	'voice/acceptBreakoutInvite',
	async ({ selectedRoomId }: { selectedRoomId?: string } = {}, thunkAPI) => {
		try {
			const state = thunkAPI.getState() as RootState;
			const voiceState = state[VOICE_FEATURE_KEY];
			const inviteState = voiceState.breakoutInvite;
			const voiceInfo = voiceState.voiceInfo;
			if (!inviteState || !voiceInfo?.clanId || !voiceInfo?.channelId) {
				return null;
			}
			const activeParentId = voiceState.breakoutRoom ? voiceState.breakoutRoom.parentChannelId : voiceInfo.channelId;
			if (inviteState.parentChannelId !== activeParentId) {
				thunkAPI.dispatch(voiceSlice.actions.dismissBreakoutInvite());
				return null;
			}
			if (inviteState.invite.kind === 'Return') {
				return await thunkAPI.dispatch(returnToMainRoom()).unwrap();
			}
			const targetRoomId = breakoutInviteRoomId(inviteState.invite, selectedRoomId);
			const fallbackToken = breakoutInviteToken(inviteState.invite);
			thunkAPI.dispatch(voiceSlice.actions.dismissBreakoutInvite());
			if (!targetRoomId) {
				return null;
			}
			const clanId = voiceInfo.clanId;
			const targetChannel = state.channels?.byClans?.[clanId]?.entities?.entities?.[targetRoomId];
			const targetLabel = targetChannel?.channel_label || targetRoomId;
			const targetPrivate = targetChannel?.channel_private ?? 0;
			const parentLabel = voiceState.breakoutRoom ? voiceState.breakoutRoom.parentLabel : voiceInfo.channelLabel;

			const metadata = buildMeetMetadataForClan(state, clanId);
			let nextToken = '';
			let nextSfuUrl = voiceState.sfuUrl;
			try {
				const tokenRes = await thunkAPI
					.dispatch(
						generateMeetToken({
							channelId: targetRoomId,
							roomName: '',
							metadata
						})
					)
					.unwrap();
				nextToken = tokenRes?.token || fallbackToken || '';
				if (tokenRes?.url) {
					nextSfuUrl = tokenRes.url;
				}
			} catch (tokenErr) {
				if (fallbackToken) {
					nextToken = fallbackToken;
				} else {
					throw tokenErr;
				}
			}
			if (!nextToken) {
				return null;
			}
			void thunkAPI.dispatch(
				channelsActions.joinChat({
					clanId,
					channelId: targetRoomId,
					channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
					isPublic: !targetPrivate
				})
			);
			thunkAPI.dispatch(
				voiceSlice.actions.applyBreakoutRoomSwitch({
					channelId: targetRoomId,
					channelLabel: targetLabel,
					channelPrivate: targetPrivate,
					token: nextToken,
					sfuUrl: nextSfuUrl,
					breakoutRoom: {
						parentChannelId: activeParentId,
						parentLabel,
						roomId: targetRoomId
					}
				})
			);
			return { clanId, channelId: targetRoomId };
		} catch (error) {
			captureSentryError(error, 'voice/acceptBreakoutInvite');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const reviewVoiceJoin = createAsyncThunk(
	'voice/reviewVoiceJoin',
	async ({ channelId, userId, approve }: { channelId: string; userId: string; approve: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const res = await mezon.client.reviewVoiceJoin(mezon.session, {
				channel_id: channelId,
				user_id: userId,
				approve
			});
			return { channelId, userId, approved: res?.approved ?? approve };
		} catch (error) {
			if (!isVoiceJoinNotFoundError(error)) {
				captureSentryError(error, 'voice/reviewVoiceJoin');
			}
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const initialVoiceState: VoiceState = {
	loadingStatus: 'not loaded',
	error: null,
	voiceInfo: null,
	showMicrophone: false,
	showCamera: false,
	showScreen: false,
	noiseSuppressionEnabled: false,
	noiseSuppressionReady: false,
	statusCall: false,
	voiceConnectionState: false,
	fullScreen: false,
	isJoined: false,
	isGroupCallJoined: false,
	token: '',
	sfuUrl: '',
	stream: null,
	externalToken: undefined,
	externalSfuUrl: undefined,
	activeExternalJoinRequestId: undefined,
	guestUserId: undefined,
	guestAccessToken: undefined,
	joinCallExtStatus: null,
	isPiPMode: false,
	openPopOut: false,
	openChatBox: false,
	externalChatUnread: 0,
	externalGroup: false,
	presenceRevisionByClan: {},
	listInVoiceStatus: {},
	contextMenu: null,
	listVoiceMemberByClan: {},
	voiceMembersLoadedByClan: {},
	recording: {
		status: 'idle',
		startedAt: null,
		pausedAt: null,
		pausedMs: 0,
		deadlineAt: null,
		streamingToDisk: false,
		pipeline: 'none',
		degraded: false,
		error: null
	},
	recordingUserIds: [],
	breakoutRoom: null,
	breakoutInvite: null,
	breakoutParents: [],
	hostedBreakouts: {},
	hostedBreakoutsOwnerId: null,
	breakoutPending: false,
	closingBreakoutIds: [],
	voiceJoinWaiting: null,
	voiceJoinRejected: false,
	waitingUsersByChannel: {}
};

export const voiceSlice = createSlice({
	name: VOICE_FEATURE_KEY,
	initialState: initialVoiceState,
	reducers: {
		add: (
			state,
			action: PayloadAction<{
				clan_id: string;
				channel_id: string;
				user_id: string;
				user_name: string;
				user_avatar: string;
				peer_id?: number;
				device_type?: string;
			}>
		) => {
			const { clan_id, channel_id, user_id, user_name, user_avatar, peer_id, device_type } = action.payload;
			state.presenceRevisionByClan[clan_id] = (state.presenceRevisionByClan[clan_id] ?? 0) + 1;
			state.listVoiceMemberByClan[clan_id] ??= {};
			const normalizedDevice = normalizeVoiceDeviceType(device_type);
			const sessionId = getVoiceSessionId(user_id, normalizedDevice);
			for (const [otherClanId, clanRooms] of Object.entries(state.listVoiceMemberByClan)) {
				for (const [otherChannelId, otherRoom] of Object.entries(clanRooms ?? {})) {
					if ((otherClanId === clan_id && otherChannelId === channel_id) || !otherRoom) continue;
					const idsToRemove = Object.values(otherRoom.entities)
						.filter(
							(entity): entity is VoiceUserData =>
								Boolean(entity) &&
								((entity!.id ?? getVoiceSessionId(entity!.user_id, entity!.device_type)) === sessionId ||
									(Boolean(peer_id) && entity!.user_id === user_id && entity!.peer_id === peer_id))
						)
						.map((entity) => entity.id ?? getVoiceSessionId(entity.user_id, entity.device_type));
					if (idsToRemove.length > 0) {
						UsersInVoiceAdapter.removeMany(otherRoom, idsToRemove);
					}
				}
			}
			const room = (state.listVoiceMemberByClan[clan_id][channel_id] ??= UsersInVoiceAdapter.getInitialState());
			const previous = room.entities[sessionId];
			const fallbackAny = Object.values(room.entities).find((entity) => entity?.user_id === user_id);
			const trimmedName = user_name?.trim() || '';
			const trimmedAvatar = user_avatar?.trim() || '';
			const nextPeerId = peer_id ?? previous?.peer_id;
			const nextEntity: VoiceUserData = {
				id: sessionId,
				user_id,
				user_name: trimmedName || previous?.user_name || fallbackAny?.user_name || '',
				user_avatar: trimmedAvatar || previous?.user_avatar || fallbackAny?.user_avatar || '',
				device_type: normalizedDevice,
				sharing_screen: previous?.sharing_screen ?? false
			};
			if (nextPeerId !== undefined) {
				nextEntity.peer_id = nextPeerId;
			}
			state.listVoiceMemberByClan[clan_id][channel_id] = UsersInVoiceAdapter.upsertOne(room, nextEntity);
			if (user_id) {
				recomputeUserInVoiceStatus(state, user_id);
			}
		},
		remove: (state, action: PayloadAction<VoiceLeavedEvent>) => {
			const voice = action.payload;
			state.presenceRevisionByClan[voice.clan_id] = (state.presenceRevisionByClan[voice.clan_id] ?? 0) + 1;
			const room = state.listVoiceMemberByClan[voice.clan_id]?.[voice.voice_channel_id];
			if (room) {
				const rawDevice = voice.device_type?.trim() || '';
				const incomingPeerId = voice.peer_id ?? 0;
				if (!incomingPeerId && !rawDevice) {
					const idsToRemove = Object.values(room.entities)
						.filter((entity): entity is VoiceUserData => entity?.user_id === voice.voice_user_id)
						.map((entity) => entity.id ?? getVoiceSessionId(entity.user_id, entity.device_type));
					if (idsToRemove.length > 0) {
						UsersInVoiceAdapter.removeMany(room, idsToRemove);
					}
				} else {
					let matchedByPeer: VoiceUserData | undefined;
					if (incomingPeerId > 0) {
						matchedByPeer = Object.values(room.entities).find(
							(entity): entity is VoiceUserData => entity?.user_id === voice.voice_user_id && entity.peer_id === incomingPeerId
						);
					}
					if (matchedByPeer) {
						UsersInVoiceAdapter.removeOne(room, matchedByPeer.id ?? getVoiceSessionId(matchedByPeer.user_id, matchedByPeer.device_type));
					} else {
						const sessionId = getVoiceSessionId(voice.voice_user_id, rawDevice);
						const existing = room.entities[sessionId];
						if (existing && !(existing.peer_id && incomingPeerId && existing.peer_id !== incomingPeerId)) {
							UsersInVoiceAdapter.removeOne(room, sessionId);
						}
					}
				}
			}
			recomputeUserInVoiceStatus(state, voice.voice_user_id);
		},
		removeFromClanInvoice: (state, action: PayloadAction<{ id: string; clanId: string }>) => {
			const userId = action.payload.id;
			const entitiesOfUser = state.listVoiceMemberByClan[action.payload.clanId];

			state.presenceRevisionByClan[action.payload.clanId] = (state.presenceRevisionByClan[action.payload.clanId] ?? 0) + 1;
			if (entitiesOfUser) {
				Object.values(entitiesOfUser).forEach((room) => {
					const idsToRemove = Object.values(room.entities)
						.filter((entity): entity is VoiceUserData => entity?.user_id === userId)
						.map((entity) => entity.id ?? getVoiceSessionId(entity.user_id, entity.device_type));
					if (idsToRemove.length > 0) {
						UsersInVoiceAdapter.removeMany(room, idsToRemove);
					}
				});
				recomputeUserInVoiceStatus(state, userId);
			}
		},
		voiceEnded: (state, action: PayloadAction<{ channelId: string; clanId: string }>) => {
			const { channelId, clanId } = action.payload;
			delete state.waitingUsersByChannel[channelId];
			state.presenceRevisionByClan[clanId] = (state.presenceRevisionByClan[clanId] ?? 0) + 1;
			const clanState = state.listVoiceMemberByClan[clanId];
			const affectedUsers = new Set<string>();
			if (clanState?.[channelId]) {
				for (const entity of Object.values(clanState[channelId].entities)) {
					if (entity?.user_id) affectedUsers.add(entity.user_id);
				}
				delete clanState[channelId];
			}
			for (const [userId, status] of Object.entries(state.listInVoiceStatus)) {
				if (status.clanId === clanId && status.channelId === channelId) {
					affectedUsers.add(userId);
				}
			}
			affectedUsers.forEach((userId) => recomputeUserInVoiceStatus(state, userId));
		},
		setJoined: (state, action) => {
			state.isJoined = action.payload;
		},
		openVoiceContextMenu: (state, action: PayloadAction<{ participantId: string; position: { x: number; y: number } }>) => {
			state.contextMenu = {
				openedParticipantId: action.payload.participantId,
				position: action.payload.position
			};
		},
		closeVoiceContextMenu: (state) => {
			state.contextMenu = null;
		},
		setGroupCallJoined: (state, action) => {
			state.isGroupCallJoined = action.payload;
		},
		setToken: (state, action) => {
			state.token = action.payload;
		},
		setSfuUrl: (state, action: PayloadAction<string>) => {
			state.sfuUrl = action.payload;
		},
		setVoiceInfo: (state, action: PayloadAction<IvoiceInfo>) => {
			if (state.voiceInfo?.channelId !== action.payload.channelId) {
				if (state.voiceInfo?.channelId) {
					delete state.waitingUsersByChannel[state.voiceInfo.channelId];
				}
				if (state.breakoutRoom && state.breakoutRoom.roomId !== action.payload.channelId) {
					state.breakoutRoom = null;
					state.breakoutParents = [];
				}
				if (
					state.breakoutInvite &&
					state.breakoutInvite.parentChannelId !== action.payload.channelId &&
					state.breakoutRoom?.roomId !== action.payload.channelId
				) {
					state.breakoutInvite = null;
				}
				state.voiceInfo = action.payload;
			}
		},
		setVoiceInfoId: (state, action: PayloadAction<string>) => {
			if (state.voiceInfo) {
				state.voiceInfo = {
					...state.voiceInfo,
					roomId: action.payload
				};
			}
		},
		setShowMicrophone: (state, action: PayloadAction<boolean>) => {
			state.showMicrophone = action.payload;
		},
		setShowCamera: (state, action: PayloadAction<boolean>) => {
			state.showCamera = action.payload;
		},
		setShowScreen: (state, action: PayloadAction<boolean>) => {
			state.showScreen = action.payload;
		},
		setNoiseSuppressionEnabled: (state, action: PayloadAction<boolean>) => {
			if (state.noiseSuppressionEnabled !== action.payload) state.noiseSuppressionReady = false;
			state.noiseSuppressionEnabled = action.payload;
		},
		setNoiseSuppressionReady: (state, action: PayloadAction<boolean>) => {
			state.noiseSuppressionReady = state.noiseSuppressionEnabled && action.payload;
		},
		setRecordingState: (state, action: PayloadAction<Partial<VoiceRecordingState>>) => {
			state.recording = { ...state.recording, ...action.payload };
		},
		resetRecordingState: (state) => {
			state.recording = { ...initialVoiceState.recording };
		},
		setUserRecording: (state, action: PayloadAction<{ userId: string; isRecording: boolean }>) => {
			const next = withRecordingUser(state.recordingUserIds, action.payload.userId, action.payload.isRecording);
			if (next) {
				state.recordingUserIds = next;
			}
		},
		clearRecordingUsers: (state) => {
			if (state.recordingUserIds.length) {
				state.recordingUserIds = [];
			}
		},
		setStatusCall: (state, action: PayloadAction<boolean>) => {
			state.statusCall = action.payload;
		},
		setVoiceConnectionState: (state, action: PayloadAction<boolean>) => {
			state.voiceConnectionState = action.payload;
		},
		setStreamScreen: (state, action: PayloadAction<MediaStream | null | undefined>) => {
			state.stream = action.payload;
		},
		setFullScreen: (state, action: PayloadAction<boolean>) => {
			state.fullScreen = action.payload;
		},
		resetVoiceControl: (state, action: PayloadAction<{ keepBreakout?: boolean } | undefined>) => {
			state.showMicrophone = false;
			state.showCamera = false;
			state.showScreen = false;
			state.noiseSuppressionEnabled = false;
			state.noiseSuppressionReady = false;
			state.voiceConnectionState = false;
			state.voiceInfo = null;
			state.fullScreen = false;
			state.isJoined = false;
			state.isGroupCallJoined = false;
			state.token = '';
			state.sfuUrl = '';
			state.stream = null;
			state.openPopOut = false;
			state.recordingUserIds = [];
			state.waitingUsersByChannel = {};
			if (action.payload?.keepBreakout) {
				return;
			}
			state.breakoutRoom = null;
			state.breakoutInvite = null;
			state.breakoutParents = [];
			state.breakoutPending = false;
			state.voiceJoinWaiting = null;
		},
		setVoiceJoinWaiting: (state, action: PayloadAction<VoiceJoinWaitingState | null>) => {
			state.voiceJoinWaiting = action.payload
				? {
						...action.payload,
						startedAt: action.payload.startedAt ?? Date.now()
					}
				: null;
			state.voiceJoinRejected = false;
		},
		clearVoiceJoinWaiting: (state) => {
			state.voiceJoinWaiting = null;
		},
		clearVoiceJoinRejected: (state) => {
			state.voiceJoinRejected = false;
		},
		pruneExpiredVoiceWaitingUsers: (state, action: PayloadAction<{ channelId: string; now?: number }>) => {
			const { channelId, now = Date.now() } = action.payload;
			const existing = state.waitingUsersByChannel[channelId];
			if (!existing?.length) return;
			const remaining = existing.filter((u) => !u.receivedAt || now - u.receivedAt < VOICE_JOIN_WAITING_TIMEOUT_MS);
			if (remaining.length === 0) {
				delete state.waitingUsersByChannel[channelId];
			} else if (remaining.length !== existing.length) {
				state.waitingUsersByChannel[channelId] = remaining;
			}
		},
		setVoiceWaitingUsers: (state, action: PayloadAction<{ channelId: string; users: ApiVoiceJoinWaitingUser[] }>) => {
			const { channelId, users } = action.payload;
			if (users.length === 0) {
				delete state.waitingUsersByChannel[channelId];
				return;
			}
			const now = Date.now();
			state.waitingUsersByChannel[channelId] = users.map((user) => ({
				user_id: String(user.user_id),
				username: user.username ?? '',
				display_name: user.display_name ?? '',
				avatar: user.avatar ?? '',
				create_time_seconds: user.create_time_seconds ?? '',
				receivedAt: Math.min(now, Number(user.create_time_seconds) * 1000 || now)
			}));
		},
		setExternalToken: (state, action: PayloadAction<string>) => {
			state.externalToken = action.payload;
		},
		setExternalSfuUrl: (state, action: PayloadAction<string | undefined>) => {
			state.externalSfuUrl = normalizeSfuWsUrl(action.payload) || undefined;
		},
		receiveVoiceJoinWaitingEvent: (state, action: PayloadAction<VoiceJoinWaitingEvent>) => {
			const evt = action.payload;
			const channelId = evt.channel_id ? String(evt.channel_id) : '';
			const userId = evt.user_id ? String(evt.user_id) : '';
			if (!channelId || !userId) return;
			const existing = state.waitingUsersByChannel[channelId] ?? [];
			if (evt.action === 1) {
				const remaining = existing.filter((u) => String(u.user_id) !== userId);
				if (remaining.length === 0) {
					delete state.waitingUsersByChannel[channelId];
				} else {
					state.waitingUsersByChannel[channelId] = remaining;
				}
				return;
			}
			const nextUser: VoiceWaitingUser = {
				user_id: userId,
				username: evt.username ?? '',
				display_name: evt.display_name ?? '',
				avatar: evt.avatar ?? '',
				create_time_seconds: evt.create_time_seconds ?? '',
				receivedAt: Date.now()
			};
			state.waitingUsersByChannel[channelId] = [...existing.filter((u) => String(u.user_id) !== userId), nextUser];
		},
		receiveVoiceJoinReviewedEvent: (state, action: PayloadAction<{ event: VoiceJoinReviewedEvent; selfUserId?: string }>) => {
			const { event, selfUserId } = action.payload;
			const channelId = event.channel_id ? String(event.channel_id) : '';
			const userId = event.user_id ? String(event.user_id) : '';
			if (channelId && userId && state.waitingUsersByChannel[channelId]) {
				const remaining = state.waitingUsersByChannel[channelId].filter((u) => String(u.user_id) !== userId);
				if (remaining.length === 0) {
					delete state.waitingUsersByChannel[channelId];
				} else {
					state.waitingUsersByChannel[channelId] = remaining;
				}
			}
			if (selfUserId && userId === String(selfUserId) && state.voiceJoinWaiting?.channelId === channelId) {
				const waitingTarget = state.voiceJoinWaiting;
				state.voiceJoinWaiting = null;
				if (event.approved && event.token) {
					state.isJoined = true;
					state.voiceInfo = {
						clanId: (event.clan_id ? String(event.clan_id) : '') || waitingTarget.clanId,
						clanName: waitingTarget.clanName,
						channelId,
						channelLabel: waitingTarget.channelLabel,
						channelPrivate: waitingTarget.channelPrivate,
						joinRole: waitingTarget.joinRole
					};
					state.sfuUrl = event.url || waitingTarget.url || '';
					state.token = event.token;
				} else if (!event.approved) {
					state.voiceJoinRejected = true;
				}
			}
		},
		resetExternalCall: (state) => {
			state.showMicrophone = false;
			state.showCamera = false;
			state.showScreen = false;
			state.voiceConnectionState = false;
			state.voiceInfo = null;
			state.fullScreen = false;
			state.isJoined = false;
			state.externalToken = undefined;
			state.externalSfuUrl = undefined;
			state.activeExternalJoinRequestId = undefined;
			state.guestAccessToken = undefined;
			state.guestUserId = undefined;
			state.stream = null;
			state.joinCallExtStatus = null;
			state.recordingUserIds = [];
			state.breakoutRoom = null;
			state.breakoutInvite = null;
			state.breakoutParents = [];
			state.breakoutPending = false;
			state.externalChatUnread = 0;
		},
		syncHostedBreakoutsOwner: (state, action: PayloadAction<string | null>) => {
			const nextOwnerId = action.payload || null;
			if (state.hostedBreakoutsOwnerId === nextOwnerId) {
				return;
			}
			state.hostedBreakoutsOwnerId = nextOwnerId;
			state.closingBreakoutIds = [];
			if (!nextOwnerId) {
				state.hostedBreakouts = {};
				state.breakoutRoom = null;
				state.breakoutInvite = null;
				state.breakoutParents = [];
				state.breakoutPending = false;
				return;
			}
			state.hostedBreakouts = loadHostedBreakouts(nextOwnerId);
		},
		receiveBreakoutRoomEvent: (state, action: PayloadAction<{ event: SfuBreakoutRoomEventPayload; selfUserId?: string }>) => {
			if (!state.isJoined || !state.voiceInfo?.channelId || state.externalGroup || state.externalToken) {
				return;
			}
			const { event, selfUserId } = action.payload;
			const inBreakout = Boolean(state.breakoutRoom && state.breakoutRoom.roomId === state.voiceInfo.channelId);
			const parentChannelId = inBreakout && state.breakoutRoom ? state.breakoutRoom.parentChannelId : state.voiceInfo.channelId;
			const clanVoiceRooms = state.listVoiceMemberByClan[state.voiceInfo.clanId];
			const signal = breakoutSignalFromEvent(event, parentChannelId, inBreakout, state.breakoutParents, (channelId) =>
				Object.values(clanVoiceRooms?.[channelId]?.entities ?? {}).some((member) => Boolean(member?.user_id && member.user_id !== selfUserId))
			);
			if (!signal) {
				return;
			}
			if (signal.kind === 'Invite') {
				if (!state.breakoutParents.includes(parentChannelId)) {
					state.breakoutParents.push(parentChannelId);
				}
				state.breakoutInvite = {
					parentChannelId,
					invite: signal.invite
				};
				return;
			}
			if (signal.kind === 'Closed') {
				const hosted = state.hostedBreakouts[parentChannelId];
				if (hosted) {
					hosted.closedSignal = true;
				}
				if (state.breakoutInvite?.parentChannelId === parentChannelId) {
					state.breakoutInvite = null;
				}
			}
		},
		dismissBreakoutInvite: (state) => {
			state.breakoutInvite = null;
		},
		applyBreakoutRoomSwitch: (
			state,
			action: PayloadAction<{
				channelId: string;
				channelLabel: string;
				channelPrivate: number;
				token: string;
				sfuUrl: string;
				breakoutRoom: BreakoutRoomState | null;
			}>
		) => {
			const { channelId, channelLabel, channelPrivate, token, sfuUrl, breakoutRoom } = action.payload;
			state.breakoutRoom = breakoutRoom;
			state.breakoutParents = breakoutRoom ? [breakoutRoom.parentChannelId] : [];
			state.breakoutInvite = null;
			state.isJoined = true;
			state.token = token;
			state.openPopOut = false;
			state.showScreen = false;
			state.stream = null;
			state.recordingUserIds = [];
			if (sfuUrl) {
				state.sfuUrl = sfuUrl;
			}
			if (state.voiceInfo) {
				if (state.voiceInfo.channelId && state.voiceInfo.channelId !== channelId) {
					delete state.waitingUsersByChannel[state.voiceInfo.channelId];
				}
				state.voiceInfo = {
					...state.voiceInfo,
					channelId,
					channelLabel,
					channelPrivate
				};
			}
		},
		updateHostedBreakoutState: (state, action: PayloadAction<{ parentChannelId: string; hosted: HostedBreakout; persist?: boolean }>) => {
			const { parentChannelId, hosted, persist } = action.payload;
			if (!state.hostedBreakouts[parentChannelId] || state.hostedBreakouts[parentChannelId].breakoutId !== hosted.breakoutId) {
				return;
			}
			state.hostedBreakouts[parentChannelId] = hosted;
			if (persist && state.hostedBreakoutsOwnerId) {
				saveHostedBreakouts(state.hostedBreakoutsOwnerId, state.hostedBreakouts);
			}
		},

		setPiPModeMobile: (state, action) => {
			state.isPiPMode = action.payload;
		},
		setOpenPopOut: (state, action: PayloadAction<boolean>) => {
			state.openPopOut = action.payload;
		},
		setToggleChatBox: (state) => {
			state.openChatBox = !state.openChatBox;
			if (state.openChatBox) {
				state.externalChatUnread = 0;
			}
		},
		noteExternalChatMessage: (state) => {
			if (!state.openChatBox) {
				state.externalChatUnread += 1;
			}
		},
		clearExternalChatUnread: (state) => {
			state.externalChatUnread = 0;
		},
		setExternalGroup: (state) => {
			state.externalGroup = true;
		},
		removeInVoiceInChannel: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			delete state.waitingUsersByChannel[channelId];
			const affectedUsers = new Set<string>();
			for (const [clanId, rooms] of Object.entries(state.listVoiceMemberByClan)) {
				if (!rooms[channelId]) continue;
				state.presenceRevisionByClan[clanId] = (state.presenceRevisionByClan[clanId] ?? 0) + 1;
				for (const entity of Object.values(rooms[channelId].entities)) {
					if (entity?.user_id) affectedUsers.add(entity.user_id);
				}
				delete rooms[channelId];
			}
			for (const key in state.listInVoiceStatus) {
				if (state.listInVoiceStatus[key].channelId === channelId) {
					affectedUsers.add(key);
				}
			}
			affectedUsers.forEach((userId) => recomputeUserInVoiceStatus(state, userId));
		},
		updateShareStatus: (state, action: PayloadAction<ScreenShareEvent>) => {
			const event = action.payload;
			const room = state.listVoiceMemberByClan[event.clan_id]?.[event.voice_channel_id];
			let updatedRoom = false;
			if (room) {
				for (const entity of Object.values(room.entities)) {
					if (entity?.user_id === event.user_id) {
						entity.sharing_screen = Boolean(event.is_sharing);
						updatedRoom = true;
					}
				}
			}
			if (updatedRoom) {
				recomputeUserInVoiceStatus(state, event.user_id);
			} else if (state.listInVoiceStatus[event.user_id]) {
				state.listInVoiceStatus[event.user_id] = {
					...state.listInVoiceStatus[event.user_id],
					status: event.is_sharing ? EInvoice.SHARING_SCREEN : EInvoice.INVOICE
				};
			}
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchVoiceChannelMembers.pending, (state: VoiceState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchVoiceChannelMembers.fulfilled, (state: VoiceState, action: PayloadAction<FetchVoiceChannelMembersResponse>) => {
				const { users, clanId, fromCache, presenceRevision } = action.payload;
				state.loadingStatus = 'loaded';

				if (presenceRevision !== undefined && presenceRevision !== (state.presenceRevisionByClan[clanId] ?? 0)) return;
				if (isRealClanId(clanId)) {
					state.voiceMembersLoadedByClan[clanId] = true;
				}
				if (fromCache) return;

				const previousRooms = state.listVoiceMemberByClan[clanId] ?? {};
				if (!state.listInVoiceStatus) {
					state.listInVoiceStatus = {};
				}
				const clearedUsers = new Set<string>();
				for (const [userId, status] of Object.entries(state.listInVoiceStatus)) {
					if (status.clanId === clanId) {
						delete state.listInVoiceStatus[userId];
						clearedUsers.add(userId);
					}
				}

				const nextRooms: Record<string, EntityState<VoiceUserData, string>> = {};
				users.forEach((list) => {
					const listUser = list.user_ids;
					const channelId = list.channel_id;
					const listShare = new Set(list.share_screen_ids);

					if (!listUser || !channelId) return;

					const previousRoom = previousRooms[channelId];
					const listIdInVoice: VoiceUserData[] = [];
					const seen = new Set<string>();
					listUser.forEach((id, index) => {
						if (id.length !== LENGHT_USER_ID) return;
						const normalizedDevice = normalizeVoiceDeviceType(list.device_types?.[index]);
						const sessionId = getVoiceSessionId(id, normalizedDevice);
						if (seen.has(sessionId)) return;
						seen.add(sessionId);
						const serverName = list.names?.[index]?.trim() || '';
						const serverAvatar = list.avatars?.[index]?.trim() || '';
						const peerId = list.peer_ids?.[index];
						const prevSession = previousRoom?.entities[sessionId];
						const prevAny = Object.values(previousRoom?.entities ?? {}).find((member) => member?.user_id === id);
						const isSharing = Boolean(list.share_screen_ids?.length && listShare.has(id));
						const entry: VoiceUserData = {
							id: sessionId,
							user_id: id,
							user_avatar: serverAvatar || prevSession?.user_avatar || prevAny?.user_avatar || '',
							user_name: serverName || prevSession?.user_name || prevAny?.user_name || '',
							device_type: normalizedDevice,
							sharing_screen: isSharing
						};
						if (peerId !== undefined) {
							entry.peer_id = peerId;
						}
						listIdInVoice.push(entry);
						if (!state.listInVoiceStatus[id] || isSharing) {
							state.listInVoiceStatus[id] = {
								clanId,
								channelId,
								status: isSharing ? EInvoice.SHARING_SCREEN : EInvoice.INVOICE
							};
						}
					});
					if (listIdInVoice.length > 0) {
						nextRooms[channelId] = UsersInVoiceAdapter.setAll(UsersInVoiceAdapter.getInitialState(), listIdInVoice);
					}
				});

				state.listVoiceMemberByClan[clanId] = nextRooms;
				clearedUsers.forEach((userId) => {
					if (!state.listInVoiceStatus[userId]) {
						recomputeUserInVoiceStatus(state, userId);
					}
				});
				state.cache = createCacheMetadata();
			})
			.addCase(fetchVoiceChannelMembers.rejected, (state: VoiceState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(generateMeetTokenExternal.pending, (state: VoiceState, action) => {
				if (action.meta.arg.silent) return;
				state.activeExternalJoinRequestId = action.meta.requestId;
				state.joinCallExtStatus = 'loading';
			})
			.addCase(generateMeetTokenExternal.fulfilled, (state: VoiceState, action) => {
				if (action.meta.arg.silent || state.activeExternalJoinRequestId !== action.meta.requestId) {
					return;
				}
				state.activeExternalJoinRequestId = undefined;
				const rawAccessToken = action.payload.guest_access_token?.trim();
				state.guestAccessToken = rawAccessToken && rawAccessToken !== '0' ? rawAccessToken : undefined;
				const rawGuestId = action.payload.guest_user_id?.trim();
				state.guestUserId = rawGuestId && rawGuestId !== '0' ? rawGuestId : undefined;
				const normalizedUrl = normalizeSfuWsUrl(action.payload.url);
				if (normalizedUrl) {
					state.externalSfuUrl = normalizedUrl;
				}
				if (!action.payload.token) {
					state.joinCallExtStatus = null;
					return;
				}
				state.externalToken = action.payload.token;
				state.joinCallExtStatus = 0;
			})
			.addCase(generateMeetTokenExternal.rejected, (state: VoiceState, action) => {
				if (action.meta.arg.silent || state.activeExternalJoinRequestId !== action.meta.requestId) {
					return;
				}
				state.activeExternalJoinRequestId = undefined;
				const rejection = action.payload as MeetJoinRejection | undefined;
				if (rejection?.meetingFull) {
					state.joinCallExtStatus = null;
					return;
				}
				state.joinCallExtStatus = rejection?.status || 2;
				state.error = action.error.message;
			})
			.addCase(getMeetJoinStatus.fulfilled, (state: VoiceState, action) => {
				if (state.externalToken) {
					return;
				}
				const normalizedUrl = normalizeSfuWsUrl(action.payload?.url);
				if (normalizedUrl) {
					state.externalSfuUrl = normalizedUrl;
				}
			});
		builder
			.addCase(openBreakoutRooms.pending, (state: VoiceState) => {
				state.breakoutPending = true;
			})
			.addCase(openBreakoutRooms.fulfilled, (state: VoiceState, action: PayloadAction<OpenBreakoutRoomsResult>) => {
				state.breakoutPending = false;
				if (action.payload.outcome !== 'opened') {
					return;
				}
				const { hosted } = action.payload;
				if (state.hostedBreakoutsOwnerId !== hosted.ownerUserId) {
					const existing = loadHostedBreakouts(hosted.ownerUserId);
					existing[hosted.parentChannelId] = hosted;
					saveHostedBreakouts(hosted.ownerUserId, existing);
					return;
				}
				state.hostedBreakouts[hosted.parentChannelId] = hosted;
				saveHostedBreakouts(state.hostedBreakoutsOwnerId, state.hostedBreakouts);
			})
			.addCase(openBreakoutRooms.rejected, (state: VoiceState) => {
				state.breakoutPending = false;
			});
		builder
			.addCase(closeBreakoutRooms.pending, (state: VoiceState) => {
				state.breakoutPending = true;
			})
			.addCase(closeBreakoutRooms.fulfilled, (state: VoiceState, action: PayloadAction<CloseBreakoutRoomsResult>) => {
				state.breakoutPending = false;
				const { parentChannelId, breakoutId, outcome } = action.payload;
				if (outcome !== 'closed') {
					return;
				}
				const current = state.hostedBreakouts[parentChannelId];
				if (current && current.breakoutId === breakoutId) {
					delete state.hostedBreakouts[parentChannelId];
					if (state.hostedBreakoutsOwnerId) {
						saveHostedBreakouts(state.hostedBreakoutsOwnerId, state.hostedBreakouts);
					}
				}
				state.closingBreakoutIds = state.closingBreakoutIds.filter((id) => id !== breakoutId);
			})
			.addCase(closeBreakoutRooms.rejected, (state: VoiceState) => {
				state.breakoutPending = false;
			});
		builder
			.addCase(autoCloseHostedBreakout.pending, (state: VoiceState, action) => {
				const { breakoutId } = action.meta.arg;
				if (!state.closingBreakoutIds.includes(breakoutId)) {
					state.closingBreakoutIds.push(breakoutId);
				}
			})
			.addCase(autoCloseHostedBreakout.fulfilled, (state: VoiceState, action: PayloadAction<AutoCloseHostedBreakoutResult>) => {
				const { parentChannelId, breakoutId, outcome, permanent } = action.payload;
				state.closingBreakoutIds = state.closingBreakoutIds.filter((id) => id !== breakoutId);
				const current = state.hostedBreakouts[parentChannelId];
				if (!current || current.breakoutId !== breakoutId || outcome === 'stillOccupied') {
					return;
				}
				if (outcome === 'failed') {
					state.hostedBreakouts[parentChannelId] = noteHostedBreakoutAutoCloseFailure(
						current,
						Boolean(permanent),
						Math.floor(Date.now() / 1000)
					);
					return;
				}
				delete state.hostedBreakouts[parentChannelId];
				if (state.hostedBreakoutsOwnerId) {
					saveHostedBreakouts(state.hostedBreakoutsOwnerId, state.hostedBreakouts);
				}
			})
			.addCase(autoCloseHostedBreakout.rejected, (state: VoiceState, action) => {
				state.closingBreakoutIds = state.closingBreakoutIds.filter((id) => id !== action.meta.arg.breakoutId);
			});
		builder
			.addCase(reviewVoiceJoin.fulfilled, (state: VoiceState, action) => {
				const { channelId, userId } = action.payload;
				if (state.waitingUsersByChannel[channelId]) {
					const remaining = state.waitingUsersByChannel[channelId].filter((u) => String(u.user_id) !== String(userId));
					if (remaining.length === 0) {
						delete state.waitingUsersByChannel[channelId];
					} else {
						state.waitingUsersByChannel[channelId] = remaining;
					}
				}
			})
			.addCase(reviewVoiceJoin.rejected, (state: VoiceState, action) => {
				if (!isVoiceJoinNotFoundError(action.payload)) return;
				const { channelId, userId } = action.meta.arg;
				if (state.waitingUsersByChannel[channelId]) {
					const remaining = state.waitingUsersByChannel[channelId].filter((u) => String(u.user_id) !== String(userId));
					if (remaining.length === 0) {
						delete state.waitingUsersByChannel[channelId];
					} else {
						state.waitingUsersByChannel[channelId] = remaining;
					}
				}
			});
	}
});

export const voiceReducer = voiceSlice.reducer;

export const voiceActions = {
	...voiceSlice.actions,
	fetchVoiceChannelMembers,
	sendRecordingState,
	kickVoiceMember,
	muteVoiceMember,
	giveFlowers,
	openBreakoutRooms,
	closeBreakoutRooms,
	autoCloseHostedBreakout,
	acceptBreakoutInvite,
	returnToMainRoom,
	reviewVoiceJoin,
	fetchVoiceJoinWaiting
};

export const getVoiceState = (rootState: { [VOICE_FEATURE_KEY]: VoiceState }): VoiceState => rootState[VOICE_FEATURE_KEY];

const { selectAll, selectIds } = UsersInVoiceAdapter.getSelectors();

export const selectStatusInVoice = createSelector(
	[getVoiceState, (state, userId: string) => userId],
	(state, userId) => state.listInVoiceStatus[userId]
);

export const selectAlreadyInVoice = createSelector(
	[getVoiceState, (state, userId: string) => userId, (_, __, channelId: string) => channelId],
	(state, userId, channelId) => state.listInVoiceStatus[userId].channelId === channelId
);

export const selectVoiceJoined = createSelector(getVoiceState, (state) => state.isJoined);
export const selectGroupCallJoined = createSelector(getVoiceState, (state) => state.isGroupCallJoined);

export const selectTokenJoinVoice = createSelector(getVoiceState, (state) => state.token);

export const selectSfuUrlJoinVoice = createSelector(getVoiceState, (state) => state.sfuUrl);

export const selectVoiceInfo = createSelector(getVoiceState, (state) => state.voiceInfo);

export const selectShowMicrophone = createSelector(getVoiceState, (state) => state.showMicrophone);

export const selectShowCamera = createSelector(getVoiceState, (state) => state.showCamera);

export const selectShowScreen = createSelector(getVoiceState, (state) => state.showScreen);

export const selectNoiseSuppressionEnabled = createSelector(getVoiceState, (state) => state.noiseSuppressionEnabled);
export const selectNoiseSuppressionReady = createSelector(getVoiceState, (state) => state.noiseSuppressionReady);

export const selectVoiceFullScreen = createSelector(getVoiceState, (state) => state.fullScreen);

const selectChannelId = (_: RootState, channelId: string) => channelId;

export const selectVoiceChannelMembersByChannelId = createSelector(
	[getVoiceState, selectChannelId, (_, __, clanId: string) => clanId],
	(state, channelId, clanId) => {
		if (!isRealClanId(clanId)) return [];
		const listByClan = state.listVoiceMemberByClan[clanId];

		if (listByClan && listByClan[channelId]) {
			return selectAll(listByClan[channelId]);
		}
		return [];
	}
);

export const selectNumberMemberVoiceChannel = createSelector([selectVoiceChannelMembersByChannelId], (members) => {
	const distinctUserIds = new Set<string>();
	for (const member of members) {
		if (member.user_id) {
			distinctUserIds.add(member.user_id);
		}
	}
	return distinctUserIds.size;
});

export const selectVoiceContextMenu = createSelector(getVoiceState, (state) => state.contextMenu);

export const selectVoiceRecording = createSelector(getVoiceState, (state) => state.recording);

export const selectRecordingUserIds = createSelector(getVoiceState, (state) => state.recordingUserIds);

export const selectIsVoiceRecording = createSelector(
	getVoiceState,
	(state) => state.recording.status === 'recording' || state.recording.status === 'starting'
);
export const selectJoinCallExtStatus = createSelector(getVoiceState, (state) => state.joinCallExtStatus);
export const selectExternalToken = createSelector(getVoiceState, (state) => state.externalToken);
export const selectExternalSfuUrl = createSelector(getVoiceState, (state) => state.externalSfuUrl);
export const selectIsPiPMode = createSelector(getVoiceState, (state) => state.isPiPMode);
export const selectVoiceOpenPopOut = createSelector(getVoiceState, (state) => state.openPopOut);
export const selectGuestAccessToken = createSelector(getVoiceState, (state) => state.guestAccessToken);
export const selectGuestUserId = createSelector(getVoiceState, (state) => state.guestUserId);
export const selectOpenExternalChatBox = createSelector(getVoiceState, (state) => state.openChatBox);
export const selectExternalChatUnread = createSelector(getVoiceState, (state) => state.externalChatUnread);
export const selectBreakoutRoom = createSelector(getVoiceState, (state) => state.breakoutRoom);
export const selectBreakoutInvite = createSelector(getVoiceState, (state) => state.breakoutInvite);
export const selectBreakoutParents = createSelector(getVoiceState, (state) => state.breakoutParents);
export const selectHostedBreakouts = createSelector(getVoiceState, (state) => state.hostedBreakouts);
export const selectHasHostedBreakouts = createSelector(selectHostedBreakouts, (hostedBreakouts) => Object.keys(hostedBreakouts).length > 0);
export const selectHostedBreakoutsOwnerId = createSelector(getVoiceState, (state) => state.hostedBreakoutsOwnerId);
export const selectBreakoutPending = createSelector(getVoiceState, (state) => state.breakoutPending);
export const selectClosingBreakoutIds = createSelector(getVoiceState, (state) => state.closingBreakoutIds);
export const selectVoiceMembersLoadedByClan = createSelector(getVoiceState, (state) => state.voiceMembersLoadedByClan);
export const selectListVoiceMemberByClan = createSelector(getVoiceState, (state) => state.listVoiceMemberByClan);
export const selectHostedBreakoutByChannelId = createSelector(
	[selectHostedBreakouts, (_: RootState, channelId: string) => channelId],
	(hostedBreakouts, channelId) => (channelId ? (hostedBreakouts[channelId] ?? null) : null)
);

const EMPTY_VOICE_WAITING_USERS: VoiceWaitingUser[] = [];
export const selectVoiceJoinWaiting = createSelector(getVoiceState, (state) => state.voiceJoinWaiting);
export const selectVoiceJoinRejected = createSelector(getVoiceState, (state) => state.voiceJoinRejected);
export const selectVoiceWaitingUsersByChannelId = createSelector(
	[getVoiceState, (_: RootState, channelId: string) => channelId],
	(state, channelId) => (channelId ? (state.waitingUsersByChannel[channelId] ?? EMPTY_VOICE_WAITING_USERS) : EMPTY_VOICE_WAITING_USERS)
);
