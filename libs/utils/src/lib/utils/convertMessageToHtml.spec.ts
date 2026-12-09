import { convertMessageToHtml } from './convertMessageToHtml';

describe('convertMessageToHtml entity escaping', () => {
	const payload = '`<img src=x onerror=alert(1)>`';

	it('escapes mention text taken from the message', () => {
		const t = `@${payload} hi`;
		const html = convertMessageToHtml({ t, mentions: [{ user_id: '42', s: 0, e: payload.length + 1 }] } as never);
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
		expect(html).toContain('data-user-id="42"');
	});

	it('escapes hashtag and custom emoji text', () => {
		const t = `#${payload} :${payload}:`;
		const hs = 0;
		const he = payload.length + 1;
		const es = he + 1;
		const ee = es + payload.length + 2;
		const html = convertMessageToHtml({
			t,
			hg: [{ channelId: '7', s: hs, e: he }],
			ej: [{ emojiid: '9', s: es, e: ee }]
		} as never);
		expect(html).not.toContain('<img');
		expect(html).toContain('data-id="7"');
		expect(html).toContain('data-document-id="9"');
	});
});
