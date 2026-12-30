import { describe, expect, it, jest } from '@jest/globals';
import type { ApiClanDiscover } from 'mezon-js';
import { searchClans } from './communityUtils';

jest.mock(
	'@mezon/store',
	() => ({
		parseHashtags: (raw?: string | null) =>
			raw
				? raw
						.split(',')
						.map((tag) => tag.trim().replace(/^#/, ''))
						.filter(Boolean)
				: []
	}),
	{ virtual: true }
);

const clan = (clan_name: string, extra: Partial<ApiClanDiscover> = {}): ApiClanDiscover => ({
	clan_id: clan_name,
	clan_name,
	...extra
});

const names = (list: ApiClanDiscover[]) => list.map((item) => item.clan_name);

describe('searchClans', () => {
	it('ignores case and accents, and matches d with đ', () => {
		const clans = [clan('Chó Cũ'), clan('Đà Nẵng Gamers'), clan('Other')];
		expect(names(searchClans(clans, 'cho cu', 'recommended'))).toEqual(['Chó Cũ']);
		expect(names(searchClans(clans, 'CHÓ', 'recommended'))).toEqual(['Chó Cũ']);
		expect(names(searchClans(clans, 'da nang', 'recommended'))).toEqual(['Đà Nẵng Gamers']);
	});

	it('orders names that start with the text, then names that contain it, then other fields', () => {
		const clans = [
			clan('Tech About', { about: 'all about community events' }),
			clan('My Community'),
			clan('Tagged', { hashtags: 'community' }),
			clan('Community Hub'),
			clan('Described', { description: 'A friendly community' })
		];
		expect(names(searchClans(clans, 'community', 'recommended'))).toEqual(['Community Hub', 'My Community', 'Tech About', 'Tagged', 'Described']);
	});

	it('uses the chosen order instead of the match order for largest and newest', () => {
		const clans = [
			clan('Community Small', { total_members: 5, create_time_seconds: 300 }),
			clan('Big Community', { total_members: 500, create_time_seconds: 100 }),
			clan('Mid', { description: 'community', total_members: 50, create_time_seconds: 200 })
		];
		expect(names(searchClans(clans, 'community', 'largest'))).toEqual(['Big Community', 'Mid', 'Community Small']);
		expect(names(searchClans(clans, 'community', 'newest'))).toEqual(['Community Small', 'Mid', 'Big Community']);
	});

	it('does not match a clan without a description on the fallback text', () => {
		const clans = [clan('No Description'), clan('Has One', { description: 'A community on Mezon' })];
		expect(names(searchClans(clans, 'community', 'recommended'))).toEqual(['Has One']);
	});

	it('keeps every clan in its order when the text is shorter than two letters', () => {
		const clans = [clan('B'), clan('A')];
		expect(names(searchClans(clans, 'a', 'recommended'))).toEqual(['B', 'A']);
	});
});
