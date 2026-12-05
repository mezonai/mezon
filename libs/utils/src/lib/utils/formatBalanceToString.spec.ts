import { formatBalanceToString } from './index';

jest.mock('@mezon/transport', () => ({ CustomFile: class {}, uploadFileToPath: jest.fn() }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelStreamMode: {}, ChannelType: {}, safeJSONParse: JSON.parse }));
jest.mock('react-image-file-resizer', () => ({ imageFileResizer: jest.fn() }));
jest.mock('../constant', () => ({ CURRENCY: { CODE: 'vi-VN' }, ID_MENTION_HERE: 'here', INVITE_URL_REGEX: 'https://mezon.ai/invite/' }));
jest.mock('../types', () => ({ ActionLog: {}, EBacktickType: {}, EMimeTypes: {}, EUserStatus: {}, TypeSearch: {} }));
jest.mock('../helper/videoPoster', () => ({ captureVideoPosterFromUrl: jest.fn() }));
jest.mock('./calculateAlbumLayout', () => ({}));
jest.mock('./mediaDimensions', () => ({}));
jest.mock('./windowEnvironment', () => ({}));
jest.mock('./windowSize', () => ({}));

describe('formatBalanceToString', () => {
	it.each([
		['0', '0'],
		['1000000', '1'],
		['50000000000', '50.000'],
		['1500000', '1,5'],
		['500000', '0,5'],
		['1', '0,000001'],
		['1234567890000', '1.234.567,89'],
		['-500000', '-0,5'],
		['-1500000', '-1,5'],
		['-0', '0'],
		[' 2000000 ', '2'],
		['12345678901234567890000001', '12.345.678.901.234.567.890,000001']
	])('formats %p as %p', (balance, expected) => {
		expect(formatBalanceToString(balance)).toBe(expected);
	});

	it.each([undefined, '', '1.5', 'abc', '0x10', '1e6', '--1', 'NaN'])('returns 0 instead of throwing for %p', (balance) => {
		expect(() => formatBalanceToString(balance)).not.toThrow();
		expect(formatBalanceToString(balance)).toBe('0');
	});

	it('honours a custom number of decimals', () => {
		expect(formatBalanceToString('12345', 2)).toBe('123,45');
		expect(formatBalanceToString('1234', 0)).toBe('1.234');
	});
});
