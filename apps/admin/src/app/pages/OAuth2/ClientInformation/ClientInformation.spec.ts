import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { generateRandomPassword } from './ClientInformation';

jest.mock('@mezon/store', () => ({}), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/utils/oauthState')
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }), { virtual: true });
jest.mock('react-toastify', () => ({ toast: { error: jest.fn(), warning: jest.fn() } }), { virtual: true });

describe('generateRandomPassword', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('creates 32-character client secrets using crypto.getRandomValues without Math.random', () => {
		const mathRandomSpy = jest.spyOn(Math, 'random');
		const getRandomValuesSpy = jest.spyOn(globalThis.crypto, 'getRandomValues');

		const first = generateRandomPassword();
		const second = generateRandomPassword();

		expect(first).toHaveLength(32);
		expect(second).toHaveLength(32);
		expect(first).not.toBe(second);
		expect(first).toMatch(/^[!@#$%&*_+=[\]{}|;:,.<>0-9a-zA-Z]{32}$/);
		expect(getRandomValuesSpy).toHaveBeenCalled();
		expect(mathRandomSpy).not.toHaveBeenCalled();
	});
});
