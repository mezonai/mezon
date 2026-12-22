/** @jest-environment jsdom */
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { buildClanQrShareUrl, buildProfileQrUrl, parseMezonInviteUrl } from './chatInviteData';
import { parseHtmlAsFormattedText } from './parseHtmlAsFormattedText';

jest.mock('.', () => ({ isYouTubeLink: () => false }));
jest.mock('../types', () => jest.requireActual('../types/messageLine'));

describe('QR link detection', () => {
	const origin = 'https://chat.example.org';
	const profile = { id: '123', name: 'Trần Ánh', avatar: 'https://cdn.mezon.ai/anh.png' };
	const url = buildProfileQrUrl(origin, 'anh.nguyen', profile);
	const originalDomain = process.env.NX_DOMAIN_URL;

	beforeAll(() => {
		process.env.NX_DOMAIN_URL = origin;
		// jsdom has no layout engine to provide innerText.
		Object.defineProperty(HTMLElement.prototype, 'innerText', {
			configurable: true,
			get() {
				return this.textContent;
			}
		});
	});

	afterAll(() => {
		Reflect.deleteProperty(HTMLElement.prototype, 'innerText');
		if (originalDomain === undefined) delete process.env.NX_DOMAIN_URL;
		else process.env.NX_DOMAIN_URL = originalDomain;
	});

	it('previews internal profile links while skipping ordinary internal chat links', () => {
		const prefix = `${origin}/chat/direct/friends `;
		expect(parseHtmlAsFormattedText(prefix + url).linkPreview).toEqual({ url, index: prefix.length });
		expect(parseMezonInviteUrl(url)).toEqual({ kind: 'profile', profile, username: 'anh.nguyen', qrValue: url });
	});

	it('preserves the clan invite ID and distinguishes QR shares from plain invites', () => {
		const inviteId = '1234567890123456789';
		const invite = `${origin}/invite/${inviteId}`;
		const share = buildClanQrShareUrl(invite);
		expect(parseHtmlAsFormattedText(share).linkPreview.url).toBe(share);
		expect(parseMezonInviteUrl(share)).toEqual({ kind: 'clan', inviteId, qrValue: invite });
		expect(parseMezonInviteUrl(invite)?.qrValue).toBeUndefined();
	});

	it.each([
		url.replace(origin, `${origin}.example.com`),
		url.replace('/chat/', '/chat/direct/'),
		url.replace('anh.nguyen', '%2F'),
		`${origin}/chat/anh?data=bad`,
		`${origin}/invite/123?qr=1`,
		buildProfileQrUrl(origin, 'anh', { ...profile, id: '' }),
		buildProfileQrUrl(origin, 'anh', { ...profile, name: 'a'.repeat(3000) })
	])('rejects invalid or unsupported invite URLs (case %#)', (input) => {
		expect(parseMezonInviteUrl(input)).toBeNull();
	});
});
