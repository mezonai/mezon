import { generateE2eId } from '@mezon/utils';

type UserDescriptionProps = {
	title: string;
	detail: string;
};

const UserDescription = ({ title, detail }: UserDescriptionProps) => {
	return (
		detail && (
			<>
				<div className="w-full py-1 border-b border-color-theme opacity-70"></div>
				<div className="flex flex-col">
					<div className="mt-2 text-xs font-semibold uppercase text-theme-primary">{title}</div>
					<div className="mt-1 text-sm break-words text-theme-secondary" data-e2e={generateE2eId('mention.text.about_me')}>
						{detail}
					</div>
				</div>
			</>
		)
	);
};
export default UserDescription;
