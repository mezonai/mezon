import { fetchOgpPreview } from './ogpPreview';

jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/chatInviteData'),
	...jest.requireActual('../../../../utils/src/lib/utils/urlSanitization'),
	...jest.requireActual('../../../../utils/src/lib/utils/cdnSignature')
}));

jest.mock('../invite/linkInviteApi', () => ({
	fetchLinkInviteById: jest.fn()
}));

const createResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		json: jest.fn().mockResolvedValue(body)
	}) as unknown as Response;

describe('fetchOgpPreview HMAC signing', () => {
	const originalFetch = global.fetch;
	const originalOgpUrl = process.env.NX_OGP_URL;
	let fetchMock: jest.Mock;

	beforeEach(() => {
		fetchMock = jest.fn();
		global.fetch = fetchMock as unknown as typeof fetch;
		process.env.NX_OGP_URL = 'https://ogp.mezon.ai/ogp';
	});

	afterEach(() => {
		global.fetch = originalFetch;
		if (originalOgpUrl === undefined) {
			delete process.env.NX_OGP_URL;
		} else {
			process.env.NX_OGP_URL = originalOgpUrl;
		}
	});

	it('posts to /<16hex>/ogp?<ts>-<mac> without an Authorization header', async () => {
		fetchMock.mockResolvedValueOnce(
			createResponse(200, {
				title: 'Example Title',
				description: 'Example Description',
				image: 'https://example.com/img.png',
				type: 'website'
			})
		);
		const getHmacSignature = jest.fn().mockResolvedValue('1791271179-9a%2BRIdL%2FTX8x1c%3D');

		const preview = await fetchOgpPreview(
			{ url: 'https://example.com/post-1', index: 0, channel_id: '42' },
			{ signingChannelId: '42', getHmacSignature }
		);

		expect(preview).toEqual({
			url: 'https://example.com/post-1',
			index: 0,
			channel_id: '42',
			title: 'Example Title',
			description: 'Example Description',
			image: 'https://example.com/img.png',
			type: 'website',
			clan_id: undefined,
			member_count: undefined,
			banner: undefined,
			is_community: undefined
		});
		expect(getHmacSignature).toHaveBeenCalledWith('42');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://ogp.mezon.ai/000000000000002a/ogp?1791271179-9a%2BRIdL%2FTX8x1c%3D');
		expect(init.method).toBe('POST');
		expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
		expect(init.headers.Authorization).toBeUndefined();
		expect(JSON.parse(init.body)).toEqual({ url: 'https://example.com/post-1' });
	});

	it.each([403, 401])('refreshes the HMAC token and retries once on HTTP %i', async (status) => {
		fetchMock
			.mockResolvedValueOnce(createResponse(status, { error: 'expired' }))
			.mockResolvedValueOnce(createResponse(200, { title: 'Recovered', description: 'OK', image: 'https://example.com/a.png' }));
		const getHmacSignature = jest.fn().mockResolvedValueOnce('1791271179-old%3D').mockResolvedValueOnce('1791271209-new%3D');

		const preview = await fetchOgpPreview(
			{ url: 'https://example.com/retry', index: 1, channel_id: '42' },
			{ signingChannelId: '42', getHmacSignature }
		);

		expect(preview?.title).toBe('Recovered');
		expect(getHmacSignature).toHaveBeenNthCalledWith(1, '42');
		expect(getHmacSignature).toHaveBeenNthCalledWith(2, '42', '1791271179-old%3D');
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0][0]).toBe('https://ogp.mezon.ai/000000000000002a/ogp?1791271179-old%3D');
		expect(fetchMock.mock.calls[1][0]).toBe('https://ogp.mezon.ai/000000000000002a/ogp?1791271209-new%3D');
	});

	it('falls back to fallbackSigningChannelId for CREATING_TOPIC or when primary signing returns undefined', async () => {
		fetchMock
			.mockResolvedValueOnce(createResponse(200, { title: 'Topic OGP', description: 'D', image: 'https://example.com/t.png' }))
			.mockResolvedValueOnce(createResponse(200, { title: 'Fallback OGP', description: 'D', image: 'https://example.com/f.png' }));

		const creatingTopicSig = jest.fn().mockResolvedValueOnce('179-topic%3D');
		const creatingTopicPreview = await fetchOgpPreview(
			{ url: 'https://example.com/topic', index: 0, channel_id: 'CREATING_TOPIC' },
			{ fallbackSigningChannelId: '42', getHmacSignature: creatingTopicSig }
		);
		expect(creatingTopicPreview?.title).toBe('Topic OGP');
		expect(creatingTopicSig).toHaveBeenCalledWith('42');
		expect(fetchMock.mock.calls[0][0]).toBe('https://ogp.mezon.ai/000000000000002a/ogp?179-topic%3D');

		const topicFallbackSig = jest.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce('179-parent%3D');
		const topicPreview = await fetchOgpPreview(
			{ url: 'https://example.com/topic-msg', index: 0, channel_id: '999' },
			{ signingChannelId: '999', fallbackSigningChannelId: '42', getHmacSignature: topicFallbackSig }
		);
		expect(topicPreview?.title).toBe('Fallback OGP');
		expect(topicFallbackSig).toHaveBeenNthCalledWith(1, '999');
		expect(topicFallbackSig).toHaveBeenNthCalledWith(2, '42');
		expect(fetchMock.mock.calls[1][0]).toBe('https://ogp.mezon.ai/000000000000002a/ogp?179-parent%3D');
	});

	it('returns null without calling fetch when channel ID or HMAC signature is unavailable', async () => {
		const missingSig = await fetchOgpPreview(
			{ url: 'https://example.com/missing', index: 0, channel_id: 'CREATING_TOPIC' },
			{ getHmacSignature: jest.fn().mockResolvedValue('179-sig') }
		);
		expect(missingSig).toBeNull();

		const deniedSig = await fetchOgpPreview(
			{ url: 'https://example.com/denied', index: 0, channel_id: '42' },
			{ signingChannelId: '42', getHmacSignature: jest.fn().mockResolvedValue(undefined) }
		);
		expect(deniedSig).toBeNull();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
