import { selectIsProUser, selectShowsProBadge, selectUserDecorationFrame, useAppSelector } from '@mezon/store';
import type { AvatarFrameId } from '@mezon/utils';
import { NX_CHAT_APP_ANNONYMOUS_USER_ID, SYSTEM_SENDER_ID, userFrameId } from '@mezon/utils';
import { useMemo } from 'react';

export type UserDecorOptions = {
	anonymous?: boolean;
};

export type UserDecor = {
	isPro: boolean;
	frameId?: AvatarFrameId;
};

export const resolveEffectiveUserId = (userId?: string, opts?: UserDecorOptions): string | undefined => {
	const isSkipped =
		!userId ||
		userId === SYSTEM_SENDER_ID ||
		Boolean(opts?.anonymous) ||
		userId === NX_CHAT_APP_ANNONYMOUS_USER_ID ||
		(Boolean(process.env.NX_VOICE_AGENT_ID) && userId === process.env.NX_VOICE_AGENT_ID);
	return isSkipped ? undefined : userId;
};

export const useIsProUser = (userId?: string, opts?: UserDecorOptions): boolean => {
	const effectiveUserId = resolveEffectiveUserId(userId, opts);
	return useAppSelector((state) => (effectiveUserId ? selectIsProUser(state, effectiveUserId) : false));
};

export const useShowsProBadge = (userId?: string, opts?: UserDecorOptions): boolean => {
	const effectiveUserId = resolveEffectiveUserId(userId, opts);
	return useAppSelector((state) => (effectiveUserId ? selectShowsProBadge(state, effectiveUserId) : false));
};

export const useUserDecor = (userId?: string, opts?: UserDecorOptions): UserDecor => {
	const effectiveUserId = resolveEffectiveUserId(userId, opts);
	const isPro = useIsProUser(userId, opts);
	const frame = useAppSelector((state) => (effectiveUserId && isPro ? selectUserDecorationFrame(state, effectiveUserId) : undefined));

	return useMemo(
		() => (!isPro ? { isPro: false, frameId: undefined } : { isPro: true, frameId: userFrameId(true, frame, effectiveUserId) }),
		[isPro, frame, effectiveUserId]
	);
};
