import type { ThreadError } from '../types';

export const TIME_COMBINE_SECOND = 10 * 60; // 10 minutes in seconds
export const TIME_COMBINE_1_HOUR = 60 * 60;
export const TIME_OFFSET = 3;
export const LIMIT_MESSAGE = 50;
export const LIMIT_CLAN_ITEM = 50;
export const SIZE_PAGE_SEARCH = 25;
export const LIMIT_SIZE_UPLOAD_IMG = 1048576;
export const MAX_FILE_NAME_EMOJI = 62;
export const MAX_FILE_ATTACHMENTS = 50; // 50 items
export const LENGHT_USER_ID = 19;
export const DEBOUNCE_TYPING_TIME = 700;
export const TIME_OF_SHOWING_FIRST_POPUP = 1000 * 60 * 5;
export const KEY_KEYBOARD = { BACKSPACE: 8, TAB: 9, ENTER: 13, ESC: 27, UP: 38, DOWN: 40, RIGHT: 39, LEFT: 27 };
export const GROUP_CHAT_MAXIMUM_MEMBERS = 20;
export const EVERYONE_ROLE_TITLE = 'Everyone';
export const TITLE_MENTION_HERE = '@here';
export const RECENT_EMOJI_CATEGORY = 'Recent';
export const DONE_ONBOARDING_STATUS = 3;
export const FOR_15_MINUTES_SEC = 15 * 60;
export const FOR_10_MINUTES_SEC = 10 * 60;
export const FORWARD_MESSAGE_TIME = 10 * 60;
export const FOR_1_HOUR_SEC = 60 * 60;
export const FOR_3_HOURS_SEC = 3 * 60 * 60;
export const FOR_8_HOURS_SEC = 8 * 60 * 60;
export const FOR_24_HOURS_SEC = 24 * 60 * 60;
export const ONE_MILISECONDS = 1000;
export const MAX_LENGTH_MESSAGE_BUZZ = 160;
export const ONE_MINUTE_MS = 60000;
export const GUEST_NAME = 'guest';
export const FOR_SALE_CATE = 'forsale';

export const NX_CHAT_APP_ANNONYMOUS_USER_ID = process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID || 'anonymous';

export const INVITE_URL_REGEX = `${process.env.NX_DOMAIN_URL}/invite/`;

export const PREDEFINED_EMOJI_CATEGORIES = [
	'Recent',
	'Frequently',
	'People',
	'Nature',
	'Food',
	'Activities',
	'Travel',
	'Objects',
	'Symbols',
	'Flags'
];

export const DEFAULT_ID = '0';
export const LIMIT = 50;

export const threadError: ThreadError = {
	name: 'channelTopbar:createThread.validation.threadNameRequired',
	message: 'channelTopbar:createThread.validation.starterMessageRequired'
};

export const titleMission = ['Send a message in', 'Visit a channel', 'Do anything you want'];

export const MIN_THRESHOLD_CHARS = 3700;
export const PREFIX_MESSAGE_LENGTH = 8;
export const MAX_FORWARD_ADDITIONAL_MESSAGE_LENGTH = 2000;

export const SHARE_CONTACT_KEY = 'share_contact';

export type ITypeConvert = {
	type: string;
	typeConvert: string;
};

