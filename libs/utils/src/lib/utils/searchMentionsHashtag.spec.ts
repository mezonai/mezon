import { describe, expect, it, jest } from '@jest/globals';
import type { MentionDataProps } from '../types';
import { searchMentionsHashtag } from './index';

jest.mock('@mezon/transport', () => ({ CustomFile: class {} }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelStreamMode: {}, ChannelType: {}, safeJSONParse: JSON.parse }));
jest.mock('react-image-file-resizer', () => ({ imageFileResizer: jest.fn() }));
jest.mock('../constant', () => ({ CURRENCY: { CODE: 'VND' }, ID_MENTION_HERE: 'here', INVITE_URL_REGEX: 'https://mezon.ai/invite/' }));
jest.mock('../types', () => ({ ActionLog: {}, EBacktickType: {}, EMimeTypes: {}, EUserStatus: {}, TypeSearch: {} }));
jest.mock('../helper/videoPoster', () => ({ captureVideoPosterFromUrl: jest.fn() }));
jest.mock('./calculateAlbumLayout', () => ({}));
jest.mock('./mediaDimensions', () => ({}));
jest.mock('./windowEnvironment', () => ({}));
jest.mock('./windowSize', () => ({}));

describe('searchMentionsHashtag', () => {
	const members: MentionDataProps[] = [
		{
			id: 'u-1',
			display: 'Team Lead',
			clanNick: 'Team Lead',
			displayName: 'Nguyễn Văn An',
			username: 'anv_dev'
		},
		{
			id: 'u-2',
			display: 'Hạnh Bé',
			clanNick: 'Hạnh Bé',
			displayName: 'Trần Thị Hạnh',
			username: 'hanhtt'
		},
		{
			id: 'u-3',
			display: 'Bob',
			clanNick: '',
			displayName: 'Bob Ross',
			username: 'bob_ross'
		}
	];

	it('returns the full list when searchValue is empty', () => {
		expect(searchMentionsHashtag('', members)).toBe(members);
	});

	it('matches username, displayName, and clanNick even when display is overridden by clanNick', () => {
		expect(searchMentionsHashtag('anv_dev', members).map((m) => m.id)).toEqual(['u-1']);
		expect(searchMentionsHashtag('van an', members).map((m) => m.id)).toEqual(['u-1']);
		expect(searchMentionsHashtag('team lead', members).map((m) => m.id)).toEqual(['u-1']);
	});

	it('normalizes Vietnamese accents, case, and separators across all fields', () => {
		expect(searchMentionsHashtag('hanh', members).map((m) => m.id)).toEqual(['u-2']);
		expect(searchMentionsHashtag('tran thi', members).map((m) => m.id)).toEqual(['u-2']);
		expect(searchMentionsHashtag('bob-ross', members).map((m) => m.id)).toEqual(['u-3']);
	});

	it('returns empty array when no field matches', () => {
		expect(searchMentionsHashtag('nonexistent', members)).toEqual([]);
	});
});
