import { accountActions } from '@mezon/store';
import { readStoredSession, socketState } from '@mezon/transport';
import type { CustomLoaderFunction } from './appLoader';

export interface IAuthLoaderData {
	isLogin: boolean;
	redirect?: string;
}

export const externalLoader: CustomLoaderFunction = async ({ dispatch }) => {
	const storedSession = readStoredSession();
	const hasSession = Boolean(storedSession?.session_id?.trim() || storedSession?.token?.trim());
	if (!hasSession || !socketState.isConnected) {
		return true;
	}
	try {
		await dispatch(accountActions.getUserProfile());
		return true;
	} catch (error) {
		console.error('refreshSession error:', error);
		return true;
	}
};
