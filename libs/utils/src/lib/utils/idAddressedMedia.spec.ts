import { createImgproxyUrl, getCdnFallbackUrl, getSrcEmoji, getSrcSticker, markCdnPrimaryFailed } from './index';

jest.mock('@mezon/transport', () => ({ CustomFile: class {}, uploadFileToPath: jest.fn() }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelStreamMode: {}, ChannelType: {}, safeJSONParse: JSON.parse }));
jest.mock('react-image-file-resizer', () => ({ imageFileResizer: jest.fn() }));
jest.mock('../constant', () => ({ CURRENCY: { CODE: 'VND' }, ID_MENTION_HERE: 'here', INVITE_URL_REGEX: 'https://mezon.ai/invite/' }));
jest.mock('../types', () => ({ ActionLog: {}, EBacktickType: {}, EMimeTypes: {}, EUserStatus: {}, TypeSearch: {} }));
jest.mock('../helper/videoPoster', () => ({ captureVideoPosterFromUrl: jest.fn() }));
jest.mock('./calculateAlbumLayout', () => ({}));
jest.mock('./mediaDimensions', () => ({}));
jest.mock('./windowEnvironment', () => ({}));
jest.mock('./windowSize', () => ({}));

beforeEach(() => {
	process.env.NX_MEZON_CDN_URL = 'https://cdn.mezon.ai';
	process.env.NX_CLOUDFLARE_CDN_URL = 'https://cdn.komu.vn';
	process.env.NX_IMGPROXY_BASE_URL = 'https://imgproxy.mezon.ai';
	process.env.NX_IMGPROXY_KEY = 'key';
});

it('builds unknown emoji urls on the primary CDN with a Cloudflare imgproxy fallback and switches after failure', () => {
	const id = '2114038967333556224';
	const expectedPrimary = createImgproxyUrl(`https://cdn.mezon.ai/emojis/${id}.webp`, { width: 100, height: 100, resizeType: 'fit' });
	const expectedFallback = createImgproxyUrl(`https://cdn.komu.vn/emojis/${id}.webp`, { width: 100, height: 100, resizeType: 'fit' });

	const primary = getSrcEmoji(id);
	expect(primary).toBe(expectedPrimary);
	expect(getCdnFallbackUrl(primary)).toBe(expectedFallback);

	markCdnPrimaryFailed(primary);
	expect(getSrcEmoji(id)).toBe(expectedFallback);
});

it('returns a known Mezon emoji source through imgproxy without registering a fallback', () => {
	const known = 'https://cdn.mezon.ai/emojis/1840654634100854784.webp';
	const result = getSrcEmoji('1840654634100854784', known);

	expect(result).toBe(createImgproxyUrl(known, { width: 100, height: 100, resizeType: 'fit' }));
	expect(getCdnFallbackUrl(result)).toBeUndefined();
});

it('builds sticker urls on the primary CDN with a Cloudflare fallback without imgproxy and switches after failure', () => {
	const id = '2114038967333556225';
	const expectedPrimary = `https://cdn.mezon.ai/stickers/${id}.webp`;
	const expectedFallback = `https://cdn.komu.vn/stickers/${id}.webp`;

	const primary = getSrcSticker(id);
	expect(primary).toBe(expectedPrimary);
	expect(getCdnFallbackUrl(primary)).toBe(expectedFallback);

	markCdnPrimaryFailed(primary);
	expect(getSrcSticker(id)).toBe(expectedFallback);
});

it('registers the fallback under the wrapped sticker url the image actually loads', () => {
	const id = '2114038967333556226';
	const wrap = (source: string) => createImgproxyUrl(source);
	const primary = getSrcSticker(id, wrap);

	expect(primary).toBe(wrap(`https://cdn.mezon.ai/stickers/${id}.webp`));
	expect(getCdnFallbackUrl(primary)).toBe(wrap(`https://cdn.komu.vn/stickers/${id}.webp`));
});

