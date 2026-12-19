import { createImgproxyUrl } from '@mezon/utils';
import { memo } from 'react';

type HeaderModalProps = {
	name?: string;
	logo?: string;
	description: string;
	username?: string;
};

const HeaderModal = memo(({ name, logo, description, username }: HeaderModalProps) => {
	return (
		<header className="text-center">
			<div
				className="mx-auto flex size-16 items-center justify-center overflow-hidden rounded-full bg-bgLightSecondary text-2xl font-semibold uppercase dark:bg-bgTertiary"
				aria-hidden="true"
			>
				{logo ? (
					<img
						src={createImgproxyUrl(logo, { width: 128, height: 128, resizeType: 'fill-down' })}
						alt=""
						className="size-full object-cover"
					/>
				) : (
					name?.[0]
				)}
			</div>
			<h1 className="mt-3 break-words text-xl font-semibold">{name}</h1>
			<p className="mt-1 text-balance text-sm text-textSecondary800 dark:text-textSecondary">{description}</p>
			{username && (
				<p className="mt-1 break-words text-sm text-textSecondary800 dark:text-textSecondary">
					Signed in as <span className="font-medium text-textPrimaryLight dark:text-white">{username}</span>
				</p>
			)}
		</header>
	);
});

export default HeaderModal;
