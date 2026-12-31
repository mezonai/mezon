import { accountActions, getStore, selectSession } from '@mezon/store';
import { socketState } from '@mezon/transport';
import type { CustomLoaderFunction } from './appLoader';

export interface IAuthLoaderData {
	isLogin: boolean;
	redirect?: string;
}

export const externalLoader: CustomLoaderFunction = async ({ dispatch }) => {
	const session = selectSession(getStore().getState());
	const hasSession = Boolean(session?.session_id?.trim() || session?.token?.trim());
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
