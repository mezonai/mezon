import type { AdminSessionContext } from '../auth/adminSession';
import { expireAdminSession, getAdminApiUrl, getAdminSession } from '../auth/adminSession';

export async function callApiAdmin<T>({
	path,
	data,
	thunkAPI,
	decodeBody
}: {
	path: string;
	data: Uint8Array;
	thunkAPI: AdminSessionContext;
	decodeBody: (data: Uint8Array) => T;
}): Promise<T> {
	try {
		let session = await getAdminSession(thunkAPI);
		const request = (currentSession: typeof session) =>
			fetch(`${getAdminApiUrl(currentSession)}${path}`, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${currentSession.token.trim()}`,
					Accept: 'application/proto',
					'Content-Type': 'application/proto'
				},
				body: Uint8Array.from(data)
			});
		let response = await request(session);

		if (response.status === 401 || response.status === 403) {
			session = await getAdminSession(thunkAPI, { rejectedSession: session });
			response = await request(session);
		}
		if (response.status === 401) {
			expireAdminSession(thunkAPI, session, `HTTP ${path} 401`);
		}

		if (!response.ok) {
			const detail = (await response.text().catch(() => '')).trim();
			const message = detail || `HTTP ${path} ${response.status}`;

			const err = new Error(message) as Error & {
				status: number;
			};

			err.status = response.status;
			throw err;
		}

		const buffer = await response.arrayBuffer();

		return decodeBody(new Uint8Array(buffer));
	} catch (error) {
		console.error('callApiAdmin error:', error);
		throw error;
	}
}
