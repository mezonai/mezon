import { createImgproxyUrl } from './index';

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

describe('createImgproxyUrl', () => {
	it('returns an empty string for empty input', () => {
		expect(createImgproxyUrl('')).toBe('');
	});

	it('defaults enlarge to 1 for standard thumbnails', () => {
		const url = 'https://cdn.mezon.ai/18/photo.png';
		expect(createImgproxyUrl(url)).toBe(`https://imgproxy.mezon.ai/key/rs:fit:100:100:1/mb:2097152/plain/${url}@webp`);
		expect(createImgproxyUrl(url, { width: 300, height: 300, resizeType: 'fit' })).toBe(
			`https://imgproxy.mezon.ai/key/rs:fit:300:300:1/mb:2097152/plain/${url}@webp`
		);
	});

	it('sets enlarge flag to 0 when enlarge is false for image viewer', () => {
		const url = 'https://cdn.mezon.ai/18/large.png';
		expect(createImgproxyUrl(url, { width: 1600, height: 1600, resizeType: 'fit', enlarge: false })).toBe(
			`https://imgproxy.mezon.ai/key/rs:fit:1600:1600:0/mb:2097152/plain/${url}@webp`
		);
	});

	it('escapes signed CDN urls containing query or @ markers', () => {
		const signedUrl = 'https://cdn.mezon.ai/18/photo.png?1798532858-sig=abc%3D';
		expect(createImgproxyUrl(signedUrl, { width: 1600, height: 1600, resizeType: 'fit', enlarge: false })).toBe(
			`https://imgproxy.mezon.ai/key/rs:fit:1600:1600:0/mb:2097152/plain/${encodeURIComponent(signedUrl)}@webp`
		);
	});

	it('passes through external non-CDN urls unchanged', () => {
		const externalUrl = 'https://example.com/photo.png';
		expect(createImgproxyUrl(externalUrl, { width: 1600, height: 1600, resizeType: 'fit', enlarge: false })).toBe(externalUrl);
	});
});
