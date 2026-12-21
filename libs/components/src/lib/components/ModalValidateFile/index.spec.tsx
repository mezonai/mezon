/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ModalErrorTypeUpload, ModalOverData } from './ModalOverData';

jest.mock('@mezon/ui', () => ({ Icons: { FileAndFolder: () => null } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ generateE2eId: (id: string) => id.replace(/\./g, '-') }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../components', () => ({
	ModalLayout: ({ children }: { children: ReactNode }) => <div className="mz-modal-root">{children}</div>
}));

describe('ModalValidateFile portal', () => {
	it('portals error dialogs to document.body outside glass cards', () => {
		const { container } = render(
			<div className="mz-glass-elevated">
				<ModalErrorTypeUpload open onClose={jest.fn()} />
				<ModalOverData open onClose={jest.fn()} />
			</div>
		);

		const card = container.querySelector('.mz-glass-elevated') as HTMLElement;
		expect(card.querySelectorAll('[data-e2e="modal-validate_file"]')).toHaveLength(0);

		const dialogs = document.body.querySelectorAll('[data-e2e="modal-validate_file"]');
		expect(dialogs).toHaveLength(2);
		dialogs.forEach((dialog) => {
			expect(dialog.closest('.mz-modal-root')?.parentElement).toBe(document.body);
		});
		cleanup();
	});

	it('renders nothing when closed', () => {
		render(
			<div className="mz-glass-elevated">
				<ModalErrorTypeUpload open={false} onClose={jest.fn()} />
				<ModalOverData open={false} onClose={jest.fn()} />
			</div>
		);

		expect(document.body.querySelectorAll('[data-e2e="modal-validate_file"]')).toHaveLength(0);
		cleanup();
	});
});
