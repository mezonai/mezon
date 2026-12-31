import type { ApiSession, Client } from 'mezon-js';
import React, { useCallback } from 'react';
import { fetchSessionLogout, isJwtExpired } from '../healthyEndpoint';
import type { CreateMezonClientOptions } from '../mezon';
import { createClient as createMezonClient } from '../mezon';
import { clearServerIssuedToken, isServerIssuedTokenFresh } from '../sessionRecovery';
import { allowedApiUrl, resolveSessionApiCredential } from './MezonContext';

const ADMIN_REVOKE_TOKEN_TRUST_MS = 5 * 60 * 1000;

export type MezonAdminContextValue = {
	client: Client;
	revokeSession?: (session: ApiSession, deviceId?: string, platform?: string) => Promise<void>;
};

const MezonAdminContext = React.createContext<MezonAdminContextValue>({} as MezonAdminContextValue);
type MezonContextProviderProps = {
	children: React.ReactNode;
	mezon: CreateMezonClientOptions;
};
const MezonAdminContextProvider: React.FC<MezonContextProviderProps> = ({ children, mezon }) => {
	const client = React.useMemo(
		() => createMezonClient({ host: mezon.host, port: mezon.port, key: mezon.key, ssl: mezon.ssl }),
		[mezon.host, mezon.port, mezon.key, mezon.ssl]
	);

	const revokeSession = useCallback(async (session: ApiSession, deviceId?: string, platform?: string): Promise<void> => {
		const token = session.token?.trim() || '';
		const isFresh = Boolean(token && (isServerIssuedTokenFresh(token, ADMIN_REVOKE_TOKEN_TRUST_MS) || !isJwtExpired(token)));
		const accessToken = isFresh ? token : '';
		const refreshToken = session.refresh_token?.trim() || '';
		const credential = resolveSessionApiCredential(session) || accessToken;
		clearServerIssuedToken();
		if (!accessToken && !refreshToken) {
			return;
		}
		const apiUrl = allowedApiUrl(session);
		if (!apiUrl || !credential) {
			return;
		}
		await fetchSessionLogout(apiUrl, credential, {
			token: accessToken,
			refresh_token: refreshToken,
			device_id: deviceId,
			platform
		});
	}, []);

	const value = React.useMemo<MezonAdminContextValue>(
		() => ({
			client,
			revokeSession
		}),
		[client, revokeSession]
	);

	return <MezonAdminContext.Provider value={value}>{children}</MezonAdminContext.Provider>;
};

const MezonAdminContextConsumer = MezonAdminContext.Consumer;
const MezonAdminSuspense: React.FC<{
	children: React.ReactNode;
}> = ({ children }: { children: React.ReactNode }) => {
	const { client } = React.useContext(MezonAdminContext);
	if (!client) {
		return <>Loading...</>;
	}
	// eslint-disable-next-line react/jsx-no-useless-fragment
	return <>{children}</>;
};

export { MezonAdminContext, MezonAdminContextConsumer, MezonAdminContextProvider, MezonAdminSuspense };