describe('with a US CDN', () => {
	const US_FILE = 'https://us-cdn.example/198b4ed087001000/1840651530236071937_abc.png';
	const path = 'key/rs:fit:100:100:1/mb:2097152/plain';
	const load = () => {
		let modules!: typeof import('./index') & typeof import('./cdnSignature') & typeof import('./urlSanitization');
		jest.isolateModules(() => {
			modules = { ...require('./index'), ...require('./cdnSignature'), ...require('./urlSanitization') };
		});
		return modules;
	};

	beforeEach(() => {
		process.env.NX_US_CDN_URL = 'https://us-cdn.example/';
		process.env.NX_US_IMGPROXY_BASE_URL = 'https://us-imgproxy.example';
	});

	afterEach(() => {
		delete process.env.NX_US_CDN_URL;
		delete process.env.NX_US_SEAWEEDFS_CDN_URL;
		delete process.env.NX_US_PROFILE_IMG_URL;
		delete process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL;
		delete process.env.NX_US_IMGPROXY_BASE_URL;
	});

	it('picks the image proxy from the host of the file', () => {
		const { createImgproxyUrl } = load();
		expect(createImgproxyUrl(US_FILE)).toBe(`https://us-imgproxy.example/${path}/${US_FILE}@webp`);
		expect(createImgproxyUrl(`${US_FILE}?1-x`)).toBe(`https://us-imgproxy.example/${path}/${encodeURIComponent(`${US_FILE}?1-x`)}@webp`);
		for (const file of ['https://cdn.mezon.ai/a.png', 'https://cdn.komu.vn/a.png', 'https://profile.mezon.ai/a.png']) {
			expect(createImgproxyUrl(file)).toBe(`https://imgproxy.mezon.ai/${path}/${file}@webp`);
		}
		expect(createImgproxyUrl('https://us-cdn.example.test/a.png')).toBe('https://us-cdn.example.test/a.png');
	});

	it('loads the US file directly when no US image proxy is configured', () => {
		process.env.NX_US_IMGPROXY_BASE_URL = '';
		expect(load().createImgproxyUrl(US_FILE)).toBe(US_FILE);
	});

	it('knows and signs the US host, and only when it is configured', () => {
		const known = load();
		expect(known.isMezonCdnUrl(US_FILE)).toBe(true);
		expect(known.getCdnSignatureChannelId(US_FILE)).toBe('1840651530236071936');
		expect(known.appendCdnSignature(US_FILE, '1-x')).toBe(`${US_FILE}?1-x`);

		process.env.NX_US_CDN_URL = '';
		const unknown = load();
		expect(unknown.isMezonCdnUrl(US_FILE)).toBe(false);
		expect(unknown.appendCdnSignature(US_FILE, '1-x')).toBe(US_FILE);
	});

	it('tries the US CDN last for media known only by id', () => {
		const { getCdnFallbackUrl, getSrcSticker, markCdnPrimaryFailed } = load();
		const [mezon, cloudflare, us] = ['https://cdn.mezon.ai', 'https://cdn.komu.vn', 'https://us-cdn.example'].map(
			(cdn) => `${cdn}/stickers/7.webp`
		);

		expect(getSrcSticker('7')).toBe(mezon);
		expect(getCdnFallbackUrl(mezon)).toBe(cloudflare);
		expect(getCdnFallbackUrl(cloudflare)).toBe(us);
		expect(getCdnFallbackUrl(us)).toBeUndefined();

		markCdnPrimaryFailed(mezon);
		expect(getSrcSticker('7')).toBe(cloudflare);
		markCdnPrimaryFailed(cloudflare);
		markCdnPrimaryFailed(us);
		expect(getSrcSticker('7')).toBe(us);
	});

	it('routes and signs the US SeaweedFS CDN host and chains it after the US CDN', () => {
		process.env.NX_US_SEAWEEDFS_CDN_URL = 'https://us-seaweedfs.example/';
		const US_SW_FILE = 'https://us-seaweedfs.example/198b4ed087001000/1840651530236071937_abc.png';
		const mod = load();
		expect(mod.createImgproxyUrl(US_SW_FILE)).toBe(`https://us-imgproxy.example/${path}/${US_SW_FILE}@webp`);
		expect(mod.isMezonCdnUrl(US_SW_FILE)).toBe(true);
		expect(mod.getCdnSignatureChannelId(US_SW_FILE)).toBe('1840651530236071936');
		expect(mod.appendCdnSignature(US_SW_FILE, '1-x')).toBe(`${US_SW_FILE}?1-x`);

		const [mezon, cloudflare, us, usSw] = [
			'https://cdn.mezon.ai',
			'https://cdn.komu.vn',
			'https://us-cdn.example',
			'https://us-seaweedfs.example'
		].map((cdn) => `${cdn}/stickers/8.webp`);

		expect(mod.getSrcSticker('8')).toBe(mezon);
		expect(mod.getCdnFallbackUrl(mezon)).toBe(cloudflare);
		expect(mod.getCdnFallbackUrl(cloudflare)).toBe(us);
		expect(mod.getCdnFallbackUrl(us)).toBe(usSw);
		expect(mod.getCdnFallbackUrl(usSw)).toBeUndefined();
	});

	it.each(['https://profile.bwl.vn/avatar.png', 'https://profile-us.bwl.vn/avatar.png'])(
		'keeps US profile host %s direct without treating it as a signed channel CDN',
		(profileFile) => {
			const mod = load();
			expect(mod.createImgproxyUrl(profileFile)).toBe(profileFile);
			expect(mod.isProfileImageUrl(profileFile)).toBe(true);
			expect(mod.isMezonCdnUrl(profileFile)).toBe(false);
			expect(mod.appendCdnSignature(profileFile, '1-x')).toBe(profileFile);

			process.env.NX_US_IMGPROXY_BASE_URL = '';
			expect(load().createImgproxyUrl(profileFile)).toBe(profileFile);
		}
	);
});