export const typeConverts: ITypeConvert[] = [
	{ type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', typeConvert: 'application/msword' },
	{ type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', typeConvert: 'application/vnd.ms-powerpoint' },
	{ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', typeConvert: 'application/vnd.ms-excel' }
];

export const fileTypeVideo = ['video/mp4', 'video/webm', 'video/mpeg', 'video/x-msvideo'];

export const fileTypeImage = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/jpg', 'sticker'];

export const isImageFileType = (filetype?: string): boolean => {
	if (!filetype) return false;
	return fileTypeImage.includes(filetype) || filetype.startsWith('image/') || filetype === 'sticker';
};

export const isVideoFileType = (filetype?: string): boolean => {
	if (!filetype) return false;
	return fileTypeVideo.includes(filetype) || filetype.startsWith('video/');
};

export const isFileAttachment = (filetype?: string): boolean => {
	if (!filetype) return true;
	return !isImageFileType(filetype) && !isVideoFileType(filetype);
};

export const failAttachment = {
	filename: 'failAttachment',
	url: '',
	filetype: 'unknown',
	size: 0,
	width: 0,
	height: 0
};

export enum EPermissionId {
	MANAGE_CHANNEL = '1767478132161384448',
	DELETE_MESSAGE = '1767478279956074496',
	VIEW_CHANNEL = '1767478040251600896',
	ADMINISTRATOR = '1767362573037998080',
	MANAGE_THREAD = '1767478279951880192',
	SEND_MESSAGE = '1767478132157190144',
	MANAGE_CLAN = '1767478279951880193'
}

export const ID_MENTION_HERE = '1775731111020111321';

export const EMOJI_GIVE_COFFEE = {
	emoji: ':coffee:',
	emoji_id: '7280417126303261185'
};
export const SYSTEM_NAME = 'System';
export const SYSTEM_SENDER_ID = '0';
export const HEIGHT_PANEL_PROFILE = 600;
export const WIDTH_PANEL_PROFILE = 300;
export const HEIGHT_PANEL_PROFILE_DM = 420;
export const HEIGHT_PANEL_PROFILE_DM_PEER = 314;
export const ACTIVITY_PANEL_HEIGHT = 73;
export const WIDTH_CLAN_SIDE_BAR = 72;
export const WIDTH_CHANNEL_LIST_BOX = 272;

export const DEFAULT_ROLE_COLOR = '#99aab5';
export const DEFAULT_ROLE_DISPLAY_COLOR = 'var(--color-theme-role-default)';
export const getRoleDisplayColor = (color?: string | null) => (!color || color === DEFAULT_ROLE_COLOR ? DEFAULT_ROLE_DISPLAY_COLOR : color);
export const DEFAULT_MESSAGE_CREATOR_NAME_DISPLAY_COLOR = 'var(--color-theme-name-default)';

export const CHANNEL_INPUT_ID = 'editorReactMentionChannel';
export const GENERAL_INPUT_ID = 'editorReactMention';
export const AMOUNT_TOKEN = {
	TEN_TOKENS: 10,
	TEN_THOUSAND_TOKENS: 10000
};

export const TOKEN_TO_AMOUNT = {
	ONE_THOUNSAND: 1000
};

export const ADD_ROLE_CHANNEL_STATUS = 'Add Role Channel';

export const MEZON_MENTIONS_COPY_KEY = 'text/mezon-mentions';
export enum UploadLimitReason {
	SIZE = 'size',
	COUNT = 'count'
}

// SIZE MEMORY
export const MAX_FILE_SIZE_1MB = 1 * 1024 * 1024; // 1MB
export const MAX_FILE_SIZE_8MB = MAX_FILE_SIZE_1MB * 8; // 8MB
export const MAX_FILE_SIZE_10MB = 10 * MAX_FILE_SIZE_1MB; // 10MB
export const MAX_FILE_SIZE_256KB = MAX_FILE_SIZE_1MB / 4; // 256KB
export const MAX_FILE_SIZE_512KB = MAX_FILE_SIZE_1MB / 2; // 512KB
export const MAX_FILE_SIZE = 1024 * MAX_FILE_SIZE_1MB; // 1024MB
export const IMAGE_MAX_FILE_SIZE = 50 * MAX_FILE_SIZE_1MB; // 50MB

export enum MiniAppEventType {
	PONG = 'PONG',
	PING = 'PING',
	SEND_TOKEN = 'SEND_TOKEN',
	GET_CLAN_ROLES = 'GET_CLAN_ROLES',
	SEND_BOT_ID = 'SEND_BOT_ID',
	GET_CLAN_USERS = 'GET_CLAN_USERS',
	JOIN_ROOM = 'JOIN_ROOM',
	LEAVE_ROOM = 'LEAVE_ROOM',
	CREATE_VOICE_ROOM = 'CREATE_VOICE_ROOM',
	CURRENT_USER_INFO = 'CURRENT_USER_INFO',
	CLAN_ROLES_RESPONSE = 'CLAN_ROLES_RESPONSE',
	USER_HASH_INFO = 'USER_HASH_INFO',
	CLAN_USERS_RESPONSE = 'CLAN_USERS_RESPONSE',
	SEND_TOKEN_RESPONSE_SUCCESS = 'SEND_TOKEN_RESPONSE_SUCCESS',
	SEND_TOKEN_RESPONSE_FAILED = 'SEND_TOKEN_RESPONSE_FAILED',
	GET_CHANNELS = 'GET_CHANNELS',
	CHANNELS_RESPONSE = 'CHANNELS_RESPONSE',
	GET_CLAN = 'GET_CLAN',
	CLAN_RESPONSE = 'CLAN_RESPONSE',
	GET_CHANNEL = 'GET_CHANNEL',
	CHANNEL_RESPONSE = 'CHANNEL_RESPONSE',
	CHECK_MICROPHONE_STATUS = 'CHECK_MICROPHONE_STATUS',
	MICROPHONE_STATUS = 'MICROPHONE_STATUS',
	TOGGLE_MICROPHONE = 'TOGGLE_MICROPHONE'
}

export const CREATING_THREAD = 'CREATING_THREAD';
export const CREATING_TOPIC = 'CREATING_TOPIC';

export const COLLAPSED_SIZE = { width: 430, height: 48 };

export const INIT_SIZE = { width: 430, height: 630 };

export const MIN_POSITION = { x: 0, y: 0 };
export const DEFAULT_POSITION = { x: 100, y: 100 };

export const ASPECT_RATIO = 4 / 3;

export enum EMuteState {
	UN_MUTE = 0,
	MUTED_INFINITY = -1
}

export const STICKER_WAVE = {
	NAME: 'hello',
	LIST_STICKER: [
		'https://cdn.komu.vn/stickers/hellomezon.gif',
		'https://cdn.komu.vn/stickers/music_boy.gif',
		'https://cdn.komu.vn/stickers/music_girl.gif',
		'https://cdn.komu.vn/stickers/d1.gif',
		'https://cdn.komu.vn/stickers/d2.gif',
		'https://cdn.komu.vn/stickers/d3.gif',
		'https://cdn.komu.vn/stickers/d4.gif',
		'https://cdn.komu.vn/stickers/d5.gif',
		'https://cdn.komu.vn/stickers/whatsapp.gif',
		'https://cdn.komu.vn/stickers/zalo.gif',
		'https://cdn.komu.vn/stickers/mezon.gif',
		'https://cdn.komu.vn/stickers/telegram.gif',
		'https://cdn.komu.vn/stickers/mezon.gif',
		'https://cdn.komu.vn/stickers/slack.gif',
		'https://cdn.komu.vn/stickers/mezon.gif',
		'https://cdn.komu.vn/stickers/discord.gif',
		'https://cdn.komu.vn/stickers/mezon.gif',
		'https://cdn.komu.vn/landing-page-mezon/2021919345600368640.gif'
	]
};

// Message references and default avatars are persisted, so use a stable public URL.
export const MEZON_AVATAR_URL = 'https://mezon.ai/chat/assets/brand/app-icon.png?v=20261112';
export const WAVE_SENDER_NAME = 'Mezon';

export const CURRENCY = {
	CODE: 'vi-VN',
	SYMBOL: 'đồng'
};

export const EMOJI_ITEM_TYPE = 0;
export const STICKER_ITEM_TYPE = 1;
export const USER_PRO_PLAN_ITEM_TYPE = 2;
export const CLAN_PRO_PLAN_ITEM_TYPE = 3;

export const ITEM_TYPE = {
	EMOJI: EMOJI_ITEM_TYPE,
	STICKER: STICKER_ITEM_TYPE
};

export const MAX_CLAN_ITEM_SLOTS = 250;

export enum E_ERROR_CHANNEL {
	OK = 0,
	CANCELED = 1,
	UNKNOWN = 2,
	INVALID_ARGUMENT = 3,
	DEADLINE_EXCEEDED = 4,
	NOT_FOUND = 5,
	ALREADY_EXISTS = 6,
	PERMISSION_DENIED = 7,
	RESOURCE_EXHAUSTED = 8,
	FAILED_PRECONDITION = 9,
	ABORTED = 10,
	OUT_OF_RANGE = 11,
	UNIMPLEMENTED = 12,
	INTERNAL = 13,
	UNAVAILABLE = 14,
	DATA_LOSS = 15,
	UNAUTHENTICATED = 16
}
