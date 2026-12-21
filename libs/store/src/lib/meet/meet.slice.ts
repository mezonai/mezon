import { captureSentryError } from '@mezon/logger';
import { meetingShareUrl } from '@mezon/utils';
import { createAsyncThunk } from '@reduxjs/toolkit';
import type { ApiGenerateMeetTokenRequest } from 'mezon-js';
import type { MezonValueContext } from '../helpers';
import { ensureSession, ensureSocket, getMezonCtx } from '../helpers';

type generateMeetTokenPayload = {
	channelId: string;
	roomName: string;
	metadata?: string;
	avoidingSfuUrl?: string;
};

type GenerateMeetTokenBody = ApiGenerateMeetTokenRequest & { current_endpoint_id?: number };

const SFU_CLUSTER_HOST_PATTERN = /^(?:test-)?sfu(\d*)(?:-test)?\.(?:mezon|nccsoft)\.vn$/;
const MAX_SFU_CLUSTER_NUMBER = 0x7fffffff;

const sfuClusterIndex = (sfuUrl: string): number | undefined => {
	const value = sfuUrl.trim();
	let host: string;
	try {
		host = new URL(value.includes('://') ? value : `wss://${value}`).hostname.toLowerCase();
	} catch {
		return undefined;
	}
	const match = SFU_CLUSTER_HOST_PATTERN.exec(host);
	if (!match) return undefined;
	if (!match[1]) return 0;
	const sfuNumber = Number(match[1]);
	return sfuNumber >= 1 && sfuNumber <= MAX_SFU_CLUSTER_NUMBER ? sfuNumber - 1 : undefined;
};

const generateMeetTokenCached = async (mezon: MezonValueContext, channelId: string, roomName: string, metadata?: string, avoidingSfuUrl?: string) => {
	const body: GenerateMeetTokenBody = {
		channel_id: channelId,
		room_name: roomName,
		metadata
	};
	const currentEndpointId = avoidingSfuUrl ? sfuClusterIndex(avoidingSfuUrl) : undefined;
	if (currentEndpointId !== undefined) body.current_endpoint_id = currentEndpointId;
	return await mezon.client.generateMeetToken(mezon.session, body);
};

const normalizeSfuWsUrl = (raw?: string): string => {
	const value = raw?.trim() ?? '';
	if (!value) return '';
	try {
		const url = new URL(value.includes('://') ? value : `wss://${value}`);
		if (url.protocol === 'https:') url.protocol = 'wss:';
		if (url.protocol === 'http:') url.protocol = 'ws:';
		if ((url.protocol !== 'wss:' && url.protocol !== 'ws:') || !url.hostname) return '';
		if (url.pathname === '' || url.pathname === '/') url.pathname = '/ws';
		return url.toString();
	} catch {
		return '';
	}
};

export const generateMeetToken = createAsyncThunk(
	'meet/generateMeetToken',
	async ({ channelId, roomName, metadata, avoidingSfuUrl }: generateMeetTokenPayload, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await generateMeetTokenCached(mezon, channelId, roomName || '0', metadata, avoidingSfuUrl);
			return { token: response?.token ?? '', url: normalizeSfuWsUrl(response?.url) };
		} catch (error) {
			captureSentryError(error, 'meet/generateMeetToken');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const createExternalMezonMeet = createAsyncThunk('meet/createExternalMezonMeet', async (_, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		const response = await mezon.client.createExternalMezonMeet(mezon.session);
		if (!response) {
			return;
		}
		return meetingShareUrl(response, process.env.NX_CHAT_APP_REDIRECT_URI);
	} catch (error) {
		captureSentryError(error, 'meet/createExternalMezonMeet');
		return thunkAPI.rejectWithValue(error);
	}
});

export const handleAddAgentToVoice = createAsyncThunk(
	'meet/handleAddAgentToVoice',
	async ({ channel_id, room_name }: { channel_id: string; room_name: string }, thunkAPI) => {
		try {
			const mezon = await ensureSocket(getMezonCtx(thunkAPI));
			const response = await mezon.client.addAgentToChannel(mezon.session, room_name, channel_id);
			return response;
		} catch (error) {
			captureSentryError(error, 'meet/handleAddAgentToVoice');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const handleKickAgentFromVoice = createAsyncThunk(
	'meet/handleKickAgentFromVoice',
	async ({ channel_id, room_name }: { channel_id: string; room_name: string }, thunkAPI) => {
		try {
			const mezon = await ensureSocket(getMezonCtx(thunkAPI));
			const response = await mezon.client.disconnectAgent(mezon.session, room_name, channel_id);
			return response;
		} catch (error) {
			captureSentryError(error, 'meet/handleKickAgentFromVoice');
			return thunkAPI.rejectWithValue(error);
		}
	}
);
