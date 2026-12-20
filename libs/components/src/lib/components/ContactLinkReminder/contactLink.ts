export type MissingContact = 'email' | 'phone';

export const resolveMissingContact = (email?: string, phoneNumber?: string): MissingContact | null => {
	if (!email?.trim()) return 'email';
	if (!phoneNumber?.trim()) return 'phone';
	return null;
};

export const isContactVerified = (email?: string, phoneNumber?: string) => resolveMissingContact(email, phoneNumber) === null;
