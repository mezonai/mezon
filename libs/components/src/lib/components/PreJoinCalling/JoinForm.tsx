import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { LoadingStatus } from '@mezon/utils';
import React, { memo, useState } from 'react';
import type { SfuJoinRole } from '../MezonSfuVoiceChannel/types';

interface JoinFormProps {
	username: string;
	setUsername: (value: string) => void;
	onJoin: (role: SfuJoinRole) => void;
	loadingStatus: number | null | LoadingStatus;
}

const JoinForm = memo(({ username, setUsername, onJoin, loadingStatus }: JoinFormProps) => {
	const isLoading = loadingStatus === 'loading';
	const isDisabled = loadingStatus === 0 || isLoading;
	const [joinRole, setJoinRole] = useState<SfuJoinRole>('speaker');
	const [showJoinOptions, setShowJoinOptions] = useState(false);
	const joinLabel = joinRole === 'speaker' ? 'Join as speaker' : 'Join as audience';

	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const sanitized = e.target.value.replace(/[^a-zA-Z0-9]/g, '');
		setUsername(sanitized);
	};

	return (
		<div className="w-full flex flex-col gap-3 mb-6">
			<input
				type="text"
				placeholder="Enter name (a-z, 0-9, max 12 chars)"
				value={username}
				onChange={handleChange}
				className="w-full px-4 py-2 bg-theme-input border border-theme-primary rounded text-theme-primary-active placeholder:text-[var(--text-muted)]"
				aria-label="Enter your username"
			/>
			<div className="relative flex w-full">
				<button
					type="button"
					onClick={() => onJoin(joinRole)}
					disabled={isDisabled}
					className={`flex-1 rounded-l px-6 py-2 font-medium transition whitespace-nowrap ${
						isDisabled ? 'bg-theme-input text-theme-muted cursor-not-allowed' : 'btn-primary btn-primary-hover'
					}`}
				>
					{isLoading ? 'Joining...' : joinLabel}
				</button>
				<button
					type="button"
					disabled={isDisabled}
					className={`px-3 rounded-r border-l border-current/25 transition flex items-center justify-center ${
						isDisabled ? 'bg-theme-input text-theme-muted cursor-not-allowed' : 'btn-primary btn-primary-hover'
					}`}
					onClick={() => setShowJoinOptions((visible) => !visible)}
					aria-label="Choose join role"
				>
					<MezonIcon icon={MzIcons16.mzChevronDown} />
				</button>
				{showJoinOptions && (
					<div className="absolute left-0 bottom-full z-30 mb-1 w-full overflow-hidden rounded-lg border border-theme-primary bg-theme-contexify py-1 text-left [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]">
						{(['speaker', 'audience'] as const).map((role) => (
							<button
								key={role}
								type="button"
								className={`block w-full px-4 py-2.5 text-left text-sm bg-item-hover ${
									joinRole === role
										? 'font-semibold text-[var(--mz-accent-ink,var(--mz-accent))] bg-item-theme'
										: 'text-theme-primary'
								}`}
								onClick={() => {
									setJoinRole(role);
									setShowJoinOptions(false);
								}}
							>
								Join as {role}
							</button>
						))}
					</div>
				)}
			</div>
		</div>
	);
});

export { JoinForm };
